import { pool } from '../database/pool'
import type { DevicePlatform, SessionInfo, SessionRevokeReason } from '@polarnight/shared-types'
import { notifySessionsRevoked } from '../socket/realtime'

/** 每个账号允许同时存在的有效 Session 数量上限 */
export const MAX_ACTIVE_SESSIONS = 10

/** 会话策略：持久登录（移动端固定、桌面端勾选自动登录）30 天滚动 */
export const PERSISTENT_SESSION_TTL_SECONDS = 30 * 24 * 60 * 60
/** 临时登录（桌面端未勾选自动登录）24 小时滚动 */
export const TEMPORARY_SESSION_TTL_SECONDS = 24 * 60 * 60

const SESSION_ID_PATTERN = /^[1-9][0-9]{0,18}$/
const DEVICE_ID_PATTERN = /^[A-Za-z0-9_-]{16,64}$/

/** 数据库执行器：连接池或事务内的客户端 */
type Executor = Pick<typeof pool, 'query'>

export type CreateSessionInput = {
  userId: string
  device: {
    deviceId: string
    platform: DevicePlatform
    deviceName?: string | null
  }
  /** 会话（及其 Refresh Token）的有效期，单位：秒 */
  ttlSeconds: number
}

export type CreatedSession = {
  sessionId: string
  expiresAt: Date
}

export type ValidatedSession = {
  sessionId: string
  userId: string
  platform: DevicePlatform
}

export type PendingSessionRevocation = {
  sessionId: string
  reason: SessionRevokeReason
  revokedAt: string
}

/**
 * 事务内已经撤销、但尚未提交的 Session。
 *
 * 撤销可能发生在事务中途（重新登录、设备上限、改密、重放……），此时绝不能发送
 * `session:revoked`：事务一旦回滚，用户会被误踢下线。因此这里按执行器（连接）暂存，
 * 由调用方在 COMMIT 之后通过 `commitTransaction()` 统一发送，ROLLBACK 时丢弃。
 */
const pendingRevocations = new WeakMap<object, Map<string, PendingSessionRevocation>>()

function isTransactionClient(executor: Executor): boolean {
  return executor !== pool
}

function recordPendingRevocation(executor: Executor, entry: PendingSessionRevocation): void {
  if (!isTransactionClient(executor)) {
    // 没有事务包裹时，撤销已经立即生效，可以直接通知
    notifySessionsRevoked([entry])
    return
  }

  const key = executor as object
  let entries = pendingRevocations.get(key)

  if (!entries) {
    entries = new Map<string, PendingSessionRevocation>()
    pendingRevocations.set(key, entries)
  }

  entries.set(entry.sessionId, entry)
}

/** 取出并清空待发送的撤销通知（不发送；供 commit/rollback 使用） */
function takePendingRevocations(executor: Executor): PendingSessionRevocation[] {
  const key = executor as object
  const entries = pendingRevocations.get(key)

  if (!entries) {
    return []
  }

  pendingRevocations.delete(key)
  return [...entries.values()]
}

/**
 * 提交事务，并在提交成功后发送 Session 撤销通知。
 *
 * 通知失败只记录日志，不会影响已经提交的撤销结果。
 */
export async function commitTransaction(executor: Executor): Promise<void> {
  await executor.query('COMMIT')
  const entries = takePendingRevocations(executor)

  if (entries.length > 0) {
    try {
      notifySessionsRevoked(entries)
    } catch (error) {
      console.error(
        '[session] 发送 Session 撤销通知失败：',
        error instanceof Error ? error.message : String(error)
      )
    }
  }
}

/** 回滚事务，并丢弃本次事务内暂存的撤销通知 */
export async function rollbackTransaction(executor: Executor): Promise<void> {
  try {
    await executor.query('ROLLBACK')
  } finally {
    takePendingRevocations(executor)
  }
}

export type SessionListEntry = SessionInfo

type SessionRow = {
  id: string
  user_id: string
  device_id: string
  platform: string
  device_name: string | null
  created_at: Date | string
  expires_at: Date | string
}

/** Session ID 在 JS/TS/JWT/HTTP 中一律是 PostgreSQL BIGINT 的十进制字符串 */
export function isValidSessionId(value: unknown): value is string {
  return typeof value === 'string' && SESSION_ID_PATTERN.test(value)
}

