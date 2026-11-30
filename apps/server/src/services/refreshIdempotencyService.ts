import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import type { LoginResult } from '@polarnight/shared-types'
import { pool } from '../database/pool'

/**
 * Refresh Token 幂等机制。
 *
 * 一次逻辑刷新 = 一个 refreshRequestId。服务端把刷新结果（含新凭证）
 * 用 AES-256-GCM 加密后短期保存 5 分钟；同一 requestId 的重试直接返回同一份结果，
 * 避免「服务端已轮换、客户端超时重试」被误判为重放攻击。
 *
 * 密钥必须独立于 JWT_SECRET，由 REFRESH_IDEMPOTENCY_KEY 提供（32 字节）。
 * 缺失或格式不合法时服务端启动失败，不静默降级。
 */

const IDEMPOTENCY_TTL_SECONDS = 5 * 60
const KEY_BYTES = 32
const IV_BYTES = 12
const HEX_KEY_PATTERN = /^[0-9a-fA-F]{64}$/
const BASE64_KEY_PATTERN = /^[A-Za-z0-9+/_-]{43,44}={0,2}$/

export class RefreshIdempotencyConfigError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'RefreshIdempotencyConfigError'
  }
}

type Executor = Pick<typeof pool, 'query'>

export type IdempotencyRecord = {
  requestId: string
  sessionId: string
  tokenHash: string
  ciphertext: Buffer
  iv: Buffer
  authTag: Buffer
}

export function getRefreshIdempotencyKey(): Buffer {
  const raw = process.env.REFRESH_IDEMPOTENCY_KEY?.trim()

  if (!raw) {
    throw new RefreshIdempotencyConfigError(
      '未配置 REFRESH_IDEMPOTENCY_KEY：必须设置独立的 32 字节密钥（十六进制 64 位或 base64）'
    )
  }

  let key: Buffer

  if (HEX_KEY_PATTERN.test(raw)) {
    key = Buffer.from(raw, 'hex')
  } else if (BASE64_KEY_PATTERN.test(raw)) {
    key = Buffer.from(raw.replace(/-/g, '+').replace(/_/g, '/'), 'base64')
  } else {
    throw new RefreshIdempotencyConfigError(
      'REFRESH_IDEMPOTENCY_KEY 格式非法：必须是 64 位十六进制或 base64 编码的 32 字节密钥'
    )
  }

  if (key.length !== KEY_BYTES) {
    throw new RefreshIdempotencyConfigError(
      `REFRESH_IDEMPOTENCY_KEY 长度不正确：解码后必须为 ${KEY_BYTES} 字节`
    )
  }

  return key
}

/**
 * 启动时调用：密钥缺失 / 非法直接抛错，让服务端无法启动。
 * 只输出配置问题说明，绝不打印密钥内容。
 */
export function assertRefreshIdempotencyKey(): void {
  getRefreshIdempotencyKey()
}

function buildAad(requestId: string, sessionId: string, tokenHash: string): Buffer {
  return Buffer.from(`${requestId}|${sessionId}|${tokenHash}`, 'utf8')
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex')
}

export type EncryptedPayload = {
  ciphertext: Buffer
  iv: Buffer
  authTag: Buffer
}

/** 加密刷新响应；AAD 把密文绑定到 requestId + sessionId + 旧 Token 哈希 */
export function encryptRefreshResult(
  result: LoginResult,
  identity: { requestId: string; sessionId: string; tokenHash: string }
): EncryptedPayload {
  const key = getRefreshIdempotencyKey()
  const iv = randomBytes(IV_BYTES)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  cipher.setAAD(buildAad(identity.requestId, identity.sessionId, identity.tokenHash))

  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(result), 'utf8'), cipher.final()])

  return { ciphertext, iv, authTag: cipher.getAuthTag() }
}

/** 解密缓存结果；密文被篡改或身份不匹配时抛错（调用方按未命中处理） */
export function decryptRefreshResult(record: IdempotencyRecord): LoginResult {
  const key = getRefreshIdempotencyKey()
  const decipher = createDecipheriv('aes-256-gcm', key, record.iv)
  decipher.setAAD(buildAad(record.requestId, record.sessionId, record.tokenHash))
  decipher.setAuthTag(record.authTag)

  const plaintext = Buffer.concat([decipher.update(record.ciphertext), decipher.final()])

  return JSON.parse(plaintext.toString('utf8')) as LoginResult
}

/** 读取幂等记录；过期记录视为不存在 */
export async function findIdempotencyRecord(
  requestId: string,
  executor: Executor = pool
): Promise<IdempotencyRecord | null> {
  const result = await executor.query<{
    request_id: string
    session_id: string
    token_hash: string
    response_ciphertext: Buffer
    response_iv: Buffer
    response_auth_tag: Buffer
  }>(
    `SELECT request_id, session_id, token_hash, response_ciphertext, response_iv, response_auth_tag
       FROM refresh_idempotency
      WHERE request_id = $1::uuid
        AND expires_at > CURRENT_TIMESTAMP`,
    [requestId]
  )

  const row = result.rows[0]

  if (!row) {
    return null
  }

  return {
    requestId: String(row.request_id),
    sessionId: String(row.session_id),
    tokenHash: String(row.token_hash),
    ciphertext: row.response_ciphertext,
    iv: row.response_iv,
    authTag: row.response_auth_tag
  }
}

/** 写入幂等记录（必须在轮换事务内调用，确保与轮换同时提交） */
export async function saveIdempotencyRecord(
  executor: Executor,
  input: {
    requestId: string
    sessionId: string
    tokenHash: string
    payload: EncryptedPayload
  }
): Promise<void> {
  await executor.query(
    `INSERT INTO refresh_idempotency (
        request_id, session_id, token_hash,
        response_ciphertext, response_iv, response_auth_tag, expires_at
     ) VALUES (
        $1::uuid, $2::bigint, $3, $4, $5, $6,
        CURRENT_TIMESTAMP + make_interval(secs => $7)
     )`,
    [
      input.requestId,
      input.sessionId,
      input.tokenHash,
      input.payload.ciphertext,
      input.payload.iv,
      input.payload.authTag,
      IDEMPOTENCY_TTL_SECONDS
    ]
  )
}

/** 惰性清理过期记录，避免额外定时任务 */
export async function pruneExpiredIdempotencyRecords(executor: Executor): Promise<void> {
  await executor.query(`DELETE FROM refresh_idempotency WHERE expires_at <= CURRENT_TIMESTAMP`)
}

export { IDEMPOTENCY_TTL_SECONDS }
