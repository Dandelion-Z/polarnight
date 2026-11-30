import type { NextFunction, Request, Response } from 'express'
import { verify } from 'jsonwebtoken'
import { getJwtSecret, JwtConfigError } from '../services/authService'
import { isValidSessionId, validateSession } from '../services/sessionService'

const BEARER_PATTERN = /^Bearer\s+(\S+)$/i
const USER_ID_PATTERN = /^\d+$/

function unauthorized(response: Response): void {
  response.status(401).json({ success: false, error: '未授权' })
}

/**
 * HTTP 认证中间件：
 * 1) JWT 验签（只接受 HS256）
 * 2) 校验 sub 与 sid（没有 sid 的旧 Token 一律 401）
 * 3) 实时查询 user_sessions，要求未撤销、未过期、user_id 匹配
 *
 * Session 状态以数据库为唯一权威，v1 不引入缓存。
 */
export async function requireAuth(
  request: Request,
  response: Response,
  next: NextFunction
): Promise<void> {
  const authorization = request.headers.authorization

  if (!authorization) {
    unauthorized(response)
    return
  }

  const match = BEARER_PATTERN.exec(authorization.trim())

  if (!match) {
    unauthorized(response)
    return
  }

  let secret: string

  try {
    secret = getJwtSecret()
  } catch (error) {
    console.error('JWT 配置错误：', error instanceof JwtConfigError ? error.message : String(error))
    response.status(500).json({ success: false, error: '服务器内部错误' })
    return
  }

  let userId: string
  let sessionId: string

  try {
    // 明确只接受 HS256，防止算法混淆攻击
    const payload = verify(match[1], secret, { algorithms: ['HS256'] })

    if (typeof payload === 'string') {
      unauthorized(response)
      return
    }

    const sub = payload.sub
    const sid = (payload as { sid?: unknown }).sid

    if (typeof sub !== 'string' || !USER_ID_PATTERN.test(sub)) {
      unauthorized(response)
      return
    }

    // 没有 sid 的旧 Access Token 直接拒绝
    if (!isValidSessionId(sid)) {
      unauthorized(response)
      return
    }

    userId = sub
    sessionId = sid
  } catch {
    // 签名错误、过期、格式错误统一 401，不区分具体原因
    unauthorized(response)
    return
  }

  try {
    const session = await validateSession(sessionId)

    if (!session || session.userId !== userId) {
      unauthorized(response)
      return
    }
  } catch (error) {
    console.error('Session 校验失败：', error instanceof Error ? error.message : String(error))
    response.status(500).json({ success: false, error: '服务器内部错误' })
    return
  }

  // 只信任 JWT 中的 sub / sid，不信任请求体或 URL 中的用户标识
  request.userId = userId
  request.sessionId = sessionId
  next()
}