export function isValidDeviceId(value: unknown): value is string {
  return typeof value === 'string' && DEVICE_ID_PATTERN.test(value)
}

export function toIsoString(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString()
}

/**
 * 创建 Session。必须在事务内与 Refresh Token 一起提交。
 * id 由 PostgreSQL 生成，返回时保持字符串（BIGINT 转 Number 会丢精度）。
 */
export async function createSession(
  executor: Executor,
  input: CreateSessionInput
): Promise<CreatedSession> {
  const result = await executor.query<{ id: string; expires_at: Date | string }>(
    `INSERT INTO user_sessions (user_id, device_id, platform, device_name, expires_at)
     VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP + make_interval(secs => $5))
     RETURNING id, expires_at`,
    [
      input.userId,
      input.device.deviceId,
      input.device.platform,
      input.device.deviceName ?? null,
      input.ttlSeconds
    ]
  )

  const row = result.rows[0]

  return {
    sessionId: String(row.id),
    expiresAt: new Date(row.expires_at)
  }
}

/**
 * 校验 Session 是否仍然有效：未撤销且未过期。
 * 每次 HTTP 认证都会调用，数据库是唯一权威（v1 不引入缓存）。
 */
export async function validateSession(
  sessionId: string,
  executor: Executor = pool
): Promise<ValidatedSession | null> {
  if (!isValidSessionId(sessionId)) {
    return null
  }

  const result = await executor.query<{ id: string; user_id: string; platform: string }>(
    `SELECT id, user_id, platform
       FROM user_sessions
      WHERE id = $1::bigint
        AND revoked_at IS NULL
        AND expires_at > CURRENT_TIMESTAMP`,
    [sessionId]
  )

  const row = result.rows[0]

  if (!row) {
    return null
  }

  return {
    sessionId: String(row.id),
    userId: String(row.user_id),
    platform: String(row.platform) as DevicePlatform
  }
}

/** 读取 Session（不判断有效性），用于错误分类与设备列表 */
export async function getSession(
  sessionId: string,
  executor: Executor = pool
): Promise<(ValidatedSession & { revoked: boolean; expired: boolean }) | null> {
  if (!isValidSessionId(sessionId)) {
    return null
  }

  const result = await executor.query<{
    id: string
    user_id: string
    platform: string
    revoked_at: Date | string | null
    expired: boolean
  }>(
    `SELECT id, user_id, platform, revoked_at, expires_at <= CURRENT_TIMESTAMP AS expired
       FROM user_sessions
      WHERE id = $1::bigint`,
    [sessionId]
  )

  const row = result.rows[0]

  if (!row) {
    return null
  }

  return {
    sessionId: String(row.id),
    userId: String(row.user_id),
    platform: String(row.platform) as DevicePlatform,
    revoked: row.revoked_at !== null,
    expired: row.expired === true
  }
}

/**
 * 撤销单个 Session，并在同一事务内撤销它全部未撤销的 Refresh Token。
 *
 * 所有撤销场景（登出、重新登录、设备上限、改密、重放、过期）都必须经过这里，
 * 不允许各业务模块自行分散更新两张表。
 */
export async function revokeSession(
  sessionId: string,
  reason: SessionRevokeReason,
  executor: Executor
): Promise<boolean> {
  if (!isValidSessionId(sessionId)) {
    return false
  }

  const result = await executor.query<{ revoked_at: Date | string }>(
    `UPDATE user_sessions
        SET revoked_at = CURRENT_TIMESTAMP,
            revoke_reason = $2
      WHERE id = $1::bigint
        AND revoked_at IS NULL
      RETURNING revoked_at`,
    [sessionId, reason]
  )

  await executor.query(
    `UPDATE refresh_tokens
        SET revoked_at = CURRENT_TIMESTAMP
      WHERE session_id = $1::bigint
        AND revoked_at IS NULL`,
    [sessionId]
  )

  const row = result.rows[0]

  if (!row) {
    return false
  }

  recordPendingRevocation(executor, {
    sessionId,
    reason,
    revokedAt: toIsoString(row.revoked_at)
  })

  return (result.rowCount ?? 0) > 0
}

