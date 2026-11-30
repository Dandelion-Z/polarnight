import type { ApiErrorBody } from '@polarnight/shared-types'

/**
 * 统一的 API 错误。
 *
 * 与桌面端既有的 `ApiError` 保持相同的形态（status / message / details），
 * 便于桌面端在切换实现时继续使用现有错误处理逻辑。
 *
 * - `status === 0` 表示网络层失败（断网、DNS、服务未启动、请求被取消等）。
 * - 服务端返回 `{ success: false, error }` 时，`message` 取 `error` 字段。
 * - 错误信息中不会出现 Token：服务端本来就不会回显，客户端也不拼接。
 */
export class ApiError extends Error {
  readonly status: number
  readonly details: unknown
  /** 服务端返回的机器可读错误码（如 SESSION_REVOKED / REFRESH_REPLAY），没有则为 null */
  readonly code: string | null
  /** 是否因为请求超时（而不是断网、DNS 失败等其它网络层原因） */
  readonly timedOut: boolean

  constructor(
    status: number,
    message: string,
    details?: unknown,
    code?: string | null,
    timedOut = false
  ) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.details = details
    this.code = code ?? null
    this.timedOut = timedOut
  }

  get isUnauthorized(): boolean {
    return this.status === 401
  }

  /** 没有收到任何 HTTP 响应（断网、DNS、连接被拒、超时等） */
  get isNetworkError(): boolean {
    return this.status === 0
  }

  get isTimeout(): boolean {
    return this.timedOut
  }

  get isRateLimited(): boolean {
    return this.status === 429
  }

  get isServerError(): boolean {
    return this.status >= 500 && this.status <= 599
  }

  /**
   * 本次失败是否“值得重试”：网络层失败、超时、限流、服务端 5xx。
   * 注意这只表示请求可以再发一次，不包含幂等重试语义。
   */
  get isRetryable(): boolean {
    return this.isNetworkError || this.isRateLimited || this.isServerError
  }
}

/**
 * 服务端 Refresh 接口明确返回的“终止性认证失效”错误码。
 *
 * 只有这些错误码（或服务端未附带错误码的 401）才意味着本地凭证不可恢复，
 * 需要清理 Token 并通知应用层重新登录。429 / 5xx / 网络错误都不在其中。
 */
export const TERMINAL_REFRESH_CODES: ReadonlySet<string> = new Set([
  'SESSION_REVOKED',
  'SESSION_EXPIRED',
  'REFRESH_REPLAY',
  'SESSION_NOT_FOUND'
])

/**
 * 幂等请求 ID 与当前凭证不匹配：请求 409 INVALID_IDEMPOTENCY_KEY。
 *
 * 服务端已确认无法用这组（requestId, refreshToken）安全重试，继续重试只会在
 * 重放与回滚之间来回，因此也按终止性认证失效处理。
 */
export const UNRECOVERABLE_REFRESH_CODES: ReadonlySet<string> = new Set([
  ...TERMINAL_REFRESH_CODES,
  'INVALID_IDEMPOTENCY_KEY'
])

/**
 * 判断一个错误是否意味着“Refresh Token / Session 已经不可恢复”。
 *
 * 规则（与服务端实现一一对应）：
 * - 401 且带有终止性错误码 → 终止；
 * - 401 但没有错误码（中间件或代理拒绝）→ 终止；
 * - 409 INVALID_IDEMPOTENCY_KEY → 终止（状态已无法对齐）；
 * - 其余（400 参数错误、429、5xx、网络、超时）→ 不终止，凭证保留。
 */
export function isTerminalRefreshError(error: unknown): boolean {
  if (!(error instanceof ApiError)) {
    return false
  }

  if (error.status === 401) {
    return error.code === null || TERMINAL_REFRESH_CODES.has(error.code)
  }

  if (error.status === 409 && error.code !== null) {
    return UNRECOVERABLE_REFRESH_CODES.has(error.code)
  }

  return false
}

/** 请求在到达服务端之前就被取消（AbortSignal / CancelToken） */
export class RequestCancelledError extends ApiError {
  constructor() {
    super(0, '请求已取消')
    this.name = 'RequestCancelledError'
  }
}

type ErrorShape = {
  status?: unknown
  code?: unknown
  message?: unknown
  response?: { status?: unknown; data?: unknown }
  config?: { signal?: unknown }
  isAxiosError?: boolean
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/** 从响应体里取出服务端约定的面向用户文案 */
export function extractErrorMessage(payload: unknown): string | null {
  if (!isRecord(payload)) {
    return null
  }

  const body = payload as Partial<ApiErrorBody>
  const message = body.error

  if (typeof message === 'string' && message.trim().length > 0) {
    return message
  }

  return null
}

/** 读取服务端返回的机器可读错误码 */
export function extractErrorCode(payload: unknown): string | null {
  if (!isRecord(payload)) {
    return null
  }

  const code = (payload as Partial<ApiErrorBody>).code

  return typeof code === 'string' && code.length > 0 ? code : null
}

function isCancelled(shape: ErrorShape): boolean {
  // ECONNABORTED 在 axios 里同时表示超时，只有 ERR_CANCELED 是主动取消
  return shape.code === 'ERR_CANCELED'
}

/**
 * 把 axios 抛出的错误归一化成 {@link ApiError}。
 * 已经是我们自己的错误时原样返回，避免重复包装。
 */
export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) {
    return error
  }

  if (isRecord(error)) {
    const shape = error as ErrorShape

    if (shape.isAxiosError === true || 'isAxiosError' in shape) {
      if (isCancelled(shape)) {
        return new RequestCancelledError()
      }

      const status = typeof shape.response?.status === 'number' ? shape.response.status : 0

      if (status === 0) {
        const timeout = shape.code === 'ETIMEDOUT' || shape.code === 'ECONNABORTED'
        return new ApiError(
          0,
          timeout ? '请求超时，请稍后重试。' : '无法连接服务器，请检查网络连接。',
          shape.response?.data,
          null,
          timeout
        )
      }

      return new ApiError(
        status,
        extractErrorMessage(shape.response?.data) ?? `请求失败（HTTP ${status}）`,
        shape.response?.data,
        extractErrorCode(shape.response?.data)
      )
    }

    if (typeof shape.message === 'string' && shape.message.length > 0) {
      return new ApiError(0, shape.message, undefined)
    }
  }

  return new ApiError(0, '请求失败')
}
