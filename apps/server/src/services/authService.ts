import { argon2id, hash, verify } from 'argon2'
import { pool } from '../database/pool'
import { ACCESS_TOKEN_TTL_SECONDS, JwtConfigError, getJwtSecret, signAccessToken } from './jwt'
import { recordDailyLoginActivity } from './activityService'
import { isValidPasswordFormat } from './passwordPolicy'
import { issueRefreshToken } from './tokenService'
import {
  PERSISTENT_SESSION_TTL_SECONDS,
  TEMPORARY_SESSION_TTL_SECONDS,
  commitTransaction,
  createSession,
  evictSessionIfNeeded,
  expireStaleSessions,
  findActiveSessionByDevice,
  isValidSessionId,
  revokeSession,
  revokeSessions,
  rollbackTransaction
} from './sessionService'

export { JwtConfigError, getJwtSecret }

/**
 * 登录 / 注册相关的契约与客户端共用，定义在 @polarnight/shared-types。
 * 这里用 type-only 的 re-export 保留原有导出名，调用方无需改动。
 */
import type {
  AuthUser as LoginUser,
  LoginRequest as LoginInput,
  LoginResult,
  RegisterRequest as RegisterInput,
  RegisteredUser
} from '@polarnight/shared-types'

export type { LoginInput, LoginResult, LoginUser, RegisterInput, RegisteredUser }

export class DuplicateUsernameError extends Error {
  constructor() {
    super('用户名已存在')
    this.name = 'DuplicateUsernameError'
  }
}

export class InvalidCredentialsError extends Error {
  constructor() {
    super('用户名或密码错误')
    this.name = 'InvalidCredentialsError'
  }
}

export class InvalidCurrentPasswordError extends Error {
  constructor() {
    super('原密码错误')
    this.name = 'InvalidCurrentPasswordError'
  }
}

export class InvalidNewPasswordError extends Error {
  constructor() {
    super('新密码长度必须为 8～128 个字符')
    this.name = 'InvalidNewPasswordError'
  }
}

export class PasswordUnchangedError extends Error {
  constructor() {
    super('新密码不能与原密码相同')
    this.name = 'PasswordUnchangedError'
  }
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === '23505'
  )
}

export async function registerUser(input: RegisterInput): Promise<RegisteredUser> {
  // 使用 Argon2id 哈希，默认参数：memoryCost 64MB、timeCost 3、parallelism 4
  const passwordHash = await hash(input.password, { type: argon2id })

  try {
    // uid 不在 INSERT 列中：由 users_uid_seq 的 nextval() 连续递增分配
    const result = await pool.query(
      `INSERT INTO users (username, password_hash, nickname)
       VALUES ($1, $2, $3)
       RETURNING id, username, nickname, created_at`,
      [input.username, passwordHash, input.nickname]
    )

    const row = result.rows[0]

    return {
      id: String(row.id),
      username: String(row.username),
      nickname: String(row.nickname),
      createdAt: new Date(row.created_at).toISOString()
    }
  } catch (error) {
    // 序列分配不会产生 UID 冲突，唯一冲突只可能来自用户名
    if (isUniqueViolation(error)) {
      throw new DuplicateUsernameError()
    }

    throw error
  }
}

/**
 * 设备登录：
 * 1) 事务外校验账号密码（避免长时间持有事务与用户锁）
 * 2) 事务内按用户加 advisory lock，串行化同一账号的并发登录
 * 3) 惰性清理过期 Session、撤销同 deviceId 的旧 Session、按上限淘汰最久未续期的 Session
 * 4) 创建新 Session 与新 Refresh Token，最后才签发 Access Token
 */