/** 批量撤销；返回真正从有效变为撤销的 Session ID 列表 */
export async function revokeSessions(
  sessionIds: readonly string[],
  reason: SessionRevokeReason,
  executor: Executor
): Promise<string[]> {
  const revoked: string[] = []

  for (const sessionId of sessionIds) {
    if (await revokeSession(sessionId, reason, executor)) {
      revoked.push(sessionId)
    }
  }

  return revoked
}

/** 撤销某用户全部有效 Session（仅在没有当前 Session 可保留时使用） */
export async function revokeAllUserSessions(
  userId: string,
  reason: SessionRevokeReason,
  executor: Executor
): Promise<string[]> {
  const result = await executor.query<{ id: string }>(
    `SELECT id FROM user_sessions
      WHERE user_id = $1::bigint AND revoked_at IS NULL
      FOR UPDATE`,
    [userId]
  )

  return revokeSessions(
    result.rows.map((row) => String(row.id)),
    reason,
    executor
  )
}

/**
 * 惰性标记过期 Session，并同事务撤销其 Refresh Token。
 * 返回被标记的 Session ID，供调用方在提交后发送撤销通知。
 */
export async function expireStaleSessions(userId: string, executor: Executor): Promise<string[]> {
  const expired = await executor.query<{ id: string }>(
    `SELECT id FROM user_sessions
      WHERE user_id = $1::bigint
        AND revoked_at IS NULL
        AND expires_at <= CURRENT_TIMESTAMP
      FOR UPDATE`,
    [userId]
  )

  const sessionIds = expired.rows.map((row) => String(row.id))

  if (sessionIds.length === 0) {
    return []
  }

  await executor.query(
    `UPDATE refresh_tokens
        SET revoked_at = CURRENT_TIMESTAMP
      WHERE session_id = ANY($1::bigint[])
        AND revoked_at IS NULL`,
    [sessionIds]
  )

  const marked = await executor.query<{ id: string; revoked_at: Date | string }>(
    `UPDATE user_sessions
        SET revoked_at = CURRENT_TIMESTAMP,
            revoke_reason = 'expired'
      WHERE id = ANY($1::bigint[])
        AND revoked_at IS NULL
      RETURNING id, revoked_at`,
    [sessionIds]
  )

  for (const row of marked.rows) {
    recordPendingRevocation(executor, {
      sessionId: String(row.id),
      reason: 'expired',
      revokedAt: toIsoString(row.revoked_at)
    })
  }

  return marked.rows.map((row) => String(row.id))
}

