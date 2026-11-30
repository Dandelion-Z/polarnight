import { createHash, randomBytes } from 'node:crypto'
import type { LoginResult, SessionErrorCode, SessionRevokeReason } from '@polarnight/shared-types'
import { pool } from '../database/pool'
import { ACCESS_TOKEN_TTL_SECONDS, signAccessToken } from './jwt'
import { recordDailyLoginActivity } from './activityService'
import {
  PERSISTENT_SESSION_TTL_SECONDS,
  TEMPORARY_SESSION_TTL_SECONDS,
  commitTransaction,
  revokeSession,
  rollbackTransaction,
  validateSession
} from './sessionService'
import {
  decryptRefreshResult,
  encryptRefreshResult,
  findIdempotencyRecord,
  pruneExpiredIdempotencyRecords,
  saveIdempotencyRecord
} from './refreshIdempotencyService'

/** 勾选自动登录（持久）：30 天滚动有效期 */
export const PERSISTENT_REFRESH_TTL_SECONDS = PERSISTENT_SESSION_TTL_SECONDS
/** 未勾选自动登录（临时）：24 小时滚动有效期 */
export const TEMPORARY_REFRESH_TTL_SECONDS = TEMPORARY_SESSION_TTL_SECONDS

const REFRESH_TOKEN_BYTES = 32
// 32 字节随机数的 base64url 编码固定为 43 个字符
const REFRESH_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/
const REQUEST_ID_PATTERN =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/

/** Refresh Token 形态（43 字符 base64url）：格式不合法时无需查库即可判定无效 */
export function isRefreshTokenFormat(value: unknown): value is string {
  return typeof value === 'string' && REFRESH_TOKEN_PATTERN.test(value)
}

/** Refresh 幂等请求 ID 必须是 UUID */
export function isRefreshRequestIdFormat(value: unknown): value is string {
  return typeof value === 'string' && REQUEST_ID_PATTERN.test(value)
}

export class RefreshSessionError extends Error {
  readonly code: SessionErrorCode
  readonly status: number

  constructor(message: string, code: SessionErrorCode, status = 401) {
    super(message)
    this.name = 'RefreshSessionError'
    this.code = code
    this.status = status
  }
}

/** 兼容旧调用点的错误类型：Session 不可用 / Token 无效 */
export class InvalidRefreshTokenError extends RefreshSessionError {
  constructor(code: SessionErrorCode = 'SESSION_REVOKED') {
    super('登录状态已失效，请重新登录', code, 401)
    this.name = 'InvalidRefreshTokenError'
  }
}

/** 同一 requestId 被用于不同 Token / 不同 Session：客户端错误 */
export class IdempotencyConflictError extends RefreshSessionError {
  constructor() {
    super('刷新请求标识与凭证不匹配，请重新登录', 'INVALID_IDEMPOTENCY_KEY', 409)
    this.name = 'IdempotencyConflictError'
  }
}

export type RefreshTokenOwner = {
  id: string
  username: string
  nickname: string
}

export type IssuedRefreshToken = {
  /** 明文 Token，只在响应中返回给客户端，服务端不持久化 */
  refreshToken: string
  /** 过期时间，Unix 毫秒时间戳 */
  refreshExpiresAt: number
  /** 有效期，单位：秒 */
  refreshExpiresIn: number
  isPersistent: boolean
}

export type RefreshRotation = LoginResult

type Queryable = Pick<typeof pool, 'query'>

function ttlSeconds(isPersistent: boolean): number {
  return isPersistent ? PERSISTENT_REFRESH_TTL_SECONDS : TEMPORARY_REFRESH_TTL_SECONDS
}

function generateRefreshToken(): string {
  return randomBytes(REFRESH_TOKEN_BYTES).toString('base64url')
}

export function hashRefreshToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex')
}

/**
 * 为指定 Session 签发新的 Refresh Token。
 * session_id 必须非空；明文只返回给调用方，库里只有 SHA-256。
 */
