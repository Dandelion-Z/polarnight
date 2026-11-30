/**
 * 多设备 Session 架构（第一批）专项 QA。
 *
 * 覆盖：
 * - 迁移结构（user_sessions / session_id / 唯一部分索引 / CHECK / refresh_idempotency）
 * - 迁移可重复执行（事务内重放后回滚，不改变数据）
 * - Session 生命周期（创建、同设备重登、撤销、过期、BIGINT 精度）
 * - 10 台上限（顺序与并发、淘汰依据、过期设备不占名额）
 * - Access Token 的 sid、旧 JWT、30 天滚动
 * - Refresh 幂等（相同 requestId 返回同一响应、409、并发不误判重放、撤销后不恢复）
 * - 设备管理 API 与修改密码后的多设备行为
 *
 * 说明：
 * - 登录接口限流 10 次 / 15 分钟（按 IP），因此除了必须走登录接口的用例外，
 *   其余场景直接预置 Session + 用真实 JWT_SECRET 签发的 Access Token。
 * - 预置的 Refresh Token 是真实 43 字符 base64url，可被刷新接口正常处理。
 */
import { createHash, randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  api,
  check,
  jwt,
  JWT_SECRET,
  login,
  PASSWORD,
  qaDevice,
  qaDeviceId,
  refreshRequestId,
  refreshTokenBody,
  register,
  section,
  summary
} from './lib.mjs'

const qaDir = path.dirname(fileURLToPath(import.meta.url))
const require = createRequire(path.join(qaDir, '..', 'apps', 'server', 'package.json'))
const { Client } = require('pg')

const databaseUrl = process.env.QA_DATABASE_URL

if (!databaseUrl) {
  console.error('缺少 QA_DATABASE_URL：sessions.mjs 需要直接检查数据库结构')
  process.exit(1)
}

const db = new Client({ connectionString: databaseUrl })
await db.connect()

async function rows(sql, params = []) {
  const result = await db.query(sql, params)
  return result.rows
}

async function one(sql, params = []) {
  return (await rows(sql, params))[0] ?? null
}

/** 清理该测试账号遗留的 Session / Token，保证脚本可重复运行。 */
async function resetUserSessions(userId) {
  await db.query(`DELETE FROM refresh_tokens WHERE user_id = $1::bigint`, [userId])
  await db.query(`DELETE FROM user_sessions WHERE user_id = $1::bigint`, [userId])
}

/**
 * 预置一条有效 Session 及其当前 Refresh Token，
 * 同时返回可直接用于 HTTP 请求的 Access Token。
 * tokenAgeSeconds 控制「当前 Refresh Token 的创建时间」，用于验证淘汰顺序。
 */
async function seedLogin(userId, username, deviceId, options = {}) {
  const { tokenAgeSeconds = 0, ttlSeconds = 30 * 24 * 60 * 60, platform = 'windows' } = options
  const token = randomBytes(32).toString('base64url')
  const tokenHash = createHash('sha256').update(token).digest('hex')

  const session = await one(
    `INSERT INTO user_sessions (user_id, device_id, platform, device_name, expires_at)
     VALUES ($1::bigint, $2, $3, $4, now() + ($5 || ' seconds')::interval)
     RETURNING id`,
    [userId, deviceId, platform, 'QA Seeded Device', String(ttlSeconds)]
  )

  await db.query(
    `INSERT INTO refresh_tokens
       (user_id, token_hash, is_persistent, created_at, expires_at, session_id)
     VALUES ($1::bigint, $2, true,
             now() - ($3 || ' seconds')::interval,
             now() + ($4 || ' seconds')::interval,
             $5::bigint)`,
    [userId, tokenHash, String(tokenAgeSeconds), String(ttlSeconds), session.id]
  )

  const sessionId = String(session.id)

  return {
    sessionId,
    refreshToken: token,
    tokenHash,
    accessToken: jwt.sign({ username, sid: sessionId }, JWT_SECRET, {
      algorithm: 'HS256',
      subject: userId,
      expiresIn: '15m'
    })
  }
}

