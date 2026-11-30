import { io, type Socket } from 'socket.io-client'
import { authSession } from '@/auth/session-instance'
import { useAuthStore } from '@/auth/auth-store'
import { checkApiBaseUrl } from '@/config/api-base-url'
import { env } from '@/config/env'
import { getApiClient } from '@/lib/api-client'
import { mobileTokenStorage } from '@/lib/token-storage'
import { emitAppSocketEvent } from './socket-event-bus'
import { createSocketManager, type ManagedSocket } from './socket-manager'

/**
 * 移动端 Socket 单例。
 *
 * 依赖方向：socket-instance → api-client / token-storage / auth（均为单向），
 * 认证层不 import socket，避免循环依赖。
 */

/** Socket 与 API 共用基址规则；未单独配置时回退到 API 基址 */
function resolveSocketBaseUrl(): string {
  const raw = env.socketBaseUrl || env.apiBaseUrl
  const result = checkApiBaseUrl(raw, env.appEnv)
  if (!result.ok) {
    throw new Error(result.message)
  }
  return result.baseUrl
}

/**
 * 把业务流程关心的事件转发到事件总线。
 * 只做转述，不做业务处理，避免 socket 层依赖 Query / 认证状态。
 */
function attachEventForwarding(socket: Socket): void {
  socket.on('message:new', (message) => {
    emitAppSocketEvent({ type: 'message:new', message })
  })

  socket.on('conversation:read', (payload) => {
    emitAppSocketEvent({ type: 'conversation:read', payload })
  })

  socket.on('conversation:updated', (payload) => {
    emitAppSocketEvent({ type: 'conversation:updated', payload })
  })

  socket.on('friend:accepted', (payload) => {
    emitAppSocketEvent({ type: 'friend:accepted', payload })
  })

  socket.on('presence:update', (payload) => {
    emitAppSocketEvent({ type: 'presence:update', payload })
  })
}

/**
 * 当前可用的 Socket 连接（供消息发送等需要主动 emit 的场景使用）。
 *
 * 只返回「已连接且连接状态为 connected」的实例：被替换、被撤销或断网期间
 * 一律返回 null，调用方据此给出“未连接”的明确反馈而不是把消息扔进黑洞。
 */
let activeSocket: Socket | null = null

export function getActiveSocket(): Socket | null {
  if (!activeSocket || !activeSocket.connected || socketManager.status !== 'connected') {
    return null
  }
  return activeSocket
}

export const socketManager = createSocketManager({
  createSocket: (accessToken) => {
    const socket = io(resolveSocketBaseUrl(), {
      auth: { token: accessToken },
      transports: ['websocket'],
      // 交给 Socket.IO 处理普通网络抖动；次数有限，避免后台无限重连
      reconnection: true,
      reconnectionAttempts: 5,
      reconnectionDelay: 1_000,
      reconnectionDelayMax: 10_000,
      timeout: 10_000,
      autoConnect: false,
      forceNew: true
    })

    attachEventForwarding(socket)
    activeSocket = socket
    return socket as unknown as ManagedSocket
  },

  getAccessToken: async () => mobileTokenStorage.getAccessToken(),

  // 复用 API Client 的单飞刷新（含 pending requestId 幂等），不自己实现 Token 管理
  refreshAccessToken: async () => {
    try {
      return await getApiClient().refreshTokens()
    } catch {
      return null
    }
  },

  isAuthenticated: () => useAuthStore.getState().status === 'authenticated',

  onAuthLost: () => {
    void (async () => {
      try {
        await getApiClient().clearTokens()
      } catch {
        // 清理失败也要把状态切回未登录
      } finally {
        authSession.handleAuthCleared()
      }
    })()
  }
})