export async function issueRefreshToken(
  executor: Queryable,
  input: { userId: string; sessionId: string; isPersistent: boolean }
): Promise<IssuedRefreshToken> {
  const token = generateRefreshToken()
  const ttl = ttlSeconds(input.isPersistent)

  const result = await executor.query<{ expires_at: Date | string }>(
    `INSERT INTO refresh_tokens (user_id, session_id, token_hash, is_persistent, expires_at)
     VALUES ($1, $2::bigint, $3, $4, CURRENT_TIMESTAMP + make_interval(secs => $5))
     RETURNING expires_at`,
    [input.userId, input.sessionId, hashRefreshToken(token), input.isPersistent, ttl]
  )

  return {
    refreshToken: token,
    refreshExpiresAt: new Date(result.rows[0].expires_at).getTime(),
    refreshExpiresIn: ttl,
    isPersistent: input.isPersistent
  }
}

/**
 * 撤销单个 Refresh Token 所属的 Session（登出使用）。
 * 找不到 Token / Session 时返回 false（幂等）。
 */
export async function revokeRefreshToken(
  token: string,
  reason: SessionRevokeReason = 'logout'
): Promise<boolean> {
  if (!REFRESH_TOKEN_PATTERN.test(token)) {
    return false
  }

  const result = await pool.query<{ session_id: string | null }>(
    `SELECT session_id FROM refresh_tokens WHERE token_hash = $1`,
    [hashRefreshToken(token)]
  )

  const sessionId = result.rows[0]?.session_id

  if (!sessionId) {
    return false
  }

  const client = await pool.connect()

  try {
    await client.query('BEGIN')
    const revoked = await revokeSession(String(sessionId), reason, client)
    await commitTransaction(client)
    return revoked
  } catch (error) {
    await rollbackTransaction(client).catch(() => {})
    throw error
  } finally {
    client.release()
  }
}

type RotationRow = {
  id: string
  user_id: string
  session_id: string
  is_persistent: boolean
  expires_at: Date | string
  revoked_at: Date | string | null
  session_revoked_at: Date | string | null
  session_expires_at: Date | string
  username: string
  nickname: string
  is_deleted: boolean
}

function toLoginResult(input: {
  userId: string
  username: string
  nickname: string
  sessionId: string
  issued: IssuedRefreshToken
}): LoginResult {
  return {
    accessToken: signAccessToken(input.userId, input.username, input.sessionId),
    tokenType: 'Bearer',
    expiresIn: ACCESS_TOKEN_TTL_SECONDS,
    refreshToken: input.issued.refreshToken,
    refreshExpiresIn: input.issued.refreshExpiresIn,
    autoLogin: input.issued.isPersistent,
    sessionId: input.sessionId,
    user: {
      id: input.userId,
      username: input.username,
      nickname: input.nickname
    }
  }
}

/**
 * 校验并轮换 Refresh Token。
 *
 * 幂等：同一 refreshRequestId（含超时重试）只轮换一次，重试返回加密缓存的结果。
 * 重放：旧 Token 以不同 requestId 再次提交时，只撤销该 Token 所属 Session。
 *
 * 事务内顺序（满足 uq_refresh_tokens_session_current）：
 *   撤销旧 Token → 插入新 Token → 回填 replaced_by_id → 更新 Session.expires_at
 */