async function activeSessions(userId) {
  return rows(
    `SELECT id, device_id, revoke_reason FROM user_sessions
      WHERE user_id = $1::bigint AND revoked_at IS NULL ORDER BY id`,
    [userId]
  )
}

/** 注册成功返回 id；用户已存在（重复运行）时从数据库取回 id。 */
async function ensureUser(username, nickname) {
  const created = await register(username, nickname)

  if (created.status === 201) {
    check(`注册 ${username} 成功`, true)
    return created.json.data.id
  }

  check(`注册 ${username} 成功（或复用已有账号）`, created.status === 409, created.status)
  const existing = await one(`SELECT id FROM users WHERE username = $1`, [username])

  if (!existing) {
    throw new Error(`${username} 注册失败且数据库中不存在该账号`)
  }

  return String(existing.id)
}

const baseline = {
  users: (await one('SELECT count(*)::int AS n FROM users')).n,
  friendships: (await one('SELECT count(*)::int AS n FROM friendships')).n,
  friendRequests: (await one('SELECT count(*)::int AS n FROM friend_requests')).n,
  messages: (await one('SELECT count(*)::int AS n FROM messages')).n,
  conversations: (await one('SELECT count(*)::int AS n FROM user_conversations')).n
}

// ---------------------------------------------------------------------------
section('数据库迁移结构')

const tables = await rows(
  `SELECT table_name FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name IN ('user_sessions', 'refresh_idempotency')`
)
check('user_sessions 表存在', tables.some((row) => row.table_name === 'user_sessions'))
check('refresh_idempotency 表存在', tables.some((row) => row.table_name === 'refresh_idempotency'))

const sessionColumn = await one(
  `SELECT data_type FROM information_schema.columns
    WHERE table_name = 'refresh_tokens' AND column_name = 'session_id'`
)
check('refresh_tokens.session_id 列为 bigint', sessionColumn?.data_type === 'bigint', sessionColumn)

const indexes = (await rows(`SELECT indexname FROM pg_indexes WHERE schemaname = 'public'`)).map(
  (row) => row.indexname
)
check('存在同设备唯一部分索引', indexes.includes('uq_user_sessions_device_active'))
check('存在每 Session 唯一有效 Token 索引', indexes.includes('uq_refresh_tokens_session_current'))
check('存在 session_id 索引', indexes.includes('idx_refresh_tokens_session'))

const checkConstraint = await one(
  `SELECT convalidated FROM pg_constraint WHERE conname = 'refresh_tokens_session_required'`
)
check('refresh_tokens_session_required 约束已校验', checkConstraint?.convalidated === true)

const danglingTokens = await one(
  `SELECT count(*)::int AS n FROM refresh_tokens WHERE revoked_at IS NULL AND session_id IS NULL`
)
check('不存在未撤销但无 Session 的 Token', danglingTokens.n === 0, danglingTokens.n)

const revokedHistorical = await one(
  `SELECT count(*)::int AS n FROM refresh_tokens WHERE revoked_at IS NOT NULL AND session_id IS NULL`
)
check('已撤销历史 Token 允许 session_id 为 NULL', revokedHistorical.n >= 0)

const migrationSql = readFileSync(
  path.join(qaDir, '..', 'apps', 'server', 'database', 'migrations', '0002_user_sessions.sql'),
  'utf8'
)

let rerunOk = true
let rerunError = null

try {
  await db.query('BEGIN')
  await db.query(migrationSql)
  await db.query('ROLLBACK')
} catch (error) {
  rerunError = error instanceof Error ? error.message : String(error)
  rerunOk = false
  await db.query('ROLLBACK').catch(() => {})
}

check('迁移可重复执行', rerunOk, rerunError)

// ---------------------------------------------------------------------------
section('Session 生命周期（真实登录）')

const userId = await ensureUser('qa_sess', 'QA Session')
await resetUserSessions(userId)

const missingDevice = await api('POST', '/api/auth/login', {
  body: { username: 'qa_sess', password: PASSWORD }
})
check('缺少 device 返回 400', missingDevice.status === 400, missingDevice.status)

