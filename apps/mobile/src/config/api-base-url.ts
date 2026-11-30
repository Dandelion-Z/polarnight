/**
 * API 基址的校验规则（纯函数，便于测试）。
 *
 * 背景：开发阶段服务端只在本机 / 局域网提供 HTTP，而正式环境必须是 HTTPS。
 * 这里把「什么地址能用」收敛成一条规则，避免把 localhost 或明文 HTTP
 * 带进正式包。
 */

export type AppEnv = 'development' | 'preview' | 'production'

export type ApiBaseUrlCheck =
  | { ok: true; baseUrl: string; warning?: string }
  | { ok: false; reason: 'missing' | 'malformed' | 'insecure' | 'loopback'; message: string }

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '0.0.0.0', '::1', '[::1]'])

function isLoopback(hostname: string): boolean {
  return LOOPBACK_HOSTS.has(hostname.toLowerCase())
}

/**
 * 校验并规范化 API 基址。
 *
 * @param value   `EXPO_PUBLIC_API_BASE_URL` 原始值
 * @param appEnv  当前环境；只有 production 接受 HTTPS 以外的东西吗？——不，production 只接受 HTTPS
 *
 * 规则：
 * 1. 空值 → missing；
 * 2. 不是 http(s) URL 或带路径以外的东西 → malformed；
 * 3. production：必须是 https，且不能是回环地址；
 * 4. development / preview：允许 http，但回环地址只用于模拟器，会给出警告。
 */
export function checkApiBaseUrl(value: string | null | undefined, appEnv: AppEnv): ApiBaseUrlCheck {
  const raw = (value ?? '').trim()

  if (raw.length === 0) {
    return {
      ok: false,
      reason: 'missing',
      message: 'API 基址未配置：请设置 EXPO_PUBLIC_API_BASE_URL（见 apps/mobile/.env.example）。'
    }
  }

  let url: URL

  try {
    url = new URL(raw)
  } catch {
    return {
      ok: false,
      reason: 'malformed',
      message: `API 基址不是合法的 URL：${raw}`
    }
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return {
      ok: false,
      reason: 'malformed',
      message: `API 基址必须使用 http:// 或 https://：${raw}`
    }
  }

  if (url.search.length > 0 || url.hash.length > 0) {
    return {
      ok: false,
      reason: 'malformed',
      message: `API 基址不能带查询参数或 fragment：${raw}`
    }
  }

  const baseUrl = raw.replace(/\/+$/, '')
  const isProduction = appEnv === 'production'

  if (isProduction && url.protocol !== 'https:') {
    return {
      ok: false,
      reason: 'insecure',
      message: `生产环境必须使用 HTTPS API 基址：${raw}`
    }
  }

  if (isLoopback(url.hostname)) {
    if (isProduction) {
      return {
        ok: false,
        reason: 'loopback',
        message: `生产环境不能使用 localhost / 回环地址：${raw}`
      }
    }

    return {
      ok: true,
      baseUrl,
      warning: `API 基址指向本机地址（${url.hostname}）：只适用于模拟器；真机请改成开发机的局域网 IP。`
    }
  }

  return { ok: true, baseUrl }
}
