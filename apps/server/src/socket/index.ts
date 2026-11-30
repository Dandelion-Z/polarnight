import type { JwtPayload } from 'jsonwebtoken'
import { verify } from 'jsonwebtoken'
import type { Server } from 'socket.io'
import { pool } from '../database/pool'
import { getJwtSecret } from '../services/authService'
import { isValidSessionId, validateSession } from '../services/sessionService'
import { registerMessageHandler } from './messageHandler'
import {
  attachRealtimeServer,
  emitToUser,
  isUserOnline,
  registerSocket,
  unregisterSocket
} from './realtime'

const USER_ID_PATTERN = /^[1-9]\d*$/

type SocketData = {
  userId?: string
  sessionId?: string
  platform?: string
  tokenExp?: number
}

/** 替换旧连接前留出的时间，让客户端能收到 connection:replaced */
const REPLACE_DELAY_MS = 100
/** Token 到期前留出的时间，让客户端能收到 session:token-expired */
const TOKEN_EXPIRED_DELAY_MS = 100

/**
 * 好友上线/下线通知：只在「首个 Session 上线」与「最后一个 Session 下线」时发送，
 * 多设备之间不会反复抖动。
 */
async function notifyFriendsPresence(userId: string, online: boolean): Promise<void> {
  try {
    const result = await pool.query<{ friend_id: string }>(
      'SELECT friend_id FROM friendships WHERE user_id = $1',
      [userId]
    )

    for (const row of result.rows) {
      emitToUser(String(row.friend_id), 'presence:update', { userId, online })
    }
  } catch (error) {
    // 实时通知失败不影响连接本身，客户端可通过 presence:get 重新拉取
    console.error(
      '[socket] 广播好友在线状态失败：',
      error instanceof Error ? error.message : String(error)
    )
  }
}

export function registerSocketHandlers(io: Server): void {
  // 把 Socket.IO 实例交给实时推送模块：HTTP 接口（如同意好友申请）也要向在线用户推送事件
  attachRealtimeServer(io)

  // 握手认证：身份只来自 JWT + 数据库中的 Session，绝不信任客户端提交的 userId
  io.use(async (socket, next) => {
    const auth = socket.handshake.auth as { token?: unknown } | undefined
    const token = auth?.token

    if (typeof token !== 'string' || token.trim().length === 0) {
      next(new Error('unauthorized'))
      return
    }

    let payload: string | JwtPayload

    try {
      payload = verify(token, getJwtSecret(), { algorithms: ['HS256'] })
    } catch {
      next(new Error('unauthorized'))
      return
    }

    if (typeof payload === 'string' || typeof payload.sub !== 'string') {
      next(new Error('unauthorized'))
      return
    }

    const userId = payload.sub
    const sid = payload.sid

    if (!USER_ID_PATTERN.test(userId)) {
      next(new Error('unauthorized'))
      return
    }

    // 第一批签发的 Access Token 都带 sid；没有 sid 的旧 Token 一律拒绝
    if (!isValidSessionId(sid)) {
      next(new Error('unauthorized'))
      return
    }

    const sessionId = sid

    try {
      // HTTP 与 Socket 使用同一套 Session 有效性判断：未撤销、未过期、属于该用户
      const session = await validateSession(sessionId)

      if (!session || session.userId !== userId) {
        next(new Error('unauthorized'))
        return
      }

      // 用户必须存在且未被软删除
      const result = await pool.query('SELECT id FROM users WHERE id = $1 AND is_deleted = FALSE', [
        userId
      ])

      if (result.rowCount === 0) {
        next(new Error('unauthorized'))
        return
      }

      const data = socket.data as SocketData
      data.userId = userId
      data.sessionId = sessionId
      data.platform = session.platform
      data.tokenExp = typeof payload.exp === 'number' ? payload.exp : undefined
    } catch {
      next(new Error('unauthorized'))
      return
    }

    next()
  })

  io.on('connection', (socket) => {
    const data = socket.data as SocketData
    const userId = data.userId
    const sessionId = data.sessionId
    const tokenExp = data.tokenExp

    if (!userId || !sessionId) {
      socket.disconnect(true)
      return
    }

    // 连接前的在线状态：用于判断是否「首个设备上线」
    const wasOnline = isUserOnline(userId)

    // 登记连接：加入 user:{userId} 与 session:{sessionId} 房间
    const replacedSocketIds = registerSocket(socket, { userId, sessionId, platform: data.platform })

    console.log(`Socket.IO 已连接：socket=${socket.id} userId=${userId} sessionId=${sessionId}`)

    // 同一 Session 的旧连接被替换：只影响这个 Session，其他设备不受影响
    for (const socketId of replacedSocketIds) {
      const previousSocket = io.sockets.sockets.get(socketId)

      if (!previousSocket) {
        continue
      }

      previousSocket.emit('connection:replaced', { sessionId })
      setTimeout(() => previousSocket.disconnect(true), REPLACE_DELAY_MS)
    }

    // 首个设备上线：通知好友
    if (!wasOnline) {
      void notifyFriendsPresence(userId, true)
    }

    // Access Token 到期：服务端主动断开当前连接，但 Session 仍然有效（刷新后可用同一 Session 重连）
    const expiryTimer =
      tokenExp !== undefined
        ? setTimeout(
            () => {
              console.log(
                `Socket.IO Token 已过期，断开：socket=${socket.id} userId=${userId} sessionId=${sessionId}`
              )
              socket.emit('session:token-expired', { reason: 'token_expired' })
              setTimeout(() => socket.disconnect(true), TOKEN_EXPIRED_DELAY_MS)
            },
            Math.max(0, tokenExp * 1000 - Date.now())
          )
        : null

    socket.on('presence:get', async () => {
      try {
        // 只根据认证用户 ID 查询其好友范围内的在线用户（多设备汇总）
        const result = await pool.query('SELECT friend_id FROM friendships WHERE user_id = $1', [
          userId
        ])

        const onlineFriendIds = result.rows
          .map((row) => String(row.friend_id))
          .filter((friendId) => isUserOnline(friendId))

        socket.emit('presence:snapshot', { onlineFriendIds })
      } catch (error) {
        console.error('查询在线好友失败：', error instanceof Error ? error.message : String(error))
        socket.emit('presence:snapshot', { onlineFriendIds: [] })
      }
    })

    // 消息发送：身份只使用当前 socket 的认证 userId，广播到双方账号的所有在线设备
    registerMessageHandler(socket, userId)

    socket.on('disconnect', (reason) => {
      if (expiryTimer !== null) {
        clearTimeout(expiryTimer)
      }

      const identity = unregisterSocket(socket)

      console.log(`Socket.IO 已断开：socket=${socket.id} userId=${userId} reason=${reason}`)

      // disconnect 可能重复触发：只有真正清理过连接记录时才判断在线状态
      if (!identity) {
        return
      }

      // 最后一台设备下线才广播离线
      if (!isUserOnline(userId)) {
        void notifyFriendsPresence(userId, false)
      }
    })
  })
}