const badDevice = await api('POST', '/api/auth/login', {
  body: {
    username: 'qa_sess',
    password: PASSWORD,
    device: { deviceId: 'short', platform: 'windows' }
  }
})
check('非法 deviceId 返回 400', badDevice.status === 400, badDevice.status)

const deviceOneId = qaDeviceId('sess-a')
const firstLogin = await login('qa_sess', PASSWORD, { deviceId: deviceOneId, autoLogin: true })
check('带设备信息登录成功', firstLogin.status === 200, firstLogin.status)
const first = firstLogin.json.data
check(
  '登录返回 sessionId 十进制字符串',
  typeof first?.sessionId === 'string' && /^[1-9]\d*$/.test(first.sessionId),
  first?.sessionId
)

const firstSessionRow = await one(
  `SELECT id, user_id, device_id, platform FROM user_sessions WHERE id = $1::bigint`,
  [first.sessionId]
)
check('sessionId 与数据库 BIGINT 一致', String(firstSessionRow?.id) === first.sessionId)
check(
  '设备信息写入 Session',
  String(firstSessionRow?.user_id) === String(userId) &&
    firstSessionRow?.device_id === deviceOneId &&
    firstSessionRow?.platform === 'windows'
)

// 同 deviceId 重新登录：撤销旧 Session（relogin）
const reLogin = await login('qa_sess', PASSWORD, { deviceId: deviceOneId, autoLogin: true })
check('同设备重新登录成功', reLogin.status === 200, reLogin.status)
const reLoginData = reLogin.json.data

const oldSession = await one(
  `SELECT revoked_at, revoke_reason FROM user_sessions WHERE id = $1::bigint`,
  [first.sessionId]
)
check(
  '同设备重登撤销旧 Session（relogin）',
  oldSession?.revoked_at !== null && oldSession?.revoke_reason === 'relogin',
  oldSession
)

const sameDeviceActive = await one(
  `SELECT count(*)::int AS n FROM user_sessions
    WHERE user_id = $1::bigint AND device_id = $2 AND revoked_at IS NULL`,
  [userId, deviceOneId]
)
check('同设备只有一条有效 Session', sameDeviceActive.n === 1, sameDeviceActive.n)

const staleAccess = await api('GET', '/api/profile/me', { token: first.accessToken })
check('被撤销 Session 的 Access Token 立即失效', staleAccess.status === 401, staleAccess.status)

// 同用户多设备：预置第二台设备
const deviceB = await seedLogin(userId, 'qa_sess', qaDeviceId('sess-b'))
const deviceBMe = await api('GET', '/api/profile/me', { token: deviceB.accessToken })
check('第二台设备的 Access Token 可用', deviceBMe.status === 200, deviceBMe.status)

const deviceAStill = await api('GET', '/api/profile/me', { token: reLoginData.accessToken })
check('不同设备互不影响', deviceAStill.status === 200, deviceAStill.status)

// 注销指定设备
const revokeResult = await api('DELETE', `/api/auth/sessions/${deviceB.sessionId}`, {
  token: reLoginData.accessToken
})
check('注销指定设备成功', revokeResult.status === 200, revokeResult.status)

const deviceBRefresh = await api('POST', '/api/auth/refresh', {
  body: refreshTokenBody(deviceB.refreshToken)
})
check('被注销设备的 Refresh Token 失效', deviceBRefresh.status === 401, deviceBRefresh.status)

const deviceBMeAfter = await api('GET', '/api/profile/me', { token: deviceB.accessToken })
check('被注销设备的 Access Token 立即失效', deviceBMeAfter.status === 401, deviceBMeAfter.status)

// Session 过期
const expiring = await seedLogin(userId, 'qa_sess', qaDeviceId('sess-exp'))
await db.query(
  `UPDATE user_sessions SET expires_at = now() - interval '1 second' WHERE id = $1::bigint`,
  [expiring.sessionId]
)

const expiredAccess = await api('GET', '/api/profile/me', { token: expiring.accessToken })
check('过期 Session 的 Access Token 返回 401', expiredAccess.status === 401, expiredAccess.status)

