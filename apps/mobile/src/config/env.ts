/**
 * 运行时环境配置。
 *
 * 注意：服务端目前只提供 HTTP 地址，**不要**把这里的占位值改成正式的 iOS API 地址。
 * 移动端在 HTTPS 与证书方案确定之前不进行真实 API 联调；当前阶段只保留入口。
 */

const isProduction = process.env.EXPO_PUBLIC_APP_ENV === 'production'

export const env = {
  /** 应用环境：development / preview / production */
  appEnv: process.env.EXPO_PUBLIC_APP_ENV ?? 'development',
  /**
   * API 基址占位符。真实联调前必须先由服务端提供 HTTPS 域名，
   * iOS 默认 ATS 策略不允许明文 HTTP 请求。
   */
  apiBaseUrl: process.env.EXPO_PUBLIC_API_BASE_URL ?? '',
  /** Socket.IO 基址占位符，同上 */
  socketBaseUrl: process.env.EXPO_PUBLIC_SOCKET_BASE_URL ?? '',
  isProduction
} as const
