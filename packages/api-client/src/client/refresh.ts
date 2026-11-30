import type { AxiosInstance } from 'axios'
import type { LoginResult, RefreshResponse } from '@polarnight/shared-types'
import { ApiError, isTerminalRefreshError, toApiError } from './errors.js'
import { createRefreshRequestId } from './requestId.js'
import type { AuthRequestConfig, PendingRefresh, SessionManager } from './types.js'

/**
 * 默认的 requestId 复用窗口。
 *
 * 服务端 `refresh_idempotency` 缓存有效期是 5 分钟；这里留 1 分钟安全边界，
 * 避免“客户端以为还在窗口内、服务端记录已经过期”导致旧 Token 被当成重放。
 */
export const DEFAULT_REFRESH_IDEMPOTENCY_WINDOW_MS = 4 * 60_000

export type RefreshControllerDeps = {
  http: AxiosInstance
  session: SessionManager
  onAuthCleared?: (error: ApiError) => void
  now?: () => number
  idempotencyWindowMs?: number
}

/** 刷新控制器：单飞、幂等重试、失败分类全部收敛在这里 */
export type RefreshController = {
  /** 刷新一次 Access Token（并发调用共享同一结果） */
  refreshTokens(): Promise<string>
  /** 手动刷新整组凭证（可选显式传入 requestId） */
  refreshSession(refreshRequestId?: string): Promise<LoginResult>
}

/**
 * 创建刷新控制器。
 *
 * 一次逻辑刷新 = 一个 refreshRequestId：
 * - 发出请求前把 `{refreshToken, refreshRequestId, startedAt}` 写入存储；
 * - 网络 / 超时 / 429 / 5xx 失败时保留该记录，重试复用同一个 requestId；
 * - 只有终止性认证失效（会话被撤销、过期、重放、幂等冲突）才清理凭证。
 */
export function createRefreshController(deps: RefreshControllerDeps): RefreshController {
  const now = deps.now ?? (() => Date.now())
  const windowMs = deps.idempotencyWindowMs ?? DEFAULT_REFRESH_IDEMPOTENCY_WINDOW_MS

  let refreshPromise: Promise<LoginResult> | null = null

  async function clearAuthState(error: ApiError): Promise<void> {
    try {
      await deps.session.clearTokens()
    } catch {
      // 清理存储失败不应掩盖原始认证错误
    }

    deps.onAuthCleared?.(error)
  }

  async function discardPending(): Promise<void> {
    try {
      await deps.session.clearPendingRefresh()
    } catch {
      // 旧记录清理失败不影响本轮结果：下次 resolvePending 会因为 Token 不匹配而丢弃
    }
  }

  /**
   * 取出可以复用的待重试记录。
   *
   * 只有“绑定同一个 Refresh Token”且“仍在幂等窗口内”的记录才能复用；
   * 其它情况一律作废，否则会把旧 requestId 用到新的 Token 上，
   * 服务端会返回 409 INVALID_IDEMPOTENCY_KEY。
   */
  async function resolvePending(refreshToken: string): Promise<PendingRefresh | null> {
    const pending = await deps.session.getPendingRefresh()

    if (!pending) {
      return null
    }

    const sameToken = pending.refreshToken === refreshToken
    const fresh = now() - pending.startedAt <= windowMs

    if (sameToken && fresh) {
      return pending
    }

    await discardPending()
    return null
  }

  async function performRefresh(explicitRequestId?: string): Promise<LoginResult> {
    const refreshToken = await deps.session.getRefreshToken()

    if (!refreshToken) {
      const error = new ApiError(401, '登录已过期，请重新登录')
      await clearAuthState(error)
      throw error
    }

    // 只有调用方没指定 ID 时才尝试复用待重试记录
    const pending = explicitRequestId ? null : await resolvePending(refreshToken)
    const refreshRequestId =
      explicitRequestId ?? pending?.refreshRequestId ?? createRefreshRequestId()

    // 必须先落盘再发请求：进程在这之后被杀死，重启后仍能用同一个 ID 重试
    await deps.session.savePendingRefresh({
      refreshToken,
      refreshRequestId,
      startedAt: pending?.startedAt ?? now()
    })

    try {
      const { data } = await deps.http.post<RefreshResponse>(
        '/api/auth/refresh',
        { refreshToken, refreshRequestId },
        { skipAuth: true } as AuthRequestConfig
      )

      await deps.session.saveTokens(data.data)
      await discardPending()
      return data.data
    } catch (caught) {
      const apiError = toApiError(caught)

      if (isTerminalRefreshError(apiError)) {
        await discardPending()
        await clearAuthState(apiError)
        throw apiError
      }

      if (apiError.status === 400) {
        // 400 表示请求根本没进入轮换（缺字段 / requestId 非 UUID）：
        // 旧 Token 仍然有效，丢掉这条记录后可以用新 ID 重新发起。
        await discardPending()
        throw apiError
      }

      // 网络、超时、429、5xx：保留凭证与待重试记录，交给调用方决定何时重试
      throw apiError
    }
  }

  function runRefresh(explicitRequestId?: string): Promise<LoginResult> {
    if (refreshPromise) {
      return refreshPromise
    }

    const promise = performRefresh(explicitRequestId).finally(() => {
      refreshPromise = null
    })

    refreshPromise = promise
    return promise
  }

  return {
    async refreshTokens(): Promise<string> {
      const result = await runRefresh()
      return result.accessToken
    },
    refreshSession(refreshRequestId?: string): Promise<LoginResult> {
      return runRefresh(refreshRequestId)
    }
  }
}