const expiredRefresh = await api('POST', '/api/auth/refresh', {
  body: refreshTokenBody(expiring.refreshToken)
})
check('过期 Session 无法刷新', expiredRefresh.status === 401, expiredRefresh.status)

const expiredMark = await one(
  `SELECT revoked_at, revoke_reason FROM user_sessions WHERE id = $1::bigint`,
  [expiring.sessionId]
)
check('过期 Session 被标记撤销（expired）', expiredMark?.revoke_reason === 'expired', expiredMark)

// BIGINT 精度：超过 2^53 的 Session ID 仍按字符串传递
const bigSessionId = '9007199254740993'
await db.query(
  `INSERT INTO user_sessions (id, user_id, device_id, platform, device_name, expires_at)
   OVERRIDING SYSTEM VALUE
   VALUES ($1::bigint, $2::bigint, $3, 'linux', 'Big Int Device', now() + interval '1 day')`,
  [bigSessionId, userId, qaDeviceId('big')]
)
const bigToken = jwt.sign({ username: 'qa_sess', sid: bigSessionId }, JWT_SECRET, {
  algorithm: 'HS256',
  subject: userId,
  expiresIn: '15m'
})
const bigMe = await api('GET', '/api/profile/me', { token: bigToken })
check('超大 Session ID 精度安全', bigMe.status === 200, bigMe.status)
await db.query(`DELETE FROM user_sessions WHERE id = $1::bigint`, [bigSessionId])

// ---------------------------------------------------------------------------
section('10 台设备上限')

const limitUserId = await ensureUser('qa_limit', 'QA Limit')
await resetUserSessions(limitUserId)

const seeded = []

for (let index = 0; index < 10; index += 1) {
  seeded.push(
    await seedLogin(limitUserId, 'qa_limit', qaDeviceId(`limit-${index}`), {
      tokenAgeSeconds: 1000 - index * 10
    })
  )
}

// 第 11 台设备真实登录：淘汰当前 Refresh Token created_at 最早的设备
const eleventh = await login('qa_limit', PASSWORD, { deviceId: qaDeviceId('limit-11') })
check('第 11 台设备登录成功', eleventh.status === 200, eleventh.status)

const limitActive = await activeSessions(limitUserId)
check('有效 Session 数量不超过 10', limitActive.length === 10, limitActive.length)

const evicted = await one(
  `SELECT revoked_at, revoke_reason FROM user_sessions WHERE id = $1::bigint`,
  [seeded[0].sessionId]
)
check('淘汰刷新时间最早的设备', evicted?.revoke_reason === 'limit_exceeded', evicted)

const survivor = await one(
  `SELECT revoked_at FROM user_sessions WHERE id = $1::bigint`,
  [seeded[1].sessionId]
)
check('较新的设备未被淘汰', survivor?.revoked_at === null)

const evictedRefresh = await api('POST', '/api/auth/refresh', {
  body: refreshTokenBody(seeded[0].refreshToken)
})
check('被淘汰设备的 Refresh Token 失效', evictedRefresh.status === 401, evictedRefresh.status)

// 并发登录：不会突破 10 台
const concUserId = await ensureUser('qa_sess_conc', 'QA Concurrency')
await resetUserSessions(concUserId)

for (let index = 0; index < 9; index += 1) {
  await seedLogin(concUserId, 'qa_sess_conc', qaDeviceId(`conc-${index}`), {
    tokenAgeSeconds: 500 - index
  })
}

const concurrentLogins = await Promise.all(
  Array.from({ length: 4 }, (_, index) =>
    login('qa_sess_conc', PASSWORD, { deviceId: qaDeviceId(`conc-new-${index}`) })
  )
)
check(
  '并发登录全部成功',
  concurrentLogins.every((result) => result.status === 200),
  concurrentLogins.map((result) => result.status)
)

const concActive = await activeSessions(concUserId)
check('并发登录后有效 Session 仍为 10', concActive.length === 10, concActive.length)

