/**
 * @polarnight/api-client
 *
 * Polar Night 桌面端（Electron）与移动端（React Native / Expo）共用的 HTTP API 客户端。
 * 只依赖 axios 与 @polarnight/shared-types，不依赖 React、React Native、Electron
 * 或任何 Node.js / 浏览器专有的存储 API。
 */
export { createRefreshRequestId } from './client/requestId.js'
export { createApiClient, normalizeBaseUrl } from './client/createApiClient.js'
export type { ApiClient } from './client/createApiClient.js'
export {
  ApiError,
  RequestCancelledError,
  extractErrorCode,
  extractErrorMessage,
  isTerminalRefreshError,
  TERMINAL_REFRESH_CODES,
  UNRECOVERABLE_REFRESH_CODES,
  toApiError
} from './client/errors.js'
export { DEFAULT_REFRESH_IDEMPOTENCY_WINDOW_MS, createRefreshController } from './client/refresh.js'
export type { RefreshController } from './client/refresh.js'
export { installInterceptors } from './client/interceptors.js'
export { toAuthTokens } from './client/types.js'
export type {
  AuthRequestConfig,
  AuthTokens,
  CreateApiClientOptions,
  PendingRefresh,
  RequestOptions,
  SessionManager,
  TokenStorage
} from './client/types.js'

export { createAuthApi } from './auth/index.js'
export type { AuthApi, LogoutInput, RefreshOptions } from './auth/index.js'

export { createProfileApi } from './profile/index.js'
export type { ProfileApi } from './profile/index.js'

export { createFriendsApi } from './friends/index.js'
export type { FriendsApi } from './friends/index.js'

export { createConversationsApi } from './conversations/index.js'
export type {
  ConversationsApi,
  ListConversationsOptions,
  UpdateConversationInput
} from './conversations/index.js'

export { createMessagesApi } from './messages/index.js'
export type { MessagesApi, MessageHistoryQuery } from './messages/index.js'
