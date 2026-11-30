import { createApiClient, type ApiClient, type ApiError } from '@polarnight/api-client'
import { hasUsableApiBaseUrl, resolveApiBaseUrl } from '@/config/env'
import { mobileTokenStorage } from './token-storage'

/**
 * 移动端 API 客户端入口。
 *
 * 基址来自 `EXPO_PUBLIC_API_BASE_URL`（见 `src/config/env.ts`）。
 * 未配置 / 格式非法 / 生产环境用了明文 HTTP 时，这里会显式抛错，
 * 绝不会静默地把请求发到错误的地址。
 */

let cachedClient: ApiClient | null = null

/** 认证状态被 API Client 清理时的监听器（由 AuthProvider 注册） */
type AuthClearedListener = (error: ApiError) => void
const authClearedListeners = new Set<AuthClearedListener>()

/**
 * 订阅“登录态已被清理”事件。
 *
 * 触发场景：Refresh Token 被服务端判定失效（撤销 / 过期 / 重放），
 * 或刷新时收到幂等冲突。网络错误、超时、5xx 不会触发。
 * 返回取消订阅函数。
 */
export function setOnAuthCleared(listener: AuthClearedListener): () => void {
  authClearedListeners.add(listener)
  return () => {
    authClearedListeners.delete(listener)
  }
}

function emitAuthCleared(error: ApiError): void {
  for (const listener of [...authClearedListeners]) {
    try {
      listener(error)
    } catch {
      // 单个监听器出错不影响其他监听器
    }
  }
}

/** 是否已经配置了可用的 API 基址 */
export function hasApiBaseUrl(): boolean {
  return hasUsableApiBaseUrl()
}

/**
 * 获取共享 API 客户端（懒加载单例）。
 * 基址不可用时抛出 `ApiBaseUrlMissingError`。
 */
export function getApiClient(): ApiClient {
  if (cachedClient) {
    return cachedClient
  }

  cachedClient = createApiClient({
    baseURL: resolveApiBaseUrl(),
    tokenStorage: mobileTokenStorage,
    onAuthCleared: emitAuthCleared
  })

  return cachedClient
}

/** 仅供测试：重置单例 */
export function resetApiClient(): void {
  cachedClient = null
}

/** 仅供测试：清空 onAuthCleared 订阅 */
export function resetAuthClearedListeners(): void {
  authClearedListeners.clear()
}