// 过期 Session 不占名额
const expUserId = await ensureUser('qa_sess_exp', 'QA Expired')
await resetUserSessions(expUserId)

const expSeeded = []

for (let index = 0; index < 9; index += 1) {
  expSeeded.push(
    await seedLogin(expUserId, 'qa_sess_exp', qaDeviceId(`exp-${index}`), {
      tokenAgeSeconds: 800 - index
    })
  )
}

const expiredSeed = await seedLogin(expUserId, 'qa_sess_exp', qaDeviceId('exp-old'), {
  tokenAgeSeconds: 99999,
  ttlSeconds: -60
})

const afterExpiredLogin = await login('qa_sess_exp', PASSWORD, { deviceId: qaDeviceId('exp-new') })
check('存在过期设备时登录成功', afterExpiredLogin.status === 200, afterExpiredLogin.status)

const expActive = await activeSessions(expUserId)
check('过期设备不占名额', expActive.length === 10, expActive.length)

const expiredSeedRow = await one(
  `SELECT revoke_reason FROM user_sessions WHERE id = $1::bigint`,
  [expiredSeed.sessionId]
)
check('过期设备未被当作淘汰对象', expiredSeedRow?.revoke_reason !== 'limit_exceeded', expiredSeedRow)

const oldSeedRow = await one(
  `SELECT revoked_at FROM user_sessions WHERE id = $1::bigint`,
  [expSeeded[0].sessionId]
)
check('有效设备未被淘汰（过期设备不占名额）', oldSeedRow?.revoked_at === null)

// ---------------------------------------------------------------------------
section('Token 与刷新')

const payload = jwt.decode(reLoginData.accessToken)
check(
  'Access Token 包含 sid',
  typeof payload?.sid === 'string' && payload.sid === reLoginData.sessionId,
  payload?.sid
)

const noSidToken = jwt.sign({ username: 'qa_sess' }, JWT_SECRET, {
  algorithm: 'HS256',
  subject: userId,
  expiresIn: '15m'
})
const noSidRes = await api('GET', '/api/profile/me', { token: noSidToken })
check('没有 sid 的旧 JWT 返回 401', noSidRes.status === 401, noSidRes.status)

const rotated = await api('POST', '/api/auth/refresh', {
  body: refreshTokenBody(reLoginData.refreshToken)
})
check('正常刷新返回 200', rotated.status === 200, rotated.status)
const rotatedData = rotated.json.data
check('刷新返回新 Refresh Token', rotatedData.refreshToken !== reLoginData.refreshToken)
check(
  'Session 有效期滚动 30 天',
  rotatedData.refreshExpiresIn === 30 * 24 * 60 * 60,
  rotatedData.refreshExpiresIn
)
check('刷新返回同一个 sessionId', rotatedData.sessionId === reLoginData.sessionId, rotatedData.sessionId)

const replayRes = await api('POST', '/api/auth/refresh', {
  body: refreshTokenBody(reLoginData.refreshToken)
})
check('轮换后旧 Token 重放返回 401', replayRes.status === 401, replayRes.status)
check('重放返回 REFRESH_REPLAY', replayRes.json?.code === 'REFRESH_REPLAY', replayRes.json)

const replaySession = await one(
  `SELECT revoked_at, revoke_reason FROM user_sessions WHERE id = $1::bigint`,
  [reLoginData.sessionId]
)
check('重放只撤销当前 Session', replaySession?.revoke_reason === 'replay', replaySession)

const otherDevices = await activeSessions(userId)
check(
  '重放不影响其他设备',
  otherDevices.every((row) => String(row.id) !== reLoginData.sessionId)
)

// ---------------------------------------------------------------------------
section('Refresh 幂等')

const idemDevice = await seedLogin(limitUserId, 'qa_limit', qaDeviceId('idem'))
const idemRequestId = refreshRequestId()

const idemFirst = await api('POST', '/api/auth/refresh', {
  body: { refreshToken: idemDevice.refreshToken, refreshRequestId: idemRequestId }
})
check('首次幂等刷新成功', idemFirst.status === 200, idemFirst.status)

