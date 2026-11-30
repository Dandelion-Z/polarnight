/**
 * HTTP API 的通用信封类型。
 *
 * 服务端所有 JSON 接口都是 `{ success: true, ... }` 或
 * `{ success: false, error: string }`：成功体的业务字段由各接口自己定义，
 * 失败体统一只有 `error` 文案。这里只描述真正跨接口复用的部分。
 */

import type { SessionErrorCode } from './auth.js'

/** 失败响应体（配合 HTTP 4xx/5xx 状态码使用） */
export type ApiErrorBody = {
  success: false
  /** 面向用户的错误文案，客户端可直接展示 */
  error: string
  /**
   * 机器可读的错误码。目前只有认证 / Session 相关接口返回，
   * 客户端应把未知 code 当作普通错误处理，不要据此分支崩溃。
   */
  code?: SessionErrorCode | string
}

/** 成功响应体：业务字段放在 data 中 */
export type ApiSuccess<T> = {
  success: true
  data: T
}

/** 通用响应联合类型；具体接口如需更精确的结构应自行声明 */
export type ApiResponse<T> = ApiSuccess<T> | ApiErrorBody
