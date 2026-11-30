import type {
  FriendAcceptedPayload,
  MessageItem,
  MessageSendAck,
  PresenceSnapshot,
  SendMessageInput as SharedSendMessageInput,
  SocketStatus
} from '@polarnight/shared-types'
import { io } from 'socket.io-client'
import type { Socket } from 'socket.io-client'
import { getSession } from '../auth/session'

const DEFAULT_SOCKET_URL = 'http://localhost:3000'
// StrictMode 下 effect 会立刻卸载再挂载，延迟销毁可避免无意义的重连
const DISPOSE_DELAY_MS = 100
const MESSAGE_ACK_TIMEOUT_MS = 10_000

/**
 * Socket 事件负载与连接状态由 @polarnight/shared-types 统一维护；
 * 这里沿用桌面端既有的类型名做别名，调用点无需改动。
 */
export type { PresenceSnapshot, SocketStatus }

/** 服务端消息（message:new 的事件负载，也是 ack 中的 message 字段） */
export type ChatMessage = MessageItem

/** friend:accepted 事件负载 */
export type FriendAcceptedEvent = FriendAcceptedPayload

/** message:send 事件负载 */
export type SendMessageInput = SharedSendMessageInput

/** message:send 的 ACK */
export type SendMessageAck = MessageSendAck

type StatusListener = (status: SocketStatus) => void
type PresenceListener = (snapshot: PresenceSnapshot | null) => void
type MessageListener = (message: ChatMessage) => void
type FriendAcceptedListener = (event: FriendAcceptedEvent) => void

let socket: Socket | null = null
let status: SocketStatus = 'idle'
let refCount = 0
let disposeTimer: ReturnType<typeof setTimeout> | null = null
let presenceSnapshot: PresenceSnapshot | null = null
const statusListeners = new Set<StatusListener>()
const presenceListeners = new Set<PresenceListener>()
const messageListeners = new Set<MessageListener>()
const friendAcceptedListeners = new Set<FriendAcceptedListener>()

function notifyStatus(nextStatus: SocketStatus): void {
  status = nextStatus

  for (const listener of statusListeners) {
    listener(nextStatus)
  }
}

function notifyPresence(snapshot: PresenceSnapshot | null): void {
  presenceSnapshot = snapshot

  for (const listener of presenceListeners) {
    listener(snapshot)
  }
}

function notifyMessage(message: ChatMessage): void {
  for (const listener of messageListeners) {
    listener(message)
  }
}

function notifyFriendAccepted(event: FriendAcceptedEvent): void {
  for (const listener of friendAcceptedListeners) {
    listener(event)
  }
}

function parseChatMessage(payload: unknown): ChatMessage | null {
  if (typeof payload !== 'object' || payload === null) {
    return null
  }

  const value = payload as Record<string, unknown>

  if (
    typeof value.id !== 'string' ||
    typeof value.messageId !== 'string' ||
    typeof value.senderId !== 'string' ||
    typeof value.receiverId !== 'string' ||
    typeof value.content !== 'string' ||
    typeof value.createdAt !== 'string'
  ) {
    return null
  }

  return {
    id: value.id,
    messageId: value.messageId,
    senderId: value.senderId,
    receiverId: value.receiverId,
    content: value.content,
    createdAt: value.createdAt
  }
}

function isSendMessageAck(payload: unknown): payload is SendMessageAck {
  if (typeof payload !== 'object' || payload === null) {
    return false
  }

  const value = payload as Record<string, unknown>

  if (value.ok === true) {
    return parseChatMessage(value.message) !== null
  }

  if (value.ok === false) {
    return typeof value.code === 'string' && typeof value.message === 'string'
  }

  return false
}

function parsePresenceSnapshot(payload: unknown): PresenceSnapshot | null {
  if (typeof payload !== 'object' || payload === null) {
    return null
  }

  const ids = (payload as { onlineFriendIds?: unknown }).onlineFriendIds

  if (!Array.isArray(ids)) {
    return null
  }

  return {
    onlineFriendIds: ids.filter((id): id is string => typeof id === 'string')
  }
}

