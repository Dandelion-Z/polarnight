import axios, { type AxiosInstance } from 'axios'
import type { LoginResult } from '@polarnight/shared-types'
import { createRefreshController } from './refresh.js'
import { installInterceptors } from './interceptors.js'
import {
  toAuthTokens,
  type CreateApiClientOptions,
  type PendingRefresh,
  type SessionManager
} from './types.js'
import { createAuthApi, type AuthApi } from '../auth/index.js'
import { createProfileApi, type ProfileApi } from '../profile/index.js'
import { createFriendsApi, type FriendsApi } from '../friends/index.js'
import { createConversationsApi, type ConversationsApi } from '../conversations/index.js'
import { createMessagesApi, type MessagesApi } from '../messages/index.js'

/**
 * 校验并规范化 baseURL。
 *
 * 空值必须立刻报错：宁可启动失败，也不要静默地把请求发到错误的地址
 * （移动端在 HTTPS 域名确定之前，`env.apiBaseUrl` 就是空字符串）。
 */
export function normalizeBaseUrl(baseURL: string): string {
  const trimmed = baseURL.trim()

  if (trimmed.length === 0) {
    throw new Error('@polarnight/api-client: baseURL 不能为空，请先配置 API 基址后再创建客户端。')
  }

  if (!/^https?:\/\//i.test(trimmed)) {
    throw new Error('@polarnight/api-client: baseURL 必须以 http:// 或 https:// 开头。')
  }

  return trimmed.replace(/\/+$/, '')
}

/** 共享 API 客户端 */
export type ApiClient = {
  /** 底层 axios 实例（测试可替换 adapter；业务代码应优先使用下面的模块） */
  http: AxiosInstance
  auth: AuthApi
  profile: ProfileApi
  friends: FriendsApi
  conversations: ConversationsApi
  messages: MessagesApi
  /** 主动刷新一次 Access Token（并发调用会合并） */
  refreshTokens(): Promise<string>
  /** 清除本地凭证（不通知服务端） */
  clearTokens(): Promise<void>
}

/**
 * 创建平台无关的 API 客户端。
 *
 * - 不读取任何环境变量，baseURL 由应用层注入。
 * - 不直接访问 SecureStore / safeStorage / localStorage，全部通过 `tokenStorage`。
 * - 401 自动刷新并重放一次；并发 401 只会触发一次刷新请求。
 * - 刷新使用幂等 requestId：网络失败后重试会复用同一个 ID（服务端 5 分钟内可重放）。
 * - 只有终止性认证失效才会清理凭证并触发 `onAuthCleared`。
 */
export function createApiClient(options: CreateApiClientOptions): ApiClient {
  const baseURL = normalizeBaseUrl(options.baseURL)
  const storage = options.tokenStorage

  const http = axios.create({
    baseURL,
    timeout: options.timeoutMs ?? 15_000,
    headers: {
      Accept: 'application/json',
      ...options.headers
    }
  })

  const session: SessionManager = {
    async getAccessToken(): Promise<string | null> {
      return storage ? storage.getAccessToken() : null
    },
    async getRefreshToken(): Promise<string | null> {
      return storage ? storage.getRefreshToken() : null
    },
    async saveTokens(result: LoginResult): Promise<void> {
      if (!storage) {
        return
      }

      await storage.saveTokens(toAuthTokens(result, Date.now()))
    },
    async clearTokens(): Promise<void> {
      if (!storage) {
        return
      }

      await storage.clearTokens()

      // 凭证都没了，待重试的刷新记录也必须一起作废
      await session.clearPendingRefresh()
    },
    async getPendingRefresh(): Promise<PendingRefresh | null> {
      return storage?.getPendingRefresh?.() ?? null
    },
    async savePendingRefresh(pending: PendingRefresh): Promise<void> {
      await storage?.savePendingRefresh?.(pending)
    },
    async clearPendingRefresh(): Promise<void> {
      await storage?.clearPendingRefresh?.()
    }
  }

  const refresh = createRefreshController({
    http,
    session,
    onAuthCleared: options.onAuthCleared,
    now: options.now,
    idempotencyWindowMs: options.refreshIdempotencyWindowMs
  })

  installInterceptors(http, {
    storage,
    refreshAccessToken: refresh.refreshTokens
  })

  return {
    http,
    auth: createAuthApi(http, session, refresh.refreshSession),
    profile: createProfileApi(http),
    friends: createFriendsApi(http),
    conversations: createConversationsApi(http),
    messages: createMessagesApi(http),
    refreshTokens: refresh.refreshTokens,
    clearTokens: () => session.clearTokens()
  }
}