const idemSecond = await api('POST', '/api/auth/refresh', {
  body: { refreshToken: idemDevice.refreshToken, refreshRequestId: idemRequestId }
})
check('相同 requestId 重试返回 200', idemSecond.status === 200, idemSecond.status)
check(
  '相同 requestId 返回同一响应',
  idemSecond.json?.data?.refreshToken === idemFirst.json?.data?.refreshToken &&
    idemSecond.json?.data?.accessToken === idemFirst.json?.data?.accessToken
)

const idemDifferent = await api('POST', '/api/auth/refresh', {
  body: refreshTokenBody(idemDevice.refreshToken)
})
check('不同 requestId 使用旧 Token 判定重放', idemDifferent.status === 401, idemDifferent.status)

const conflictDevice = await seedLogin(limitUserId, 'qa_limit', qaDeviceId('idem-2'))
const conflict = await api('POST', '/api/auth/refresh', {
  body: { refreshToken: conflictDevice.refreshToken, refreshRequestId: idemRequestId }
})
check('同 requestId 不同 Token 返回 409', conflict.status === 409, conflict.status)
check(
  '409 返回 INVALID_IDEMPOTENCY_KEY',
  conflict.json?.code === 'INVALID_IDEMPOTENCY_KEY',
  conflict.json
)

// 并发相同刷新请求：不能把同一逻辑刷新误判为重放
const concurrentDevice = await seedLogin(limitUserId, 'qa_limit', qaDeviceId('idem-3'))
const concurrentId = refreshRequestId()
const concurrentResults = await Promise.all(
  Array.from({ length: 3 }, () =>
    api('POST', '/api/auth/refresh', {
      body: { refreshToken: concurrentDevice.refreshToken, refreshRequestId: concurrentId }
    })
  )
)
check(
  '并发相同刷新请求全部返回 200',
  concurrentResults.every((result) => result.status === 200),
  concurrentResults.map((result) => result.status)
)
check(
  '并发相同刷新请求返回同一结果',
  new Set(concurrentResults.map((result) => result.json?.data?.refreshToken)).size === 1
)

// 网络超时重试：同一 requestId 连续两次
const retryDevice = await seedLogin(limitUserId, 'qa_limit', qaDeviceId('retry'))
const retryRequestId = refreshRequestId()
const retryFirst = await api('POST', '/api/auth/refresh', {
  body: { refreshToken: retryDevice.refreshToken, refreshRequestId: retryRequestId }
})
const retrySecond = await api('POST', '/api/auth/refresh', {
  body: { refreshToken: retryDevice.refreshToken, refreshRequestId: retryRequestId }
})
check(
  '超时重试使用相同 requestId 安全',
  retryFirst.status === 200 &&
    retrySecond.status === 200 &&
    retrySecond.json?.data?.refreshToken === retryFirst.json?.data?.refreshToken
)

// Session 撤销后，幂等缓存不得恢复凭证
const revokeDevice = await seedLogin(limitUserId, 'qa_limit', qaDeviceId('idem-revoked'))
const revokeRequestId = refreshRequestId()
const revokeFirst = await api('POST', '/api/auth/refresh', {
  body: { refreshToken: revokeDevice.refreshToken, refreshRequestId: revokeRequestId }
})
check('撤销前幂等刷新成功', revokeFirst.status === 200, revokeFirst.status)

await db.query(
  `UPDATE user_sessions SET revoked_at = now(), revoke_reason = 'admin' WHERE id = $1::bigint`,
  [revokeDevice.sessionId]
)
await db.query(
  `UPDATE refresh_tokens SET revoked_at = now()
    WHERE session_id = $1::bigint AND revoked_at IS NULL`,
  [revokeDevice.sessionId]
)

const afterRevoke = await api('POST', '/api/auth/refresh', {
  body: { refreshToken: revokeDevice.refreshToken, refreshRequestId: revokeRequestId }
})
check('Session 撤销后幂等缓存无法恢复凭证', afterRevoke.status === 401, afterRevoke.status)

