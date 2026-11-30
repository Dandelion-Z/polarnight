import type { Request, Response } from 'express'
import {
  DuplicateUsernameError,
  InvalidCredentialsError,
  JwtConfigError,
  loginUser,
  registerUser
} from '../services/authService'
import type { LoginInput, RegisterInput } from '../services/authService'
import { pool } from '../database/pool'
import {
  RefreshSessionError,
  isRefreshRequestIdFormat,
  isRefreshTokenFormat,
  revokeRefreshToken,
  rotateRefreshToken
} from '../services/tokenService'
import {
  findUserSession,
  isValidDeviceId,
  commitTransaction,
  isValidSessionId,
  listSessions,
  revokeSession,
  rollbackTransaction
} from '../services/sessionService'
import { normalizeNickname } from '@polarnight/shared-utils'
import { isValidPasswordFormat } from '../services/passwordPolicy'
import type { DeviceInfo, DevicePlatform } from '@polarnight/shared-types'

const USERNAME_PATTERN = /^[a-z0-9_]+$/
const DEVICE_PLATFORMS: ReadonlySet<string> = new Set<DevicePlatform>([
  'windows',
  'macos',
  'linux',
  'ios',
  'android',
  'web'
])

type ValidationResult<T> = { ok: true; value: T } | { ok: false; message: string }

function fail<T>(message: string): ValidationResult<T> {
  return { ok: false, message }
}

export function validateRegisterInput(body: unknown): ValidationResult<RegisterInput> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return fail('请求体必须是 JSON 对象')
  }

  const { username, password, nickname } = body as Record<string, unknown>

  if (typeof username !== 'string') {
    return fail('username 必须是字符串')
  }

  const normalizedUsername = username.trim().toLowerCase()

  if (normalizedUsername.length < 3 || normalizedUsername.length > 20) {
    return fail('username 长度必须为 3～20 个字符')
  }

  if (!USERNAME_PATTERN.test(normalizedUsername)) {
    return fail('username 只能包含英文字母、数字和下划线')
  }

  if (typeof password !== 'string') {
    return fail('password 必须是字符串')
  }

  if (!isValidPasswordFormat(password)) {
    return fail('password 长度必须为 8～128 个字符')
  }

  if (typeof nickname !== 'string') {
    return fail('nickname 必须是字符串')
  }

  const nicknameResult = normalizeNickname(nickname)

  if (!nicknameResult.ok) {
    return fail(nicknameResult.message)
  }

  return {
    ok: true,
    value: {
      username: normalizedUsername,
      password,
      nickname: nicknameResult.value
    }
  }
}

export function validateDeviceInfo(value: unknown): ValidationResult<DeviceInfo> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return fail('device 不能为空')
  }

  const { deviceId, platform, deviceName } = value as Record<string, unknown>

  if (!isValidDeviceId(deviceId)) {
    return fail('device.deviceId 格式无效')
  }

  if (typeof platform !== 'string' || !DEVICE_PLATFORMS.has(platform)) {
    return fail('device.platform 无效')
  }

  if (deviceName !== undefined && deviceName !== null) {
    if (typeof deviceName !== 'string') {
      return fail('device.deviceName 必须是字符串')
    }

    if (deviceName.length > 64) {
      return fail('device.deviceName 长度不能超过 64')
    }
  }

  return {
    ok: true,
    value: {
      deviceId,
      platform: platform as DevicePlatform,
      deviceName: typeof deviceName === 'string' ? deviceName : null
    }
  }
}

export function validateLoginInput(body: unknown): ValidationResult<LoginInput> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return fail('请求体必须是 JSON 对象')
  }

  const { username, password, autoLogin, device } = body as Record<string, unknown>

  if (autoLogin !== undefined && typeof autoLogin !== 'boolean') {
    return fail('autoLogin 必须是布尔值')
  }

  if (typeof username !== 'string') {
    return fail('username 必须是字符串')
  }

  const normalizedUsername = username.trim().toLowerCase()

  if (normalizedUsername.length < 3 || normalizedUsername.length > 20) {
    return fail('username 长度必须为 3～20 个字符')
  }

  if (!USERNAME_PATTERN.test(normalizedUsername)) {
    return fail('username 只能包含英文字母、数字和下划线')
  }

  if (typeof password !== 'string') {
    return fail('password 必须是字符串')
  }

  if (!isValidPasswordFormat(password)) {
    return fail('password 长度必须为 8～128 个字符')
  }

  // 设备信息必填：不提供无设备信息的登录，也不保留旧协议兼容分支
  const deviceResult = validateDeviceInfo(device)

  if (!deviceResult.ok) {
    return fail(deviceResult.message)
  }

  return {
    ok: true,
    value: {
      username: normalizedUsername,
      password,
      autoLogin: autoLogin === true,
      device: deviceResult.value
    }
  }
}

export async function register(request: Request, response: Response): Promise<void> {
  const validation = validateRegisterInput(request.body)

  if (!validation.ok) {
    response.status(400).json({ success: false, error: validation.message })
    return
  }

  try {
    const user = await registerUser(validation.value)
    response.status(201).json({ success: true, data: user })
  } catch (error) {
    if (error instanceof DuplicateUsernameError) {
      response.status(409).json({ success: false, error: '用户名已被使用' })
      return
    }

    console.error('注册失败：', error instanceof Error ? error.message : String(error))
    response.status(500).json({ success: false, error: '服务器内部错误' })
  }
}