/** 有效 Session 数量：未撤销且未过期 */
export async function countActiveSessions(userId: string, executor: Executor): Promise<number> {
  const result = await executor.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count
       FROM user_sessions
      WHERE user_id = $1::bigint
        AND revoked_at IS NULL
        AND expires_at > CURRENT_TIMESTAMP`,
    [userId]
  )

  return Number(result.rows[0]?.count ?? '0')
}

/**
 * 找出「有效但没有未撤销 Refresh Token」的数据不一致 Session。
 * 这类 Session 无法续期，属于异常数据；登录事务内安全撤销并报告。
 */
export async function findSessionsWithoutActiveToken(
  userId: string,
  executor: Executor
): Promise<string[]> {
  const result = await executor.query<{ id: string }>(
    `SELECT s.id
       FROM user_sessions s
      WHERE s.user_id = $1::bigint
        AND s.revoked_at IS NULL
        AND s.expires_at > CURRENT_TIMESTAMP
        AND NOT EXISTS (
              SELECT 1 FROM refresh_tokens rt
               WHERE rt.session_id = s.id AND rt.revoked_at IS NULL
            )
      FOR UPDATE`,
    [userId]
  )

  return result.rows.map((row) => String(row.id))
}

/**
 * 设备数量达到上限时选择淘汰对象：
 * 当前有效 Refresh Token 的 created_at 最早者（即最久没有成功刷新的 Session）。
 * 与 Session.expires_at 无关，避免 30 天/24 小时策略差异影响判断。
 */
export async function selectEvictionCandidate(
  userId: string,
  executor: Executor
): Promise<string | null> {
  const result = await executor.query<{ id: string }>(
    `SELECT s.id
       FROM user_sessions s
       JOIN refresh_tokens rt
         ON rt.session_id = s.id AND rt.revoked_at IS NULL
      WHERE s.user_id = $1::bigint
        AND s.revoked_at IS NULL
        AND s.expires_at > CURRENT_TIMESTAMP
      ORDER BY rt.created_at ASC, s.id ASC
      LIMIT 1
      FOR UPDATE OF s`,
    [userId]
  )

  const row = result.rows[0]

  return row ? String(row.id) : null
}

/**
 * 淘汰逻辑：先清理数据不一致的 Session，再在达到上限时撤销最久未续期的一个。
 * 返回被撤销的 Session ID（含数据不一致被清理的），调用方在提交后发送通知。
 */
export async function evictSessionIfNeeded(
  userId: string,
  executor: Executor,
  options: { maxSessions?: number } = {}
): Promise<string[]> {
  const maxSessions = options.maxSessions ?? MAX_ACTIVE_SESSIONS
  const revoked: string[] = []

  const inconsistent = await findSessionsWithoutActiveToken(userId, executor)

  if (inconsistent.length > 0) {
    console.error(
      `[session] 检测到 ${inconsistent.length} 个缺少有效 Refresh Token 的 Session，已安全撤销：${inconsistent.join(', ')}`
    )
    revoked.push(...(await revokeSessions(inconsistent, 'expired', executor)))
  }

  const active = await countActiveSessions(userId, executor)

  if (active < maxSessions) {
    return revoked
  }

  const candidate = await selectEvictionCandidate(userId, executor)

  if (!candidate) {
    console.error('[session] 已达到 Session 上限，但找不到可淘汰的 Session')
    return revoked
  }

  if (await revokeSession(candidate, 'limit_exceeded', executor)) {
    revoked.push(candidate)
  }

  return revoked
}

/** 当前账号的有效设备列表；current 标记发起请求的 Session */
export async function listSessions(
  userId: string,
  currentSessionId: string | null,
  executor: Executor = pool
): Promise<SessionListEntry[]> {
  const result = await executor.query<SessionRow>(
    `SELECT id, user_id, device_id, platform, device_name, created_at, expires_at
       FROM user_sessions
      WHERE user_id = $1::bigint
        AND revoked_at IS NULL
        AND expires_at > CURRENT_TIMESTAMP
      ORDER BY created_at ASC, id ASC`,
    [userId]
  )

  return result.rows.map((row) => {
    const sessionId = String(row.id)

    return {
      sessionId,
      deviceId: String(row.device_id),
      platform: row.platform as DevicePlatform,
      deviceName: row.device_name,
      createdAt: toIsoString(row.created_at),
      expiresAt: toIsoString(row.expires_at),
      current: currentSessionId !== null && sessionId === currentSessionId
    }
  })
}

/** 查找同 deviceId 的有效 Session（同设备重新登录时撤销） */
export async function findActiveSessionByDevice(
  userId: string,
  deviceId: string,
  executor: Executor
): Promise<string | null> {
  const result = await executor.query<{ id: string }>(
    `SELECT id FROM user_sessions
      WHERE user_id = $1::bigint
        AND device_id = $2
        AND revoked_at IS NULL
        AND expires_at > CURRENT_TIMESTAMP
      FOR UPDATE`,
    [userId, deviceId]
  )

  const row = result.rows[0]

  return row ? String(row.id) : null
}

/** 按用户与 Session 定位（用于设备注销的越权校验） */
export async function findUserSession(
  userId: string,
  sessionId: string,
  executor: Executor = pool
): Promise<ValidatedSession | null> {
  if (!isValidSessionId(sessionId)) {
    return null
  }

  const result = await executor.query<{ id: string; user_id: string; platform: string }>(
    `SELECT id, user_id, platform FROM user_sessions
      WHERE id = $1::bigint AND user_id = $2::bigint`,
    [sessionId, userId]
  )

  const row = result.rows[0]

  return row
    ? {
        sessionId: String(row.id),
        userId: String(row.user_id),
        platform: String(row.platform) as DevicePlatform
      }
    : null
}
