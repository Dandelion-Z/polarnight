import { checkApiBaseUrl, type AppEnv } from './api-base-url'

/**
 * 运行时环境配置。
 *
 * 本地开发：把 API 基址写进 `apps/mobile/.env`（参考 `.env.example`）。
 * 真机必须用开发机的**局域网 IP**（例如 `http://192.168.1.23:3000`），
 * 不能用 localhost——手机上的 localhost 指向手机自己。
 *
 * 生产环境：`EXPO_PUBLIC_APP_ENV=production` 时只接受 HTTPS，
 * 且拒绝回环地址，避免开发配置被带进正式包。
 *
 * `EXPO_PUBLIC_*` 变量会被打进客户端 bundle：只放公开配置，绝不放密钥。
 */

const rawAppEnv = process.env.EXPO_PUBLIC_APP_ENV ?? 'development'

function normalizeAppEnv(value: string): AppEnv {
  return value === 'production' || value === 'preview' ? value : 'development'
}

export const env = {
  /** 应用环境：development / preview / production */
  appEnv: normalizeAppEnv(rawAppEnv),
  /**
   * API 基址。为空表示尚未配置——此时任何 API 调用都会抛
   * `ApiBaseUrlMissingError`，不会静默请求错误地址。
   */
  apiBaseUrl: (process.env.EXPO_PUBLIC_API_BASE_URL ?? '').trim(),
  /** Socket.IO 基址（本阶段未使用，保留同一套校验） */
  socketBaseUrl: (process.env.EXPO_PUBLIC_SOCKET_BASE_URL ?? '').trim(),
  isProduction: normalizeAppEnv(rawAppEnv) === 'production'
} as const

export type { AppEnv }

/** API 基址不可用（未配置 / 格式非法 / 不安全） */
export class ApiBaseUrlMissingError extends Error {
  readonly reason: 'missing' | 'malformed' | 'insecure' | 'loopback'

  constructor(reason: 'missing' | 'malformed' | 'insecure' | 'loopback', message: string) {
    super(message)
    this.name = 'ApiBaseUrlMissingError'
    this.reason = reason
  }
}

/**
 * 校验并返回可用的 API 基址；不可用时抛出 {@link ApiBaseUrlMissingError}。
 *
 * 开发环境命中回环地址会在控制台给出提示（真机应当改用局域网 IP）。
 */
export function resolveApiBaseUrl(): string {
  const result = checkApiBaseUrl(env.apiBaseUrl, env.appEnv)

  if (!result.ok) {
    throw new ApiBaseUrlMissingError(result.reason, result.message)
  }

  if (result.warning && __DEV__) {
    console.warn(`[env] ${result.warning}`)
  }

  return result.baseUrl
}

/** 是否已配置可用基址（不会抛错，供首页展示用） */
export function hasUsableApiBaseUrl(): boolean {
  return checkApiBaseUrl(env.apiBaseUrl, env.appEnv).ok
}
