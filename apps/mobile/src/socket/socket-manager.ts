import {
  isTerminalSocketStatus,
  reduceSocketStatus,
  type SocketEvent,
  type SocketStatus
} from './socket-events'

/** Socket.IO 客户端的最小接口，便于注入假实现做单元测试 */
export type ManagedSocket = {
  readonly connected: boolean
  connect: () => void
  disconnect: () => void
  on: (event: string, handler: (...args: unknown[]) => void) => void
}

export type SocketManagerDeps = {
  /** 用给定 Access Token 创建（尚未连接）的 Socket 实例 */
  createSocket: (accessToken: string) => ManagedSocket
  /** 读取当前 Access Token（含自动刷新，复用 API Client） */
  getAccessToken: () => Promise<string | null>
  /** 强制刷新一次，返回新的 Access Token；失败返回 null（凭证由 API Client 决定是否清理） */
  refreshAccessToken: () => Promise<string | null>
  /** 当前是否处于已登录状态 */
  isAuthenticated: () => boolean
  /** 服务端确认 Session 失效：需要清理本地凭证并回到登录页 */
  onAuthLost: () => void
}

export type SocketManager = {
  connect: () => Promise<void>
  disconnect: () => void
  /** 应用回到前台时调用：只在必要时恢复连接 */
  resume: () => Promise<void>
  readonly status: SocketStatus
  subscribe: (listener: (status: SocketStatus) => void) => () => void
}

/**
 * 单个连接生命周期内最多允许的“认证恢复”次数。
 *
 * 只用于处理 Token 到期 / 握手认证失败：允许刷新一次后重连一次。
 * 成功建立连接（收到 `connect`）会把计数清零，因此后续再次过期仍能恢复；
 * 持续失败则停在 `error`，等待外部触发（前台恢复、重新登录），不会无限循环。
 */
const MAX_RECOVERY_ATTEMPTS = 1

export function createSocketManager(deps: SocketManagerDeps): SocketManager {
  let status: SocketStatus = 'idle'
  let socket: ManagedSocket | null = null
  let socketToken: string | null = null
  let connectPromise: Promise<void> | null = null
  let recoveryAttempts = 0
  const listeners = new Set<(status: SocketStatus) => void>()

  function setStatus(next: SocketStatus): void {
    if (next === status) {
      return
    }
    status = next
    for (const listener of [...listeners]) {
      try {
        listener(status)
      } catch {
        // 监听器异常不影响连接管理
      }
    }
  }

  function apply(event: SocketEvent): void {
    setStatus(reduceSocketStatus(status, event))
  }

  /** 断开并丢弃当前实例（不改变状态） */
  function disposeSocket(): void {
    if (!socket) {
      return
    }
    try {
      socket.disconnect()
    } catch {
      // 已断开时忽略
    }
    socket = null
    socketToken = null
  }

  function attach(instance: ManagedSocket): void {
    instance.on('connect', () => {
      recoveryAttempts = 0
      apply({ type: 'connect' })
    })

    instance.on('disconnect', () => {
      apply({ type: 'disconnect' })
    })

    // 握手失败：可能是 Token 过期。只尝试刷新一次，失败即停止。
    instance.on('connect_error', () => {
      void recoverWithFreshToken()
    })

    instance.on('connection:replaced', () => {
      // 服务端已被同 Session 的新连接替换：本连接主动退出，绝不抢回
      disposeSocket()
      apply({ type: 'replaced' })
    })

    instance.on('session:revoked', () => {
      disposeSocket()
      apply({ type: 'revoked' })
      deps.onAuthLost()
    })

    instance.on('session:token-expired', () => {
      apply({ type: 'token-expired' })
      void recoverWithFreshToken()
    })
  }

  /**
   * 刷新 Token 并用新 Token 重建连接。
   *
   * 只在恢复次数未超限时执行，避免服务端异常导致的无限重连。
   * 刷新失败分两种：
   * - 网络 / 超时 / 5xx：凭证保留，状态置 error，等待前台恢复或手动重试；
   * - 认证失效：API Client 会清凭证并回调 onAuthCleared，认证状态变为未登录，
   *   Provider 随后调用 disconnect()，这里不重复清理。
   */
  async function recoverWithFreshToken(): Promise<void> {
    if (isTerminalSocketStatus(status) || !deps.isAuthenticated()) {
      return
    }

    if (recoveryAttempts >= MAX_RECOVERY_ATTEMPTS) {
      apply({ type: 'error' })
      return
    }
    recoveryAttempts += 1

    const nextToken = await deps.refreshAccessToken()
    if (!nextToken) {
      apply({ type: 'error' })
      return
    }

    disposeSocket()
    socketToken = nextToken
    socket = deps.createSocket(nextToken)
    attach(socket)
    apply({ type: 'connect-start' })
    socket.connect()
  }

  async function connect(): Promise<void> {
    if (isTerminalSocketStatus(status)) {
      return
    }
    if (!deps.isAuthenticated()) {
      return
    }
    if (socket?.connected) {
      return
    }
    if (connectPromise) {
      return connectPromise
    }

    connectPromise = (async () => {
      const token = await deps.getAccessToken()

      // 等待期间可能已经登出：不要再建立连接，避免残留 Socket
      if (!deps.isAuthenticated()) {
        return
      }

      if (!token) {
        // 已登录却没有 Access Token：交给认证层刷新，这里不建连接
        apply({ type: 'error' })
        return
      }

      if (socket && socketToken === token) {
        apply({ type: 'connect-start' })
        socket.connect()
        return
      }

      disposeSocket()
      socketToken = token
      socket = deps.createSocket(token)
      attach(socket)
      apply({ type: 'connect-start' })
      socket.connect()
    })()

    try {
      await connectPromise
    } finally {
      connectPromise = null
    }
  }

  /** 登出 / 未登录：彻底重置，含终态，允许下次登录重新连接 */
  function disconnect(): void {
    disposeSocket()
    recoveryAttempts = 0
    apply({ type: 'reset' })
  }

  async function resume(): Promise<void> {
    if (!deps.isAuthenticated()) {
      disconnect()
      return
    }
    if (isTerminalSocketStatus(status)) {
      // replaced / revoked 是终态：回到前台也不应自动抢占
      return
    }
    if (socket?.connected) {
      return
    }
    // 允许新一轮恢复尝试（例如长时间后台后 Token 已过期）
    recoveryAttempts = 0
    await connect()
  }

  return {
    connect,
    disconnect,
    resume,
    get status(): SocketStatus {
      return status
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    }
  }
}
