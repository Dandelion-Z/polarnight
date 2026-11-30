import type {
  AuthUser,
  LoginRequest,
  LoginResult,
  LoginResponse,
  LogoutResponse,
  RefreshResponse,
  RefreshSessionRequest,
  RegisterRequest,
  RegisterResponse,
  RegisteredUser,
  RevokeSessionResponse,
  SessionInfo,
  SessionsResponse
} from '@polarnight/shared-types'
import { request } from './client'

/**
 * 认证 API 的 DTO 由 @polarnight/shared-types 统一维护，这里只负责发起请求。
 * re-export 让调用方继续使用原来的 `from '../api/auth'` 路径，导入方式不变。
 */
export type {
  AuthUser,
  LoginRequest,
  LoginResult,
  LoginResponse,
  LogoutResponse,
  RefreshResponse,
  RefreshSessionRequest,
  RegisterRequest,
  RegisterResponse,
  RegisteredUser,
  RevokeSessionResponse,
  SessionInfo,
  SessionsResponse
}

export function register(data: RegisterRequest): Promise<RegisterResponse> {
  return request<RegisterResponse>('/api/auth/register', {
    method: 'POST',
    body: data
  })
}

export function login(data: LoginRequest): Promise<LoginResponse> {
  return request<LoginResponse>('/api/auth/login', {
    method: 'POST',
    body: data
  })
}

/**
 * 刷新并轮换 Refresh Token；旧 Token 在服务端立即失效。
 * 超时重试必须复用同一个 refreshRequestId，服务端才能返回缓存的同一结果。
 */
export function refreshSession(
  refreshToken: string,
  refreshRequestId: string
): Promise<RefreshResponse> {
  const body: RefreshSessionRequest = { refreshToken, refreshRequestId }

  return request<RefreshResponse>('/api/auth/refresh', {
    method: 'POST',
    body
  })
}

/** 撤销当前 Refresh Token（退出登录） */
export function revokeSession(refreshToken: string): Promise<LogoutResponse> {
  return request<LogoutResponse>('/api/auth/logout', {
    method: 'POST',
    body: { refreshToken }
  })
}

/** 当前账号的有效设备列表 */
export function listSessions(): Promise<SessionsResponse> {
  return request<SessionsResponse>('/api/auth/sessions')
}

/** 注销指定设备（只能操作自己的 Session） */
export function revokeDeviceSession(sessionId: string): Promise<RevokeSessionResponse> {
  return request<RevokeSessionResponse>(`/api/auth/sessions/${encodeURIComponent(sessionId)}`, {
    method: 'DELETE'
  })
}
