import type { AxiosInstance } from 'axios'
import type {
  LoginRequest,
  LoginResponse,
  LoginResult,
  LogoutResponse,
  RefreshResponse,
  RegisterRequest,
  RegisterResponse,
  RegisteredUser,
  RevokeSessionResponse,
  SessionInfo,
  SessionsResponse
} from '@polarnight/shared-types'
import { ApiError } from '../client/errors.js'
import { createRefreshRequestId } from '../client/requestId.js'
import type { AuthRequestConfig, RequestOptions, SessionManager } from '../client/types.js'

/** POST /api/auth/logout 可以不带 body（服务端此时不做任何撤销） */
export type LogoutInput = {
  /** 需要撤销的 Refresh Token；省略时使用当前会话里的 Refresh Token */
  refreshToken?: string
}

/** 手动刷新参数 */
export type RefreshOptions = RequestOptions & {
  /**
   * 幂等请求 ID；网络超时后用同一个 ID 重试可安全拿到同一结果。
   * 省略时自动生成新的 UUID。
   */
  refreshRequestId?: string
}

/**
 * 认证接口。
 *
 * 登录 / 注册 / 刷新 / 登出本身不携带 Access Token，标记 `skipAuth`，
 * 出现 401 也不触发自动刷新（否则会形成循环）。
 * 设备管理接口需要登录，因此不带 `skipAuth`。
 */
export function createAuthApi(http: AxiosInstance, session: SessionManager): AuthApi {
  const skipAuth: AuthRequestConfig['skipAuth'] = true

  return {
    /** POST /api/auth/register → 201 RegisteredUser */
    async register(input: RegisterRequest, options: RequestOptions = {}): Promise<RegisteredUser> {
      const { data } = await http.post<RegisterResponse>('/api/auth/register', input, {
        skipAuth,
        signal: options.signal
      } as AuthRequestConfig)

      return data.data
    },

    /**
     * POST /api/auth/login。
     * 必须携带设备信息（device）；服务端按设备建立独立 Session。
     */
    async login(input: LoginRequest, options: RequestOptions = {}): Promise<LoginResult> {
      const { data } = await http.post<LoginResponse>('/api/auth/login', input, {
        skipAuth,
        signal: options.signal
      } as AuthRequestConfig)

      await session.saveTokens(data.data)
      return data.data
    },

    /**
     * 手动刷新：使用当前存储的 Refresh Token 换取新的一对 Token（服务端会轮换）。
     * 日常请求的 401 刷新由拦截器自动完成，这里只用于显式的主动刷新。
     */
    async refresh(options: RefreshOptions = {}): Promise<LoginResult> {
      const refreshToken = await session.getRefreshToken()

      if (!refreshToken) {
        throw new ApiError(401, '登录已过期，请重新登录')
      }

      const { data } = await http.post<RefreshResponse>(
        '/api/auth/refresh',
        {
          refreshToken,
          refreshRequestId: options.refreshRequestId ?? createRefreshRequestId()
        },
        {
          skipAuth,
          signal: options.signal
        } as AuthRequestConfig
      )

      await session.saveTokens(data.data)
      return data.data
    },

    /**
     * POST /api/auth/logout：撤销当前 Session（服务端幂等，恒返回 200）。
     * 无论服务端是否成功，本地凭证都会被清除。
     */
    async logout(input: LogoutInput = {}): Promise<void> {
      const refreshToken = input.refreshToken ?? (await session.getRefreshToken())

      try {
        await http.post<LogoutResponse>('/api/auth/logout', refreshToken ? { refreshToken } : {}, {
          skipAuth
        } as AuthRequestConfig)
      } finally {
        await session.clearTokens()
      }
    },

    /** GET /api/auth/sessions：当前账号的有效设备列表 */
    async listSessions(options: RequestOptions = {}): Promise<SessionInfo[]> {
      const { data } = await http.get<SessionsResponse>('/api/auth/sessions', {
        signal: options.signal
      })

      return data.sessions
    },

    /** DELETE /api/auth/sessions/:sessionId：注销指定设备（只能操作自己的 Session） */
    async revokeSession(sessionId: string, options: RequestOptions = {}): Promise<void> {
      await http.delete<RevokeSessionResponse>(
        `/api/auth/sessions/${encodeURIComponent(sessionId)}`,
        {
          signal: options.signal
        }
      )
    }
  }
}

/** 认证接口 */
export interface AuthApi {
  register(input: RegisterRequest, options?: RequestOptions): Promise<RegisteredUser>
  login(input: LoginRequest, options?: RequestOptions): Promise<LoginResult>
  refresh(options?: RefreshOptions): Promise<LoginResult>
  logout(input?: LogoutInput): Promise<void>
  listSessions(options?: RequestOptions): Promise<SessionInfo[]>
  revokeSession(sessionId: string, options?: RequestOptions): Promise<void>
}