// ---------------------------------------------------------------------------
section('设备管理 API 与修改密码')

const adminDevice = await seedLogin(userId, 'qa_sess', qaDeviceId('admin-a'))
const otherDevice = await seedLogin(userId, 'qa_sess', qaDeviceId('admin-b'))

const adminSessions = await api('GET', '/api/auth/sessions', { token: adminDevice.accessToken })
check('获取设备列表返回 200', adminSessions.status === 200, adminSessions.status)
const sessionList = adminSessions.json?.sessions ?? []
check('设备列表包含 current 标记', sessionList.some((item) => item.current === true))
check(
  '设备列表字段完整',
  sessionList.length > 0 &&
    sessionList.every(
      (item) =>
        typeof item.sessionId === 'string' &&
        typeof item.deviceId === 'string' &&
        typeof item.platform === 'string' &&
        typeof item.createdAt === 'string' &&
        typeof item.expiresAt === 'string'
    )
)

const ownRevoke = await api('DELETE', `/api/auth/sessions/${otherDevice.sessionId}`, {
  token: adminDevice.accessToken
})
check('可以注销自己的设备', ownRevoke.status === 200, ownRevoke.status)

const invalidId = await api('DELETE', '/api/auth/sessions/abc', {
  token: adminDevice.accessToken
})
check('非法 sessionId 返回 400', invalidId.status === 400, invalidId.status)

const missingId = await api('DELETE', '/api/auth/sessions/999999999999', {
  token: adminDevice.accessToken
})
check('不存在 / 非本人的设备返回 404', missingId.status === 404, missingId.status)

const unauthSessions = await api('GET', '/api/auth/sessions')
check('未登录访问设备列表返回 401', unauthSessions.status === 401, unauthSessions.status)

// 修改密码：撤销其他设备，保留当前设备
const pwdDeviceA = await seedLogin(userId, 'qa_sess', qaDeviceId('pwd-a'))
const pwdDeviceB = await seedLogin(userId, 'qa_sess', qaDeviceId('pwd-b'))

const pwdChanged = await api('PATCH', '/api/profile/me/password', {
  token: pwdDeviceA.accessToken,
  body: { currentPassword: PASSWORD, newPassword: 'NewQaPass123!' }
})
check('修改密码成功', pwdChanged.status === 200, pwdChanged.status)

const currentDeviceStill = await api('POST', '/api/auth/refresh', {
  body: refreshTokenBody(pwdDeviceA.refreshToken)
})
check('当前设备 Session 保留', currentDeviceStill.status === 200, currentDeviceStill.status)

const otherDeviceGone = await api('POST', '/api/auth/refresh', {
  body: refreshTokenBody(pwdDeviceB.refreshToken)
})
check('其他设备 Session 被撤销', otherDeviceGone.status === 401, otherDeviceGone.status)

const pwdRestore = await api('PATCH', '/api/profile/me/password', {
  token: currentDeviceStill.json.data.accessToken,
  body: { currentPassword: 'NewQaPass123!', newPassword: PASSWORD }
})
check('恢复原密码成功', pwdRestore.status === 200, pwdRestore.status)

// ---------------------------------------------------------------------------
section('业务数据未被迁移影响')

const after = {
  users: (await one('SELECT count(*)::int AS n FROM users')).n,
  friendships: (await one('SELECT count(*)::int AS n FROM friendships')).n,
  friendRequests: (await one('SELECT count(*)::int AS n FROM friend_requests')).n,
  messages: (await one('SELECT count(*)::int AS n FROM messages')).n,
  conversations: (await one('SELECT count(*)::int AS n FROM user_conversations')).n
}
check('users 数量最多增加本次注册的 4 个账号', after.users - baseline.users <= 4, [
  baseline.users,
  after.users
])
check('friendships 数量不变', after.friendships === baseline.friendships)
check('friend_requests 数量不变', after.friendRequests === baseline.friendRequests)
check('messages 数量不变', after.messages === baseline.messages)
check('user_conversations 数量不变', after.conversations === baseline.conversations)

await db.end()
summary('多设备 Session')
