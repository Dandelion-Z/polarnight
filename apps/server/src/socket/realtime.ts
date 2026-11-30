import type { Server, Socket } from 'socket.io'
import type { SessionRevokeReason, SessionRevokedPayload } from '@polarnight/shared-types'

/**
 * 实时推送的公共出口（多设备版本）。
 *
 * 连接表以「Session → socketId 集合」为主，账号在线状态由用户所属 Session 的连接派生：
 * - 一个 Session 可以建立多个 Socket（浏览器多标签、重连未清理的旧连接），
 *   同一 Session 的新连接会替换旧连接；
 * - 不同 Session（不同设备）互不影响；
 * - 用户在线 = 至少存在一个 Socket 连接。
 *
 * 推送失败只记录日志，绝不抛出：此时数据库事务已经提交，
 * 实时通知失败不能影响业务结果，客户端会在下一次列表刷新或重连时自行补齐状态。
 */

let io: Server | null = null

/** sessionId → socketId 集合 */
const sessionSockets = new Map<string, Set<string>>()
/** userId → socketId 集合（由 socketSessions 派生维护，用于 O(1) 在线判断） */
const userSockets = new Map<string, Set<string>>()
/** socketId → 身份 */
const socketSessions = new Map<string, { userId: string; sessionId: string }>()

export type SocketIdentity = {
  userId: string
  sessionId: string
  platform?: string
}

/** 由 registerSocketHandlers 在注册处理器时注入 */
export function attachRealtimeServer(server: Server): void {
  io = server
}

export function userRoom(userId: string): string {
  return `user:${userId}`
}

export function sessionRoom(sessionId: string): string {
  return `session:${sessionId}`
}

function addToIndex(index: Map<string, Set<string>>, key: string, socketId: string): Set<string> {
  let set = index.get(key)

  if (!set) {
    set = new Set<string>()
    index.set(key, set)
  }

  set.add(socketId)
  return set
}

function removeFromIndex(index: Map<string, Set<string>>, key: string, socketId: string): void {
  const set = index.get(key)

  if (!set) {
    return
  }

  set.delete(socketId)

  if (set.size === 0) {
    index.delete(key)
  }
}

function logError(message: string, error: unknown): void {
  console.error(`[realtime] ${message}：`, error instanceof Error ? error.message : String(error))
}

/**
 * 登记一条已认证的 Socket 连接，并入 user/session 房间。
 *
 * @returns 同一 Session 中需要被替换的旧 socketId 列表（不包含当前连接）
 */
export function registerSocket(socket: Socket, identity: SocketIdentity): string[] {
  const { userId, sessionId } = identity

  socket.data.userId = userId
  socket.data.sessionId = sessionId

  socketSessions.set(socket.id, { userId, sessionId })
  addToIndex(userSockets, userId, socket.id)
  const sameSession = addToIndex(sessionSockets, sessionId, socket.id)

  socket.join(userRoom(userId))
  socket.join(sessionRoom(sessionId))

  return [...sameSession].filter((socketId) => socketId !== socket.id)
}

/**
 * 注销一条连接。
 *
 * @returns 被注销的身份；重复调用（disconnect 回调重复执行）返回 null，
 *          调用方可据此判断是否需要更新在线状态。
 */
export function unregisterSocket(socket: Socket): { userId: string; sessionId: string } | null {
  const identity = socketSessions.get(socket.id)

  if (!identity) {
    return null
  }

  socketSessions.delete(socket.id)
  removeFromIndex(userSockets, identity.userId, socket.id)
  removeFromIndex(sessionSockets, identity.sessionId, socket.id)

  return identity
}

/** 用户是否至少有一条连接（多设备汇总） */
export function isUserOnline(userId: string): boolean {
  return (userSockets.get(userId)?.size ?? 0) > 0
}

function roomSize(room: string): number {
  return io?.sockets.adapter.rooms.get(room)?.size ?? 0
}

/**
 * 向该账号所有在线设备推送。
 *
 * @returns 是否至少投递到一个连接（离线或推送异常时为 false，调用方可按需记录）
 */
export function emitToUser(userId: string, event: string, payload: unknown): boolean {
  if (!io) {
    return false
  }

  const room = userRoom(userId)

  if (roomSize(room) === 0) {
    return false
  }

  try {
    io.to(room).emit(event, payload)
    return true
  } catch (error) {
    logError(`推送 ${event} 失败`, error)
    return false
  }
}

/** 向某个具体设备的 Session 推送 */
export function emitToSession(sessionId: string, event: string, payload: unknown): boolean {
  if (!io) {
    return false
  }

  const room = sessionRoom(sessionId)

  if (roomSize(room) === 0) {
    return false
  }

  try {
    io.to(room).emit(event, payload)
    return true
  } catch (error) {
    logError(`推送 ${event} 到 Session 失败`, error)
    return false
  }
}

/** 向该账号所有在线设备推送，但排除指定 Session（发起操作的设备） */
export function emitToUserExceptSession(
  userId: string,
  event: string,
  payload: unknown,
  exceptSessionId: string | null
): boolean {
  if (!io) {
    return false
  }

  try {
    if (exceptSessionId) {
      io.to(userRoom(userId)).except(sessionRoom(exceptSessionId)).emit(event, payload)
    } else {
      io.to(userRoom(userId)).emit(event, payload)
    }

    return true
  } catch (error) {
    logError(`推送 ${event} 失败`, error)
    return false
  }
}

/** 向该账号所有在线设备推送，但排除指定 Socket（消息发送方自己） */
export function emitToUserExceptSocket(
  userId: string,
  event: string,
  payload: unknown,
  exceptSocketId: string
): boolean {
  if (!io) {
    return false
  }

  try {
    io.to(userRoom(userId)).except(exceptSocketId).emit(event, payload)
    return true
  } catch (error) {
    logError(`推送 ${event} 失败`, error)
    return false
  }
}

/** 断开某个 Session 的全部连接（不影响其他 Session） */
export function disconnectSessionSockets(sessionId: string): void {
  if (!io) {
    return
  }

  try {
    io.in(sessionRoom(sessionId)).disconnectSockets(true)
  } catch (error) {
    logError(`断开 Session ${sessionId} 连接失败`, error)
  }
}

/**
 * 通知某个 Session 已被撤销：先推 `session:revoked`，再断开该 Session 的所有连接。
 *
 * 必须在数据库事务提交成功之后调用。任何异常都只记录日志，不影响已经提交的撤销结果。
 */
export function notifySessionRevoked(
  sessionId: string,
  reason: SessionRevokeReason,
  revokedAt: string
): void {
  const payload: SessionRevokedPayload = { sessionId, reason, revokedAt }

  emitToSession(sessionId, 'session:revoked', payload)
  disconnectSessionSockets(sessionId)
}

/** 批量通知 Session 撤销 */
export function notifySessionsRevoked(
  entries: readonly { sessionId: string; reason: SessionRevokeReason; revokedAt: string }[]
): void {
  for (const entry of entries) {
    notifySessionRevoked(entry.sessionId, entry.reason, entry.revokedAt)
  }
}