export async function login(request: Request, response: Response): Promise<void> {
  const validation = validateLoginInput(request.body)

  if (!validation.ok) {
    response.status(400).json({ success: false, error: validation.message })
    return
  }

  try {
    const result = await loginUser(validation.value)
    response.status(200).json({ success: true, data: result })
  } catch (error) {
    if (error instanceof InvalidCredentialsError) {
      response.status(401).json({ success: false, error: '用户名或密码错误' })
      return
    }

    if (error instanceof JwtConfigError) {
      console.error('JWT 配置错误：', error.message)
      response.status(500).json({ success: false, error: '服务器内部错误' })
      return
    }

    console.error('登录失败：', error instanceof Error ? error.message : String(error))
    response.status(500).json({ success: false, error: '服务器内部错误' })
  }
}

async function handleRefresh(request: Request, response: Response): Promise<void> {
  const body: unknown = request.body
  const fields =
    typeof body === 'object' && body !== null && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : {}
  const { refreshToken, refreshRequestId } = fields

  if (typeof refreshToken !== 'string' || refreshToken.trim().length === 0) {
    response.status(400).json({ success: false, error: 'refreshToken 不能为空' })
    return
  }

  // 格式不合法说明凭证必然无效：直接 401，不再要求幂等 ID
  if (!isRefreshTokenFormat(refreshToken)) {
    response
      .status(401)
      .json({ success: false, error: '登录状态已失效，请重新登录', code: 'SESSION_REVOKED' })
    return
  }

  if (typeof refreshRequestId !== 'string' || refreshRequestId.trim().length === 0) {
    response
      .status(400)
      .json({ success: false, error: 'refreshRequestId 不能为空', code: 'INVALID_REQUEST_ID' })
    return
  }

  if (!isRefreshRequestIdFormat(refreshRequestId.trim())) {
    response
      .status(400)
      .json({ success: false, error: 'refreshRequestId 格式无效', code: 'INVALID_REQUEST_ID' })
    return
  }

  try {
    const result = await rotateRefreshToken({
      refreshToken,
      refreshRequestId: refreshRequestId.trim()
    })

    response.status(200).json({ success: true, data: result })
  } catch (error) {
    if (error instanceof RefreshSessionError) {
      response.status(error.status).json({
        success: false,
        error: error.message,
        code: error.code
      })
      return
    }

    if (error instanceof JwtConfigError) {
      console.error('JWT 配置错误：', error.message)
      response.status(500).json({ success: false, error: '服务器内部错误' })
      return
    }

    console.error('刷新登录状态失败：', error instanceof Error ? error.message : String(error))
    response.status(500).json({ success: false, error: '服务器内部错误' })
  }
}

async function handleLogout(request: Request, response: Response): Promise<void> {
  const body: unknown = request.body
  const refreshToken =
    typeof body === 'object' && body !== null && !Array.isArray(body)
      ? (body as Record<string, unknown>).refreshToken
      : undefined

  // 退出接口保持幂等：Token 已失效/不存在也返回成功
  if (typeof refreshToken === 'string' && refreshToken.trim().length > 0) {
    try {
      await revokeRefreshToken(refreshToken, 'logout')
    } catch (error) {
      // 撤销失败不影响客户端清理本地状态，但不能把 Token 写进日志
      console.error(
        '撤销 Refresh Token 失败：',
        error instanceof Error ? error.message : String(error)
      )
    }
  }

  response.status(200).json({ success: true })
}

export async function listSessionsHandler(request: Request, response: Response): Promise<void> {
  const userId = request.userId
  const sessionId = request.sessionId

  if (!userId || !sessionId) {
    response.status(401).json({ success: false, error: '未授权' })
    return
  }

  try {
    const sessions = await listSessions(userId, sessionId)
    response.status(200).json({ success: true, sessions })
  } catch (error) {
    console.error('获取设备列表失败：', error instanceof Error ? error.message : String(error))
    response.status(500).json({ success: false, error: '服务器内部错误' })
  }
}

/**
 * DELETE /api/auth/sessions/:sessionId
 * 只能撤销当前用户自己的 Session；越权与不存在使用同一响应，避免泄露 ID 是否存在。
 */
export async function revokeSessionHandler(request: Request, response: Response): Promise<void> {
  const userId = request.userId
  const targetSessionId = request.params.sessionId

  if (!userId) {
    response.status(401).json({ success: false, error: '未授权' })
    return
  }

  if (!isValidSessionId(targetSessionId)) {
    response
      .status(400)
      .json({ success: false, error: 'sessionId 格式无效', code: 'SESSION_NOT_FOUND' })
    return
  }

  try {
    const owned = await findUserSession(userId, targetSessionId)

    if (!owned) {
      response.status(404).json({ success: false, error: '设备不存在', code: 'SESSION_NOT_FOUND' })
      return
    }

    const client = await pool.connect()

    try {
      await client.query('BEGIN')
      await revokeSession(targetSessionId, 'admin', client)
      await commitTransaction(client)
    } catch (error) {
      await rollbackTransaction(client).catch(() => {})
      throw error
    } finally {
      client.release()
    }

    response.status(200).json({ success: true })
  } catch (error) {
    console.error('注销设备失败：', error instanceof Error ? error.message : String(error))
    response.status(500).json({ success: false, error: '服务器内部错误' })
  }
}

export { handleLogout as logout, handleRefresh as refresh }