export async function loginUser(input: LoginInput): Promise<LoginResult> {
  // 参数化查询；软删除用户不允许登录
  const result = await pool.query(
    `SELECT id, username, nickname, password_hash
     FROM users
     WHERE username = $1 AND is_deleted = FALSE`,
    [input.username]
  )

  const row = result.rows[0]

  // 用户不存在与密码错误返回同一个错误，避免泄露用户是否存在
  if (!row) {
    throw new InvalidCredentialsError()
  }

  let passwordMatches: boolean

  try {
    passwordMatches = await verify(String(row.password_hash), input.password)
  } catch {
    // 数据库中的哈希损坏时，也按认证失败处理，不暴露内部细节
    passwordMatches = false
  }

  if (!passwordMatches) {
    throw new InvalidCredentialsError()
  }

  // 调用时校验密钥，缺失或强度不足会抛 JwtConfigError，绝不使用弱密钥签发
  getJwtSecret()

  const userId = String(row.id)
  const username = String(row.username)
  const nickname = String(row.nickname)
  const isPersistent = input.autoLogin
  const ttlSeconds = isPersistent ? PERSISTENT_SESSION_TTL_SECONDS : TEMPORARY_SESSION_TTL_SECONDS

  const client = await pool.connect()

  try {
    await client.query('BEGIN')

    // 同一用户的并发登录互斥：保证有效 Session 数不会突破 10
    await client.query(`SELECT pg_advisory_xact_lock($1::bigint)`, [userId])

    // 过期 Session 惰性清理（同时撤销其 Refresh Token）
    await expireStaleSessions(userId, client)

    // 同设备重新登录：撤销旧 Session，reason=relogin
    const sameDeviceSessionId = await findActiveSessionByDevice(
      userId,
      input.device.deviceId,
      client
    )

    if (sameDeviceSessionId) {
      await revokeSessions([sameDeviceSessionId], 'relogin', client)
    }

    // 设备数量上限：撤销最近一次成功刷新时间最早的有效 Session
    await evictSessionIfNeeded(userId, client)

    const session = await createSession(client, {
      userId,
      device: input.device,
      ttlSeconds
    })

    const issued = await issueRefreshToken(client, {
      userId,
      sessionId: session.sessionId,
      isPersistent
    })

    await commitTransaction(client)

    // 每日活跃积分：密码认证通过后按 UTC 自然日累加，同日重复登录不重复加分
    await recordDailyLoginActivity(userId)

    return {
      accessToken: signAccessToken(userId, username, session.sessionId),
      tokenType: 'Bearer',
      expiresIn: ACCESS_TOKEN_TTL_SECONDS,
      refreshToken: issued.refreshToken,
      refreshExpiresIn: issued.refreshExpiresIn,
      autoLogin: isPersistent,
      sessionId: session.sessionId,
      user: { id: userId, username, nickname }
    }
  } catch (error) {
    try {
      await rollbackTransaction(client)
    } catch {
      // 连接已断开时忽略回滚失败，保留原始错误
    }

    throw error
  } finally {
    client.release()
  }
}

/**
 * 已登录用户修改密码。
 * 只信任认证中间件给出的 userId / sessionId；成功后撤销除当前 Session 外的全部 Session，
 * 当前设备保持登录。
 */
export async function changePassword(
  userId: string,
  currentPassword: string,
  newPassword: string,
  currentSessionId: string | null
): Promise<string[]> {
  const result = await pool.query(
    `SELECT password_hash FROM users WHERE id = $1 AND is_deleted = FALSE`,
    [userId]
  )

  const row = result.rows[0]

  if (!row) {
    throw new InvalidCurrentPasswordError()
  }

  let passwordMatches: boolean

  try {
    passwordMatches = await verify(String(row.password_hash), currentPassword)
  } catch {
    passwordMatches = false
  }

  if (!passwordMatches) {
    throw new InvalidCurrentPasswordError()
  }

  if (!isValidPasswordFormat(newPassword)) {
    throw new InvalidNewPasswordError()
  }

  if (newPassword === currentPassword) {
    throw new PasswordUnchangedError()
  }

  const passwordHash = await hash(newPassword, { type: argon2id })
  const keepSessionId = isValidSessionId(currentSessionId) ? currentSessionId : null

  const client = await pool.connect()

  try {
    await client.query('BEGIN')
    await client.query(`UPDATE users SET password_hash = $2 WHERE id = $1`, [userId, passwordHash])

    const sessions = await client.query<{ id: string }>(
      `SELECT id FROM user_sessions
        WHERE user_id = $1::bigint
          AND revoked_at IS NULL
          AND id <> COALESCE($2::bigint, 0)
        FOR UPDATE`,
      [userId, keepSessionId]
    )

    const revoked = await revokeSessions(
      sessions.rows.map((session) => String(session.id)),
      'password_changed',
      client
    )

    await commitTransaction(client)

    return revoked
  } catch (error) {
    await rollbackTransaction(client).catch(() => {})
    throw error
  } finally {
    client.release()
  }
}

/** 当前设备登出：只撤销当前 Session，不影响其他设备 */
export async function logoutSession(sessionId: string): Promise<boolean> {
  const client = await pool.connect()

  try {
    await client.query('BEGIN')
    const revoked = await revokeSession(sessionId, 'logout', client)
    await commitTransaction(client)
    return revoked
  } catch (error) {
    await rollbackTransaction(client).catch(() => {})
    throw error
  } finally {
    client.release()
  }
}
