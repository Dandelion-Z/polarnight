/**
 * 认证相关的 API 契约，桌面端 / 服务端 / 未来移动端共用。
 *
 * 字段以服务端 `apps/server/src/services/authService.ts` 与
 * `apps/server/src/controllers/authController.ts` 的真实返回结构为准。
 */

/** 登录态中的最小用户信息（对应 JWT 主体与 /api/auth/* 返回的 user 字段） */
export type AuthUser = {
  id: string
  username: string
  nickname: string
}

/** 注册成功返回的用户信息 */
export type RegisteredUser = AuthUser & {
  /** 注册时间（ISO 字符串） */
  createdAt: string
}

/** POST /api/auth/register */
export type RegisterRequest = {
  username: string
  password: string
  nickname: string
}

export type RegisterResponse = {
  success: true
  data: RegisteredUser
}

/** 设备平台枚举，与服务端 user_sessions.platform 的 CHECK 约束一致 */
export type DevicePlatform = 'windows' | 'macos' | 'linux' | 'ios' | 'android' | 'web'

/**
 * 登录时上报的设备信息（必填）。
 * deviceId 由客户端生成并持久化；平台数量与同平台多设备都不受限制。
 */
export type DeviceInfo = {
  /** UUID 或 16~64 位 [A-Za-z0-9_-] */
  deviceId: string
  platform: DevicePlatform
  /** 仅用于展示，可省略；最长 64 个字符 */
  deviceName?: string | null
}

/**
 * Session 标识：PostgreSQL BIGINT 的十进制字符串。
 * 全链路（JWT sid / HTTP / TypeScript）都使用字符串，禁止转成 Number。
 */
export type SessionId = string

/** Session 撤销原因，与服务端 user_sessions.revoke_reason 一致 */
export type SessionRevokeReason =
  'logout' | 'relogin' | 'limit_exceeded' | 'admin' | 'password_changed' | 'replay' | 'expired'

/** 设备管理列表中的单个有效 Session */
export interface SessionInfo {
  sessionId: SessionId
  deviceId: string
  platform: DevicePlatform
  deviceName: string | null
  /** 创建时间（ISO 字符串） */
  createdAt: string
  /** 过期时间（ISO 字符串）；每次成功刷新后滚动到 30 天 / 24 小时之后 */
  expiresAt: string
  /** 是否为发起本次请求的 Session */
  current: boolean
}

/** 认证相关的机器可读错误码（出现在失败响应体的 code 字段） */
export type SessionErrorCode =
  | 'SESSION_REVOKED'
  | 'SESSION_EXPIRED'
  | 'SESSION_NOT_FOUND'
  | 'REFRESH_REPLAY'
  | 'INVALID_IDEMPOTENCY_KEY'
  | 'INVALID_REQUEST_ID'
  | 'DEVICE_REQUIRED'

/** POST /api/auth/login */
export type LoginRequest = {
  username: string
  password: string
  /** 勾选自动登录时服务端签发 30 天滚动 Refresh Token */
  autoLogin: boolean
  /** 设备信息，必填；服务端不提供无设备信息的登录 */
  device: DeviceInfo
}

/** 一次登录 / 刷新成功后签发的凭证与当前用户 */
export type LoginResult = {
  accessToken: string
  tokenType: 'Bearer'
  /** Access Token 有效期，单位：秒 */
  expiresIn: number
  refreshToken: string
  /** Refresh Token 有效期，单位：秒 */
  refreshExpiresIn: number
  /** 该 Refresh Token 是否属于自动登录（长期）凭证 */
  autoLogin: boolean
  /** 本次凭证所属 Session 的 ID（十进制字符串） */
  sessionId: SessionId
  user: AuthUser
}

export type LoginResponse = {
  success: true
  data: LoginResult
}

/**
 * POST /api/auth/refresh：刷新并轮换 Refresh Token（旧 Token 立即失效）。
 *
 * refreshRequestId 是单次逻辑刷新的幂等键：网络超时重试必须复用同一个值，
 * 否则服务端会把旧 Token 的再次提交判定为重放，只撤销该 Session。
 */
export type RefreshSessionRequest = {
  refreshToken: string
  /** UUID；同一次逻辑刷新（含超时重试）必须保持不变 */
  refreshRequestId: string
}

export type RefreshResponse = {
  success: true
  data: LoginResult
}

/** POST /api/auth/logout：只撤销当前 Session（幂等，恒返回 200） */
export type LogoutRequest = {
  refreshToken?: string
}

export type LogoutResponse = {
  success: true
}

/** GET /api/auth/sessions：当前账号的有效设备列表 */
export type SessionsResponse = {
  success: true
  sessions: SessionInfo[]
}

/** DELETE /api/auth/sessions/:sessionId */
export type RevokeSessionResponse = {
  success: true
}