export async function rotateRefreshToken(input: {
  refreshToken: string
  refreshRequestId: string
}): Promise<RefreshRotation> {
  if (!REFRESH_TOKEN_PATTERN.test(input.refreshToken)) {
    throw new InvalidRefreshTokenError()
  }

  if (!REQUEST_ID_PATTERN.test(input.refreshRequestId)) {
    throw new RefreshSessionError('refreshRequestId 必须是合法的 UUID', 'INVALID_REQUEST_ID', 400)
  }

  const tokenHash = hashRefreshToken(input.refreshToken)
  const requestId = input.refreshRequestId
  const client = await pool.connect()

  try {
    await client.query('BEGIN')

    // 同一 requestId 的并发请求串行化：第二个请求会在此等待，而不是误判为重放
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [requestId])

    const result = await client.query<RotationRow>(
      `SELECT rt.id, rt.user_id, rt.session_id, rt.is_persistent, rt.expires_at, rt.revoked_at,
              s.revoked_at AS session_revoked_at, s.expires_at AS session_expires_at,
              u.username, u.nickname, u.is_deleted
         FROM refresh_tokens rt
         JOIN user_sessions s ON s.id = rt.session_id
         JOIN users u ON u.id = rt.user_id
        WHERE rt.token_hash = $1
        FOR UPDATE OF rt, s`,
      [tokenHash]
    )

    const row = result.rows[0]

    if (!row) {
      // 旧认证体系（无 Session）或未知 Token：一律拒绝
      await rollbackTransaction(client)
      throw new InvalidRefreshTokenError('SESSION_NOT_FOUND')
    }

    const sessionId = String(row.session_id)
    const userId = String(row.user_id)

    // 先检查幂等缓存：并发重试拿到锁后应返回第一次的结果，而不是重放
    const cached = await findIdempotencyRecord(requestId, client)

    if (cached) {
      if (cached.sessionId !== sessionId || cached.tokenHash !== tokenHash) {
        await rollbackTransaction(client)
        throw new IdempotencyConflictError()
      }

      const session = await validateSession(sessionId, client)

      if (!session) {
        // Session 已撤销 / 过期：即使缓存存在也不得返回旧凭证
        await revokeSession(sessionId, 'expired', client)
        await commitTransaction(client)
        throw new InvalidRefreshTokenError()
      }

      let payload: LoginResult

      try {
        payload = decryptRefreshResult(cached)
      } catch {
        await rollbackTransaction(client)
        throw new IdempotencyConflictError()
      }

      await commitTransaction(client)
      return payload
    }

    // Session 已撤销
    if (row.session_revoked_at !== null) {
      await rollbackTransaction(client)
      throw new InvalidRefreshTokenError('SESSION_REVOKED')
    }

    // Session 过期：同事务撤销它全部 Token
    if (new Date(row.session_expires_at).getTime() <= Date.now()) {
      await revokeSession(sessionId, 'expired', client)
      await commitTransaction(client)
      throw new InvalidRefreshTokenError('SESSION_EXPIRED')
    }

    // 用户已被删除
    if (row.is_deleted) {
      await revokeSession(sessionId, 'admin', client)
      await commitTransaction(client)
      throw new InvalidRefreshTokenError('SESSION_REVOKED')
    }

    // 旧 Token 已被轮换，且没有匹配的幂等记录 → 重放：只撤销该 Session
    if (row.revoked_at !== null) {
      await revokeSession(sessionId, 'replay', client)
      await commitTransaction(client)
      throw new InvalidRefreshTokenError('REFRESH_REPLAY')
    }

    // Token 本身过期
    if (new Date(row.expires_at).getTime() <= Date.now()) {
      await revokeSession(sessionId, 'expired', client)
      await commitTransaction(client)
      throw new InvalidRefreshTokenError('SESSION_EXPIRED')
    }

    const ttl = ttlSeconds(row.is_persistent === true)

    // 1) 先撤销旧 Token（唯一部分索引要求）
    await client.query(
      `UPDATE refresh_tokens
          SET revoked_at = CURRENT_TIMESTAMP
        WHERE id = $1 AND revoked_at IS NULL`,
      [row.id]
    )

    // 2) 插入新 Token
    const issued = await issueRefreshToken(client, {
      userId,
      sessionId,
      isPersistent: row.is_persistent === true
    })

    // 3) 回填 replaced_by_id
    await client.query(
      `UPDATE refresh_tokens
          SET replaced_by_id = (
                SELECT id FROM refresh_tokens
                 WHERE token_hash = $2 AND revoked_at IS NULL
              )
        WHERE id = $1`,
      [row.id, hashRefreshToken(issued.refreshToken)]
    )

    // 4) 滚动延长 Session
    await client.query(
      `UPDATE user_sessions
          SET expires_at = CURRENT_TIMESTAMP + make_interval(secs => $2)
        WHERE id = $1::bigint
          AND revoked_at IS NULL
          AND expires_at > CURRENT_TIMESTAMP`,
      [sessionId, ttl]
    )

    const payload = toLoginResult({
      userId,
      username: String(row.username),
      nickname: String(row.nickname),
      sessionId,
      issued
    })

    // 5) 幂等记录与轮换同事务提交
    const encrypted = encryptRefreshResult(payload, { requestId, sessionId, tokenHash })
    await pruneExpiredIdempotencyRecords(client)
    await saveIdempotencyRecord(client, {
      requestId,
      sessionId,
      tokenHash,
      payload: encrypted
    })

    await commitTransaction(client)

    await recordDailyLoginActivity(userId)

    return payload
  } catch (error) {
    if (!(error instanceof RefreshSessionError)) {
      try {
        await rollbackTransaction(client)
      } catch {
        // 连接已断开时忽略回滚失败，保留原始错误
      }
    }

    throw error
  } finally {
    client.release()
  }
}
