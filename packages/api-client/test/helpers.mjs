import axios from 'axios'

/**
 * 测试用的 axios adapter：不依赖真实网络，也不引入 axios-mock-adapter。
 *
 * handler 接收 axios 的请求配置，返回 { status, data }；
 * 非 2xx 会被转换成 axios 的 AxiosError（带 response），
 * 与真实 adapter 的行为一致，这样拦截器才能拿到状态码。
 */
export function createMockAdapter(handler) {
  const calls = []

  const adapter = async (config) => {
    const record = {
      method: (config.method ?? 'get').toLowerCase(),
      url: config.url,
      baseURL: config.baseURL,
      // 快照请求头：重试时会复用同一个 config 对象并改写 Authorization
      headers: { ...(config.headers ?? {}) },
      data: config.data,
      params: config.params
    }

    calls.push(record)

    const result = await handler(record, config)
    const response = {
      data: result.data ?? null,
      status: result.status,
      statusText: '',
      headers: {},
      config
    }

    if (result.status >= 200 && result.status < 300) {
      return response
    }

    throw new axios.AxiosError(
      result.message ?? `Request failed with status code ${result.status}`,
      'ERR_BAD_REQUEST',
      config,
      null,
      response
    )
  }

  return { adapter, calls }
}

/** 内存版 TokenStorage，用于断言读写行为 */
export function createMemoryStorage(initial = {}) {
  const state = {
    accessToken: initial.accessToken ?? null,
    refreshToken: initial.refreshToken ?? null,
    pendingRefresh: initial.pendingRefresh ?? null,
    cleared: 0,
    saved: [],
    pendingSaved: []
  }

  return {
    state,
    getAccessToken: () => state.accessToken,
    getRefreshToken: () => state.refreshToken,
    saveTokens: (tokens) => {
      state.accessToken = tokens.accessToken
      state.refreshToken = tokens.refreshToken
      state.saved.push(tokens)
    },
    clearTokens: () => {
      state.cleared += 1
      state.accessToken = null
      state.refreshToken = null
    },
    getPendingRefresh: () => state.pendingRefresh,
    savePendingRefresh: (pending) => {
      state.pendingRefresh = pending
      state.pendingSaved.push(pending)
    },
    clearPendingRefresh: () => {
      state.pendingRefresh = null
    }
  }
}

/**
 * 构造一个"没有拿到 HTTP 响应"的 axios 错误。
 *
 * `code` 为 'ECONNABORTED' 表示超时，其余（'ERR_NETWORK'）表示断网 / DNS / 连接失败。
 */
export function networkError(config, code = 'ERR_NETWORK') {
  return new axios.AxiosError(
    code === 'ECONNABORTED' ? 'timeout of 15000ms exceeded' : 'Network Error',
    code,
    config,
    null,
    undefined
  )
}

export function jsonBody(data) {
  return typeof data === 'string' ? JSON.parse(data) : data
}

export function readHeader(record, name) {
  const value = record.headers?.[name] ?? record.headers?.get?.(name)

  if (typeof value === 'string') {
    return value
  }

  // 快照后的请求头是普通对象：按大小写不敏感的方式再找一遍
  const target = name.toLowerCase()

  for (const [key, headerValue] of Object.entries(record.headers ?? {})) {
    if (key.toLowerCase() === target && typeof headerValue === 'string') {
      return headerValue
    }
  }

  return null
}

/** 一份合法的登录 / 刷新结果 */
export function loginResult(overrides = {}) {
  return {
    accessToken: 'access-1',
    tokenType: 'Bearer',
    expiresIn: 900,
    refreshToken: 'refresh-1',
    refreshExpiresIn: 2592000,
    autoLogin: true,
    user: { id: '1', username: 'alice', nickname: 'Alice' },
    ...overrides
  }
}
