import { createApiClient, type ApiClient } from '@polarnight/api-client'
import { env } from '@/config/env'
import { mobileTokenStorage } from './token-storage'

/**
 * 移动端 API 客户端入口。
 *
 * 基址来自 `EXPO_PUBLIC_API_BASE_URL`（见 `src/config/env.ts`）。
 * 在服务端 HTTPS 域名确定之前该值为空：这里必须显式报错，
 * 绝不能静默地把请求发到错误的地址。
 */
export class ApiBaseUrlMissingError extends Error {
  constructor() {
    super(
      'API 基址未配置：请先设置 EXPO_PUBLIC_API_BASE_URL（需要 HTTPS 域名），再调用 API。'
    )
    this.name = 'ApiBaseUrlMissingError'
  }
}

let cachedClient: ApiClient | null = null

/** 是否已经配置了可用的 API 基址 */
export function hasApiBaseUrl(): boolean {
  return env.apiBaseUrl.trim().length > 0
}

/**
 * 获取共享 API 客户端（懒加载单例）。
 * 未配置基址时抛出 {@link ApiBaseUrlMissingError}。
 */
export function getApiClient(): ApiClient {
  if (cachedClient) {
    return cachedClient
  }

  if (!hasApiBaseUrl()) {
    throw new ApiBaseUrlMissingError()
  }

  cachedClient = createApiClient({
    baseURL: env.apiBaseUrl,
    tokenStorage: mobileTokenStorage
  })

  return cachedClient
}

/** 仅供测试：重置单例 */
export function resetApiClient(): void {
  cachedClient = null
}
