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

  constructor(status: number, message: string, details?: unknown, code?: string | null) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.details = details
    this.code = code ?? null
  }

  get isUnauthorized(): boolean {
    return this.status === 401
  }

  get isNetworkError(): boolean {
    return this.status === 0
  }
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
          shape.response?.data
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
