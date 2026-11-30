import type { LoginResult } from '@polarnight/shared-types'
import type { InternalAxiosRequestConfig } from 'axios'
import type { ApiError } from './errors.js'

/**
 * API 客户端保存的一组认证凭证。
 *
 * 由应用层的存储适配器（移动端 Expo SecureStore、桌面端 safeStorage）持久化，
 * api-client 本身不接触任何平台存储。
 */
export type AuthTokens = {
  accessToken: string
  /** Access Token 过期时间（Unix 毫秒时间戳），由 expiresIn 换算而来 */
  expiresAt: number
  refreshToken: string
  /** Refresh Token 过期时间（Unix 毫秒时间戳）；未知时为 null */
  refreshExpiresAt: number | null
  /** 该 Refresh Token 是否属于自动登录（长期）凭证 */
  autoLogin: boolean
  /** 当前凭证所属 Session ID（BIGINT 十进制字符串）；服务端未返回时为 null */
  sessionId: string | null
}

/**
 * 一次尚未确认结果的 Refresh 操作。
 *
 * 必须在发出刷新请求之前写入存储：客户端可能在收到响应前被系统杀掉，
 * 重启后只有依赖这条记录才能用同一个 `refreshRequestId` 重试
 * （服务端幂等缓存有效期 5 分钟）。
 */
export type PendingRefresh = {
  /** 本次刷新使用的旧 Refresh Token；用于避免把 requestId 配到别的 Token 上 */
  refreshToken: string
  /** 服务端幂等键（UUID），重试必须复用 */
  refreshRequestId: string
  /** 本次刷新第一次发出的时间（Unix 毫秒时间戳），用于判断是否还在幂等窗口内 */
  startedAt: number
}

/**
 * 平台无关的 Token 存储接口。
 *
 * 允许同步实现（内存 / sessionStorage）或异步实现（SecureStore / safeStorage）。
 * 任何方法都可能被并发调用，实现方需要自行保证幂等。
 *
 * `getPendingRefresh` / `savePendingRefresh` / `clearPendingRefresh` 是可选的：
 * 不实现时，"应用重启后继续用同一 requestId 重试" 的能力退化为仅进程内有效，
 * 其余行为不变。
 */
export interface TokenStorage {
  getAccessToken(): string | null | Promise<string | null>
  getRefreshToken(): string | null | Promise<string | null>
  saveTokens(tokens: AuthTokens): void | Promise<void>
  clearTokens(): void | Promise<void>
  getPendingRefresh?(): PendingRefresh | null | Promise<PendingRefresh | null>
  savePendingRefresh?(pending: PendingRefresh): void | Promise<void>
  clearPendingRefresh?(): void | Promise<void>
}

/** 各接口方法通用的可选参数 */
export type RequestOptions = {
  /** 用于取消请求；取消后抛出 RequestCancelledError（status 0） */
  signal?: AbortSignal
}

/**
 * axios 请求配置上的内部标记。
 *
 * axios 的 mergeConfig 会按值合并未知字段，因此这些标记在重试时仍然有效。
 */
export type AuthRequestConfig = InternalAxiosRequestConfig & {
  /** 不注入 Access Token，也不因 401 触发刷新（登录 / 注册 / 刷新 / 登出） */
  skipAuth?: boolean
  /** 该请求已经因为 401 重试过一次，避免无限循环 */
  authRetried?: boolean
}

export type CreateApiClientOptions = {
  /** API 基址，例如 https://api.example.com；由应用层注入，不允许为空 */
  baseURL: string
  /** Token 存储适配器；未提供时所有请求都不带认证信息 */
  tokenStorage?: TokenStorage
  /** 请求超时（毫秒），默认 15000 */
  timeoutMs?: number
  /** 统一附加的请求头 */
  headers?: Record<string, string>
  /**
   * 刷新失败、认证状态被清理时回调。
   * 应用层可在这里跳转登录页或清理内存中的会话，api-client 不关心 UI。
   * 只有终止性认证失效（见 isTerminalRefreshError）才会触发。
   */
  onAuthCleared?: (error: ApiError) => void
  /**
   * 复用同一个 refreshRequestId 的最大时间窗口（毫秒）。
   * 服务端幂等缓存有效期 5 分钟，默认取 4 分钟留出安全边界。
   */
  refreshIdempotencyWindowMs?: number
  /** 时钟注入（测试用），默认 Date.now */
  now?: () => number
}

/** 把一次登录 / 刷新返回的数据换算成可持久化的凭证 */
export function toAuthTokens(result: LoginResult, now: number): AuthTokens {
  return {
    accessToken: result.accessToken,
    expiresAt: now + result.expiresIn * 1000,
    refreshToken: result.refreshToken,
    refreshExpiresAt:
      typeof result.refreshExpiresIn === 'number' ? now + result.refreshExpiresIn * 1000 : null,
    autoLogin: result.autoLogin,
    sessionId: result.sessionId ?? null
  }
}

/**
 * 客户端内部使用的会话控制：在 {@link TokenStorage} 之上补齐 Token 换算，
 * 供 auth 模块在登录 / 刷新 / 登出后写入或清理凭证。
 */
export type SessionManager = {
  getAccessToken(): Promise<string | null>
  getRefreshToken(): Promise<string | null>
  /** 保存一次登录 / 刷新得到的凭证（按 expiresIn 换算过期时间） */
  saveTokens(result: LoginResult): Promise<void>
  clearTokens(): Promise<void>
  /** 读取尚未确认结果的刷新记录（存储未实现时返回 null） */
  getPendingRefresh(): Promise<PendingRefresh | null>
  savePendingRefresh(pending: PendingRefresh): Promise<void>
  clearPendingRefresh(): Promise<void>
}
