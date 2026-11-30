/**
 * 移动端 HTTP 入口。
 *
 * 具体实现已统一到 `@polarnight/api-client`（跨平台共享）：
 * - 认证、Token 刷新与错误转换都在共享客户端里完成。
 * - 本文件只负责注入移动端的配置（基址来自 `src/config/env.ts`）
 *   和 Token 存储适配器（Expo SecureStore，见 `token-storage.ts`）。
 *
 * 基址未配置 / 不合格时会抛出 `ApiBaseUrlMissingError`，不会静默请求错误地址。
 */
export { getApiClient, hasApiBaseUrl, resetApiClient } from './api-client'
export { ApiBaseUrlMissingError } from '@/config/env'