function parseFriendAccepted(payload: unknown): FriendAcceptedEvent | null {
  if (typeof payload !== 'object' || payload === null) {
    return null
  }

  const value = payload as Record<string, unknown>
  const friend = value.friend as Record<string, unknown> | null | undefined

  if (
    typeof value.requestId !== 'string' ||
    (value.role !== 'requester' && value.role !== 'accepter') ||
    typeof friend !== 'object' ||
    friend === null ||
    typeof friend.id !== 'string' ||
    typeof friend.nickname !== 'string'
  ) {
    return null
  }

  return {
    requestId: value.requestId,
    role: value.role,
    friend: {
      id: friend.id,
      nickname: friend.nickname,
      avatarUrl: typeof friend.avatarUrl === 'string' ? friend.avatarUrl : null
    }
  }
}

function getSocketUrl(): string {
  const baseUrl = import.meta.env.VITE_API_BASE_URL ?? DEFAULT_SOCKET_URL
  return baseUrl.replace(/\/+$/, '')
}

function createSocket(): Socket {
  const instance = io(getSocketUrl(), {
    autoConnect: false,
    transports: ['websocket', 'polling'],
    // 每次握手都重新读取当前 Session，避免使用创建连接时的旧 Token
    auth: (callback) => {
      const session = getSession()
      callback({ token: session?.accessToken ?? '' })
    }
  })

  instance.on('connect', () => {
    notifyStatus('connected')
  })

  // 同一 Session 的连接被新连接替换（例如重复打开窗口）：不是被踢下线，Session 仍然有效
  let replacedBySameSession = false
  // Session 已被服务端撤销：必须停止重连并清理登录态
  let revokedByServer = false

  instance.on('connection:replaced', () => {
    replacedBySameSession = true
    notifyPresence(null)
    // 服务端断开旧连接；这里停止自动重连，避免两个窗口互相顶替
    instance.io.reconnection(false)
    instance.disconnect()
    notifyStatus('replaced')
  })

  instance.on('session:revoked', () => {
    revokedByServer = true
    notifyPresence(null)
    instance.io.reconnection(false)
    instance.disconnect()
    notifyStatus('revoked')
  })

  // Access Token 到期：Session 仍有效，等待应用刷新 Token 后重新连接
  instance.on('session:token-expired', () => {
    notifyStatus('disconnected')
  })

  instance.on('disconnect', () => {
    notifyPresence(null)

    // 认证失败 / 被替换 / 被撤销时保持专用状态，不要被普通断开覆盖
    if (status === 'unauthorized' || replacedBySameSession || revokedByServer) {
      return
    }

    notifyStatus('disconnected')
  })

  instance.on('connect_error', (error) => {
    notifyPresence(null)

    if (error.message === 'unauthorized') {
      // 身份认证失败：停止自动重连，避免用无效 Token 无限尝试
      notifyStatus('unauthorized')
      instance.io.reconnection(false)
      instance.disconnect()
      return
    }

    // 网络错误：交给 Socket.IO 自动重连
    notifyStatus('disconnected')
  })

  instance.on('presence:update', (payload: unknown) => {
    if (typeof payload !== 'object' || payload === null) {
      return
    }

    const { userId: friendId, online } = payload as { userId?: unknown; online?: unknown }

    if (typeof friendId !== 'string' || typeof online !== 'boolean') {
      return
    }

    // 只有在已经收到过快照后才做增量更新，避免用不完整数据覆盖未知状态
    if (!presenceSnapshot) {
      return
    }

    const ids = new Set(presenceSnapshot.onlineFriendIds)

    if (online) {
      ids.add(friendId)
    } else {
      ids.delete(friendId)
    }

    notifyPresence({ onlineFriendIds: [...ids] })
  })

  instance.on('presence:snapshot', (payload: unknown) => {
    const snapshot = parsePresenceSnapshot(payload)

    if (snapshot) {
      notifyPresence(snapshot)
    }
  })

  instance.on('message:new', (payload: unknown) => {
    const message = parseChatMessage(payload)

    if (message) {
      notifyMessage(message)
    }
  })

  instance.on('friend:accepted', (payload: unknown) => {
    const event = parseFriendAccepted(payload)

    if (event) {
      notifyFriendAccepted(event)
    }
  })

  instance.io.on('reconnect_attempt', () => {
    if (status !== 'unauthorized' && status !== 'replaced' && status !== 'revoked') {
      notifyStatus('connecting')
    }
  })

  return instance
}

/** 建立连接（引用计数，重复调用不会创建多个 Socket） */
export function connectSocket(): void {
  if (disposeTimer !== null) {
    clearTimeout(disposeTimer)
    disposeTimer = null
  }

  refCount += 1

  if (!socket) {
    socket = createSocket()
  }

  // 认证失败后不再自动尝试，等待下一次登录建立新连接
  if (status === 'unauthorized') {
    return
  }

  notifyStatus('connecting')
  socket.connect()
}

