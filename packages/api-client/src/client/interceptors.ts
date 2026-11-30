import type { AxiosInstance } from 'axios'
import { toApiError } from './errors.js'
import type { AuthRequestConfig, TokenStorage } from './types.js'

export type InterceptorDeps = {
  storage?: TokenStorage
  /**
   * 执行一次刷新（内部已做并发合并与幂等重试）。
   * 只有终止性认证失效才会清理凭证；网络 / 超时 / 429 / 5xx 会原样抛出并保留凭证。
   */
  refreshAccessToken: () => Promise<string>
}

function withBearer(config: AuthRequestConfig, token: string): void {
  config.headers = config.headers ?? {}
  config.headers.Authorization = `Bearer ${token}`
}

/**
 * 安装认证拦截器：
 *
 * 1. 请求前注入 Access Token；没有 Access Token 但有 Refresh Token 时先刷新。
 * 2. 响应 401 时刷新一次并重放原请求；同一请求最多重放一次。
 * 3. 登录 / 注册 / 刷新 / 登出等未认证接口通过 `skipAuth` 跳过以上逻辑，
 *    避免在错误的刷新循环里互相触发。
 */
export function installInterceptors(instance: AxiosInstance, deps: InterceptorDeps): void {
  instance.interceptors.request.use(async (config) => {
    const requestConfig = config as AuthRequestConfig

    if (requestConfig.skipAuth) {
      return config
    }

    const { storage } = deps

    if (!storage) {
      return config
    }

    let accessToken = await storage.getAccessToken()
    const refreshToken = await storage.getRefreshToken()

    // 冷启动时只有 Refresh Token：先换一个 Access Token 再发请求
    if (!accessToken && refreshToken) {
      accessToken = await deps.refreshAccessToken()
    }

    if (accessToken) {
      withBearer(requestConfig, accessToken)
    }

    return config
  })

  instance.interceptors.response.use(
    (response) => response,
    async (error: unknown) => {
      const apiError = toApiError(error)
      const config = (error as { config?: AuthRequestConfig } | null)?.config

      if (!config || config.skipAuth || config.authRetried || !apiError.isUnauthorized) {
        throw apiError
      }

      // 该请求已经重放过一次：直接把 401 交回调用方，避免死循环
      config.authRetried = true

      const token = await deps.refreshAccessToken()

      // 重放时沿用原配置（含 data / params / headers），只换 Authorization
      withBearer(config, token)

      return instance.request(config)
    }
  )
}