/** 断开连接（引用计数归零后延迟销毁，兼容 StrictMode） */
export function disconnectSocket(): void {
  refCount = Math.max(0, refCount - 1)

  if (refCount > 0) {
    return
  }

  if (disposeTimer !== null) {
    clearTimeout(disposeTimer)
  }

  disposeTimer = setTimeout(() => {
    disposeTimer = null

    if (refCount > 0) {
      return
    }

    if (socket) {
      socket.removeAllListeners()
      socket.disconnect()
      socket = null
    }

    notifyPresence(null)
    notifyStatus('idle')
  }, DISPOSE_DELAY_MS)
}

export function getSocketStatus(): SocketStatus {
  return status
}

export function subscribeSocketStatus(listener: StatusListener): () => void {
  statusListeners.add(listener)
  listener(status)

  return () => {
    statusListeners.delete(listener)
  }
}

/** 请求在线好友快照；未连接时清空本地快照 */
export function requestPresenceSnapshot(): void {
  if (!socket || !socket.connected || status !== 'connected') {
    notifyPresence(null)
    return
  }

  socket.emit('presence:get')
} /**
 * Access Token 刷新成功后重建连接。
 *
 * 服务端会在握手所用 Token 到期时主动断开 Socket，因此在刷新后用新 Token
 * 重新握手，保持在线状态与消息补拉机制不变。
 */
export function refreshSocketAuth(): void {
  if (!socket) {
    return
  }

  const wasUnauthorized = status === 'unauthorized'

  if (wasUnauthorized) {
    // 之前因 Token 失效停止了自动重连，刷新成功后恢复
    socket.io.reconnection(true)
  }

  if (socket.connected) {
    notifyStatus('connecting')
    socket.disconnect()
    socket.connect()
    return
  }

  if (wasUnauthorized) {
    notifyStatus('connecting')
    socket.connect()
  }
}

export function getPresenceSnapshot(): PresenceSnapshot | null {
  return presenceSnapshot
}

export function subscribePresence(listener: PresenceListener): () => void {
  presenceListeners.add(listener)
  listener(presenceSnapshot)

  return () => {
    presenceListeners.delete(listener)
  }
}

/** 订阅接收方的新消息事件；返回取消订阅函数 */
export function subscribeMessages(listener: MessageListener): () => void {
  messageListeners.add(listener)

  return () => {
    messageListeners.delete(listener)
  }
}

/** 订阅好友申请通过事件（双方都会收到）；返回取消订阅函数 */
export function subscribeFriendAccepted(listener: FriendAcceptedListener): () => void {
  friendAcceptedListeners.add(listener)

  return () => {
    friendAcceptedListeners.delete(listener)
  }
}

/**
 * 发送消息并等待服务端 ACK。
 *
 * 不生成新的 messageId；断线/超时后重试必须由调用方复用原 messageId。
 */
export function sendChatMessage(input: SendMessageInput): Promise<SendMessageAck> {
  const activeSocket = socket

  if (!activeSocket || !activeSocket.connected || status !== 'connected') {
    return Promise.resolve({
      ok: false,
      code: 'DISCONNECTED',
      message: '当前未连接到服务器，请稍后重试'
    })
  }

  return new Promise((resolve) => {
    let settled = false

    const finish = (result: SendMessageAck): void => {
      if (settled) {
        return
      }

      settled = true
      activeSocket.off('disconnect', onDisconnect)
      resolve(result)
    }

    const onDisconnect = (): void => {
      finish({
        ok: false,
        code: 'DISCONNECTED',
        message: '连接已断开，请重试（请复用同一 messageId）'
      })
    }

    activeSocket.once('disconnect', onDisconnect)

    activeSocket
      .timeout(MESSAGE_ACK_TIMEOUT_MS)
      .emit('message:send', input, (error: Error | null, response: unknown) => {
        activeSocket.off('disconnect', onDisconnect)

        if (settled) {
          return
        }

        if (error) {
          finish({
            ok: false,
            code: 'TIMEOUT',
            message: '发送确认超时，请重试（请复用同一 messageId）'
          })
          return
        }

        if (!isSendMessageAck(response)) {
          finish({
            ok: false,
            code: 'INVALID_ACK',
            message: '服务器返回了无法识别的发送结果'
          })
          return
        }

        finish(response)
      })
  })
}
