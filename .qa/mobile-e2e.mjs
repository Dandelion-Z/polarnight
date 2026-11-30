/**
 * 移动端核心功能「真实服务端」联调脚本（第四阶段第七批）。
 *
 * 目的：用 packages/api-client + socket.io-client 走真实的本地服务端与隔离测试库，
 * 验证移动端依赖的 HTTP / Socket.IO 契约（单元测试用的都是 mock，不能替代本脚本）。
 *
 * 安全边界：
 * - 只允许库名严格等于 mychatapp_qa 的隔离库；连接串不回显；
 * - 只启动/停止本进程拉起的服务端子进程；
 * - 只清理本脚本创建的 qm_* 测试账号及其级联数据。
 */
import { execFileSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const qaDir = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(qaDir, '..')
const serverDir = path.join(root, 'apps', 'server')
const require = createRequire(path.join(serverDir, 'package.json'))
const { Client } = require('pg')
const sharp = require('sharp')
const { io } = require(path.join(root, 'node_modules', 'socket.io-client'))
const apiClientModule = await import(
  pathToFileURL(path.join(root, 'packages', 'api-client', 'dist', 'esm', 'index.js')).href
)
const { createApiClient, ApiError } = apiClientModule

const QA_DB_NAME = 'mychatapp_qa'
const PORT = Number(process.env.QA_PORT ?? 3020)
const BASE = `http://127.0.0.1:${PORT}`
const AVATAR_DIR = path.join(qaDir, 'avatars-e2e')
const RUN = Math.random().toString(36).slice(2, 8)
const USER_A = `qm_a_${RUN}`
const USER_B = `qm_b_${RUN}`
const PASSWORD = 'QaPassw0rd!2026'
const USER_PREFIX = 'qm_'

let passed = 0
let failed = 0
const failures = []
let currentSection = '(init)'

function section(name) {
  currentSection = name
  console.log(`\n== ${name} ==`)
}

function check(label, ok, detail) {
  if (ok) {
    passed += 1
    console.log(`  ✓ ${label}`)
    return true
  }
  failed += 1
  failures.push(`[${currentSection}] ${label}`)
  console.error(`  ✗ ${label}${detail === undefined ? '' : ` → ${JSON.stringify(detail)}`}`)
  return false
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function maskUrl(value) {
  return value.replace(/:\/\/([^:]+):([^@]+)@/, '://$1:***@')
}

function fail(message) {
  console.error(`\n[mobile-e2e] 失败：${message}`)
  process.exit(1)
}

function readServerEnv() {
  const envFile = path.join(serverDir, '.env')
  if (!existsSync(envFile)) {
    fail('未找到 apps/server/.env，无法派生隔离测试环境')
  }
  const text = readFileSync(envFile, 'utf8')
  const get = (key) => {
    const matched = text.match(new RegExp(`^${key}=(.*)$`, 'm'))
    return matched ? matched[1].trim().replace(/^["']|["']$/g, '') : ''
  }
  const databaseUrl = process.env.QA_DATABASE_URL || get('DATABASE_URL')
  const jwtSecret = process.env.QA_JWT_SECRET || get('JWT_SECRET')
  if (!databaseUrl) fail('缺少 DATABASE_URL / QA_DATABASE_URL')
  if (!jwtSecret) fail('缺少 JWT_SECRET / QA_JWT_SECRET')
  return { databaseUrl, jwtSecret }
}

function deriveQaUrl(databaseUrl) {
  const url = new URL(databaseUrl)
  if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') {
    fail('DATABASE_URL 不是 postgres 连接串')
  }
  url.pathname = `/${QA_DB_NAME}`
  return url.toString()
}

function idempotencyKey(jwtSecret) {
  return createHash('sha256').update(`${jwtSecret}:refresh-idempotency`).digest('hex')
}

async function checkPortFree() {
  await new Promise((resolve, reject) => {
    const server = net.createServer()
    server.once('error', () => reject(new Error(`端口 ${PORT} 已被占用，请先停止占用进程`)))
    server.once('listening', () => server.close(resolve))
    server.listen(PORT, '127.0.0.1')
  })
}

let serverProcess = null
let serverLogs = ''

async function waitForHealth() {
  const deadline = Date.now() + 40_000
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${BASE}/health`)
      if (response.ok) return
    } catch {
      // 服务端还没起来
    }
    await sleep(300)
  }
  throw new Error(`服务端健康检查超时：\n${serverLogs.slice(-2000)}`)
}

async function startServer(qaUrl, jwtSecret) {
  serverProcess = spawn('npx', ['tsx', 'src/index.ts'], {
    cwd: serverDir,
    shell: process.platform === 'win32',
    env: {
      ...process.env,
      DATABASE_URL: qaUrl,
      PORT: String(PORT),
      JWT_SECRET: jwtSecret,
      REFRESH_IDEMPOTENCY_KEY: idempotencyKey(jwtSecret),
      AVATAR_DIR,
      NODE_ENV: 'test'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  })
  const collect = (chunk) => {
    serverLogs += chunk.toString()
  }
  serverProcess.stdout.on('data', collect)
  serverProcess.stderr.on('data', collect)
  await waitForHealth()
}

function stopServer() {
  if (!serverProcess || serverProcess.killed) {
    return
  }
  const pid = serverProcess.pid
  serverProcess = null
  if (process.platform === 'win32' && pid) {
    // npx/tsx 是两层子进程，只杀 shell 会留下监听端口的孤儿进程。
    // 这里必须同步执行，否则随后的 process.exit(0) 会把 taskkill 一起终止。
    try {
      execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' })
    } catch {
      // 进程可能已经退出
    }
    return
  }
  serverProcess.kill('SIGTERM')
}

async function api(method, urlPath, { token, body, headers } = {}) {
  const response = await fetch(`${BASE}${urlPath}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  })
  const text = await response.text()
  return { status: response.status, json: text ? JSON.parse(text) : null, text }
}

function createMemoryStorage(initial = null) {
  let tokens = initial
  return {
    getAccessToken: () => tokens?.accessToken ?? null,
    getRefreshToken: () => tokens?.refreshToken ?? null,
    saveTokens: (next) => {
      tokens = next
    },
    clearTokens: () => {
      tokens = null
    },
    peek: () => tokens
  }
}

function makeClient(storage, extra = {}) {
  return createApiClient({
    baseURL: BASE,
    tokenStorage: storage,
    timeoutMs: 15_000,
    ...extra
  })
}

let nextDeviceSeed = 0
function device(name) {
  nextDeviceSeed += 1
  return {
    deviceId: `qm-${name}-${RUN}-${nextDeviceSeed}`.slice(0, 40),
    platform: 'ios',
    deviceName: `QA ${name}`
  }
}

function connectSocket(token) {
  return new Promise((resolve) => {
    const socket = io(BASE, {
      auth: { token },
      transports: ['websocket'],
      reconnection: false,
      forceNew: true
    })
    const timer = setTimeout(() => resolve({ socket, error: 'timeout' }), 8000)
    socket.once('connect', () => {
      clearTimeout(timer)
      resolve({ socket, error: null })
    })
    socket.once('connect_error', (error) => {
      clearTimeout(timer)
      resolve({ socket, error: error?.message ?? 'connect_error' })
    })
  })
}

function waitEvent(socket, event, timeoutMs = 6000) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      socket.off(event, handler)
      resolve({ ok: false, payload: null })
    }, timeoutMs)
    function handler(payload) {
      clearTimeout(timer)
      socket.off(event, handler)
      resolve({ ok: true, payload })
    }
    socket.on(event, handler)
  })
}

async function reconnectAfterRevoke(token) {
  const { socket, error } = await connectSocket(token)
  socket.close()
  return error
}

// ---------- 主流程 ----------

const { databaseUrl, jwtSecret } = readServerEnv()
const qaUrl = process.env.QA_DATABASE_URL ? databaseUrl : deriveQaUrl(databaseUrl)
if (new URL(qaUrl).pathname !== `/${QA_DB_NAME}`) {
  fail(`拒绝执行：目标库必须是 ${QA_DB_NAME}`)
}

console.log(`[mobile-e2e] 目标库：${maskUrl(qaUrl)}`)
console.log(`[mobile-e2e] 端口：${PORT}`)

await checkPortFree()
await startServer(qaUrl, jwtSecret)

const db = new Client({ connectionString: qaUrl })
await db.connect()

async function cleanupUsers() {
  // messages / user_conversations / friendships / friend_requests 都直接引用 users，
  // 部分外键没有级联删除，必须先清业务数据再删账号。
  const scope = `SELECT id FROM users WHERE username LIKE '${USER_PREFIX}%'`
  await db.query(`DELETE FROM messages WHERE sender_id IN (${scope}) OR receiver_id IN (${scope})`)
  await db.query(
    `DELETE FROM user_conversations WHERE user_id IN (${scope}) OR peer_id IN (${scope})`
  )
  await db.query(`DELETE FROM friendships WHERE user_id IN (${scope}) OR friend_id IN (${scope})`)
  await db.query(
    `DELETE FROM friend_requests WHERE sender_id IN (${scope}) OR receiver_id IN (${scope})`
  )
  await db.query(`DELETE FROM users WHERE username LIKE '${USER_PREFIX}%'`)
}

try {
  await cleanupUsers()

  // ---------- 1. 注册 / 登录 / 恢复 / 刷新 / 登出 ----------
  section('注册与登录（真实 API）')

  const aliceStorage = createMemoryStorage()
  const alice = makeClient(aliceStorage)

  const registered = await alice.auth.register({
    username: USER_A,
    password: PASSWORD,
    nickname: '移动端甲'
  })
  check(
    '注册返回 RegisteredUser（含 id/username/createdAt）',
    Boolean(registered.id && registered.username && registered.createdAt)
  )

  const loginA = await alice.auth.login({
    username: USER_A,
    password: PASSWORD,
    autoLogin: true,
    device: device('a-main')
  })
  const aliceId = loginA.user.id
  check(
    '登录返回 decimal sessionId',
    /^[1-9][0-9]*$/.test(loginA.sessionId ?? ''),
    loginA.sessionId
  )
  check('登录写入内存 Token（含 sessionId）', aliceStorage.peek()?.refreshToken?.length === 43)
  check(
    'refreshExpiresIn 为 30 天（autoLogin）',
    loginA.refreshExpiresIn === 2_592_000,
    loginA.refreshExpiresIn
  )

  const profileA = await alice.profile.getMyProfile()
  check(
    'Access Token 自动注入：GET /api/profile/me 成功',
    profileA.nickname === '移动端甲' && /^[0-9]{5,19}$/.test(profileA.uid ?? ''),
    { nickname: profileA.nickname, uid: profileA.uid }
  )

  // 自动恢复：只有 Refresh Token，没有 Access Token（模拟冷启动后的移动端）
  const restoreStorage = createMemoryStorage({
    accessToken: null,
    expiresAt: null,
    refreshToken: aliceStorage.peek().refreshToken,
    refreshExpiresAt: aliceStorage.peek().refreshExpiresAt,
    autoLogin: true,
    sessionId: loginA.sessionId
  })
  const restored = makeClient(restoreStorage)
  const restoredProfile = await restored.profile.getMyProfile()
  check('冷启动自动刷新后可直接请求受保护接口', restoredProfile.uid === profileA.uid)
  check('刷新后拿到新的 Access Token', Boolean(restoreStorage.peek()?.accessToken))
  check(
    '刷新轮换了 Refresh Token（旧值不可复用）',
    restoreStorage.peek().refreshToken !== aliceStorage.peek().refreshToken
  )

  // ---------- 2. 多设备 Session ----------
  section('多设备 Session 与设备撤销')

  const deviceBStorage = createMemoryStorage()
  const aliceB = makeClient(deviceBStorage)
  const loginB = await aliceB.auth.login({
    username: USER_A,
    password: PASSWORD,
    autoLogin: true,
    device: device('a-second')
  })
  check('第二台设备登录成功且 Session 不同', loginB.sessionId !== loginA.sessionId)

  const sessions = await aliceB.auth.listSessions()
  check('设备列表包含两条有效 Session', sessions.length === 2, sessions.length)
  check('恰好一条标记 current', sessions.filter((item) => item.current).length === 1)

  const socketA = await connectSocket(aliceStorage.peek().accessToken)
  check('设备 A 的 Socket 可连接', socketA.error === null, socketA.error)

  const revokedEvent = waitEvent(socketA.socket, 'session:revoked')
  await aliceB.auth.revokeSession(loginA.sessionId)
  const revokedPayload = await revokedEvent
  check(
    '被撤销设备的 Socket 收到 session:revoked',
    revokedPayload.ok && revokedPayload.payload?.sessionId === loginA.sessionId
  )
  await sleep(200)
  check('被撤销设备的 Socket 已断开', socketA.socket.connected === false)

  let revokedRefreshCode = null
  try {
    await restored.auth.refresh()
  } catch (error) {
    revokedRefreshCode = error instanceof ApiError ? error.code : String(error)
  }
  check(
    '被撤销 Session 的 Refresh 返回 SESSION_REVOKED',
    revokedRefreshCode === 'SESSION_REVOKED',
    revokedRefreshCode
  )

  const reusedError = await reconnectAfterRevoke(aliceStorage.peek().accessToken)
  check('被撤销的 Access Token 无法重连 Socket', reusedError !== null, reusedError)

  // ---------- 3. 个人资料与头像 ----------
  section('个人资料与头像上传')

  const updated = await aliceB.profile.updateMyProfile({
    nickname: '移动端甲改',
    signature: '联调签名'
  })
  check(
    'PATCH /api/profile/me 生效',
    updated.nickname === '移动端甲改' && updated.signature === '联调签名'
  )

  const png = await sharp({
    create: { width: 320, height: 240, channels: 3, background: '#3366ff' }
  })
    .png()
    .toBuffer()

  const form = new FormData()
  form.append('avatar', new Blob([png], { type: 'image/png' }), 'avatar.png')
  const withAvatar = await aliceB.profile.uploadAvatar(form)
  check(
    '头像上传返回 /uploads/avatars/*.webp',
    /^\/uploads\/avatars\/[a-z0-9-]+\.webp$/.test(withAvatar.avatarUrl ?? ''),
    withAvatar.avatarUrl
  )

  const avatarResponse = await fetch(`${BASE}${withAvatar.avatarUrl}`)
  check('头像静态资源可访问（200）', avatarResponse.status === 200, avatarResponse.status)

  const afterDelete = await aliceB.profile.deleteAvatar()
  check('删除头像后 avatarUrl 为 null', afterDelete.avatarUrl === null)

  // ---------- 4. 好友流程 ----------
  section('好友申请与好友关系')

  const bobStorage = createMemoryStorage()
  const bob = makeClient(bobStorage)
  await bob.auth.register({ username: USER_B, password: PASSWORD, nickname: '移动端乙' })
  const loginBob = await bob.auth.login({
    username: USER_B,
    password: PASSWORD,
    autoLogin: true,
    device: device('b-main')
  })
  const bobId = loginBob.user.id

  const sent = await bob.friends.sendRequest(profileA.uid)
  check('按 UID 发送好友申请 201', sent.status === 'pending', sent.status)

  const aliceRequests = await aliceB.friends.listRequests()
  const incoming = aliceRequests.requests.find(
    (item) => item.direction === 'incoming' && item.user.id === bobId
  )
  check(
    '接收方看到 incoming 申请',
    Boolean(incoming),
    aliceRequests.requests.map((item) => item.direction)
  )

  const bobRequests = await bob.friends.listRequests()
  check(
    '申请方看到 outgoing 申请',
    bobRequests.requests.some((item) => item.direction === 'outgoing' && item.user.id === aliceId),
    bobRequests.requests.map((item) => item.direction)
  )

  const accepted = await aliceB.friends.acceptRequest(incoming.id)
  check('同意申请后状态为 accepted', accepted.status === 'accepted')

  const aliceFriends = await aliceB.friends.list()
  check(
    '好友列表包含对方',
    aliceFriends.some((item) => item.id === bobId)
  )

  const starred = await aliceB.friends.setStar(bobId, true)
  check('星标好友生效', starred.isStarred === true)
  await aliceB.friends.setStar(bobId, false)

  const remark = await aliceB.profile.setFriendRemark(bobId, '联调备注')
  check('好友备注写入成功', remark === '联调备注', remark)

  // ---------- 5. Socket 消息与多设备同步 ----------
  section('Socket.IO 消息收发与跨设备同步')

  const bobSocket = await connectSocket(bobStorage.peek().accessToken)
  check('接收方 Socket 连接成功', bobSocket.error === null, bobSocket.error)

  const aliceSecondStorage = createMemoryStorage()
  const aliceC = makeClient(aliceSecondStorage)
  const loginC = await aliceC.auth.login({
    username: USER_A,
    password: PASSWORD,
    autoLogin: true,
    device: device('a-third')
  })
  const aliceSocket = await connectSocket(aliceSecondStorage.peek().accessToken)
  check('设备 C Socket 连接成功', aliceSocket.error === null, aliceSocket.error)

  // 设备 B（profile 阶段登录的第二台设备）也连上，用于验证跨设备同步
  const aliceBSocket = await connectSocket(deviceBStorage.peek().accessToken)
  check('设备 B Socket 连接成功', aliceBSocket.error === null, aliceBSocket.error)

  const messageId = crypto.randomUUID()
  const receivedByC = waitEvent(aliceSocket.socket, 'message:new')
  const receivedByB = waitEvent(aliceBSocket.socket, 'message:new')

  const ack = await new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ ok: false, code: 'TIMEOUT' }), 8000)
    bobSocket.socket.emit(
      'message:send',
      { toUserId: aliceId, messageId, content: '真实联调消息' },
      (payload) => {
        clearTimeout(timer)
        resolve(payload)
      }
    )
  })
  check('message:send ACK 成功', ack?.ok === true, ack)
  const ackMessageId = ack?.ok ? ack.message.id : null

  const cEvent = await receivedByC
  check('接收方设备 C 收到 message:new', cEvent.ok && cEvent.payload?.messageId === messageId)
  const bEvent = await receivedByB
  check(
    '同一账号另一台设备也收到该消息（跨设备同步）',
    bEvent.ok && bEvent.payload?.messageId === messageId
  )

  // 发送方其它设备也收到副本
  const bobOtherStorage = createMemoryStorage()
  const bobOther = makeClient(bobOtherStorage)
  await bobOther.auth.login({
    username: USER_B,
    password: PASSWORD,
    autoLogin: true,
    device: device('b-second')
  })
  const bobSocket2 = await connectSocket(bobOtherStorage.peek().accessToken)
  const senderCopy = waitEvent(bobSocket2.socket, 'message:new')
  await new Promise((resolve) => {
    bobSocket.socket.emit(
      'message:send',
      { toUserId: aliceId, messageId: crypto.randomUUID(), content: '副本测试' },
      () => resolve()
    )
  })
  const senderCopyEvent = await senderCopy
  check('发送方另一台设备收到消息副本', senderCopyEvent.ok)

  // 幂等：同一 messageId 再发一次不重复
  const dedupeAck = await new Promise((resolve) => {
    bobSocket.socket.emit(
      'message:send',
      { toUserId: aliceId, messageId, content: '真实联调消息' },
      (payload) => resolve(payload)
    )
  })
  check(
    '重复 messageId（相同内容）被幂等吸收，返回同一条消息',
    dedupeAck?.ok === true && dedupeAck.message?.messageId === messageId
  )

  // ---------- 6. 会话、未读与已读同步 ----------
  section('会话列表、未读与已读同步')

  const conversations = await aliceC.conversations.list()
  const conversation = conversations.conversations.find((item) => item.peerId === bobId)
  check('会话列表包含与对方会话', Boolean(conversation))
  check('未读数大于 0', (conversation?.unreadCount ?? 0) > 0, conversation?.unreadCount)

  const lastPage = await aliceC.messages.history(bobId, { limit: 1 })
  const newest = lastPage.messages[0]
  check('limit=1 返回最新一条（倒序首页）', newest?.content === '副本测试', newest?.content)

  const readEvent = waitEvent(aliceBSocket.socket, 'conversation:read')
  const readState = await aliceC.conversations.markRead(bobId, newest.id)
  check('标记已读后 unreadCount 归零', readState.unreadCount === 0, readState.unreadCount)
  const readPayload = await readEvent
  check(
    '另一台在线设备收到 conversation:read',
    readPayload.ok && readPayload.payload?.peerId === bobId
  )

  const afterRead = await aliceC.conversations.list()
  check(
    '会话列表未读数同步更新',
    (afterRead.conversations.find((item) => item.peerId === bobId)?.unreadCount ?? -1) === 0
  )

  // ---------- 7. 历史分页 ----------
  section('历史分页')

  for (let index = 0; index < 5; index += 1) {
    await new Promise((resolve) => {
      bobSocket.socket.emit(
        'message:send',
        { toUserId: aliceId, messageId: crypto.randomUUID(), content: `分页消息 ${index + 1}` },
        () => resolve()
      )
    })
  }

  const page1 = await aliceC.messages.history(bobId, { limit: 3 })
  check('首页 3 条且 hasMore=true', page1.messages.length === 3 && page1.hasMore === true, {
    length: page1.messages.length,
    hasMore: page1.hasMore
  })
  check('首页带 nextCursor', typeof page1.nextCursor === 'string' || page1.nextCursor === null)

  const page2 = await aliceC.messages.history(bobId, { limit: 3, before: page1.nextCursor })
  check('before 分页返回更早消息', page2.messages.length > 0)
  const page1Ids = new Set(page1.messages.map((item) => item.id))
  check(
    '两页无重复消息',
    page2.messages.every((item) => !page1Ids.has(item.id))
  )

  const ascPage = await aliceC.messages.history(bobId, { limit: 3, order: 'asc' })
  check('order=asc 返回最早一页', ascPage.messages.length === 3, ascPage.messages.length)
  const afterPage = await aliceC.messages.history(bobId, {
    limit: 3,
    order: 'asc',
    after: ascPage.nextCursor
  })
  check(
    'after 游标返回更晚的消息',
    afterPage.messages.length > 0 && afterPage.messages[0].id !== ascPage.messages[0].id
  )
  const ascIds = new Set(ascPage.messages.map((item) => item.id))
  check(
    'after 结果与首页无重叠',
    afterPage.messages.every((item) => !ascIds.has(item.id))
  )

  // ---------- 8. 连接生命周期 ----------
  section('Socket 重连与认证状态变化')

  aliceSocket.socket.disconnect()
  await sleep(150)
  const reconnected = await connectSocket(aliceSecondStorage.peek().accessToken)
  check('断开后可用同一 Access Token 重连', reconnected.error === null, reconnected.error)

  const revokedC = waitEvent(reconnected.socket, 'session:revoked')
  await aliceB.auth.revokeSession(loginC.sessionId)
  const revokedCEvent = await revokedC
  check('Session 被撤销时收到 session:revoked', revokedCEvent.ok)

  let refreshAfterRevoke = null
  try {
    await aliceC.auth.refresh()
  } catch (error) {
    refreshAfterRevoke = error instanceof ApiError ? error.code : String(error)
  }
  check('撤销后 Refresh 失效', refreshAfterRevoke === 'SESSION_REVOKED', refreshAfterRevoke)

  const relogin = await aliceC.auth.login({
    username: USER_A,
    password: PASSWORD,
    autoLogin: true,
    device: device('a-fourth')
  })
  check('重新登录后可继续使用', Boolean(relogin.accessToken))

  // ---------- 9. 登出 ----------
  section('登出')

  const logoutResult = await aliceC.auth.logout().then(
    () => 'ok',
    (error) => (error instanceof ApiError ? error.code : String(error))
  )
  check('登出接口成功', logoutResult === 'ok', logoutResult)
  check('登出后本地凭证被清除', aliceSecondStorage.peek() === null)

  let afterLogoutRefresh = null
  try {
    await makeClient(
      createMemoryStorage({
        accessToken: null,
        expiresAt: null,
        refreshToken: relogin.refreshToken,
        refreshExpiresAt: null,
        autoLogin: true,
        sessionId: relogin.sessionId
      })
    ).auth.refresh()
  } catch (error) {
    afterLogoutRefresh = error instanceof ApiError ? error.code : String(error)
  }
  check(
    '登出后旧 Refresh Token 不可用',
    afterLogoutRefresh === 'SESSION_REVOKED',
    afterLogoutRefresh
  )

  socketA.socket.close()
  aliceSocket.socket.close()
  reconnected.socket.close()
  bobSocket.socket.close()
  bobSocket2.socket.close()
  aliceBSocket.socket.close()
} catch (error) {
  failed += 1
  failures.push(
    `[${currentSection}] 未捕获异常：${error instanceof Error ? error.message : String(error)}`
  )
  console.error('\n[mobile-e2e] 未捕获异常：', error)
  if (serverLogs) {
    console.error(serverLogs.slice(-2000))
  }
} finally {
  try {
    await cleanupUsers()
  } catch (error) {
    console.error('[mobile-e2e] 清理测试账号失败：', error instanceof Error ? error.message : error)
  }
  await db.end()
  stopServer()
}

console.log(`\n[mobile-e2e] 通过 ${passed}，失败 ${failed}`)
if (failed > 0) {
  console.error('[mobile-e2e] 失败项：')
  for (const item of failures) {
    console.error(`  - ${item}`)
  }
  process.exit(1)
}
console.log('[mobile-e2e] 全部通过')
// Socket.IO / pg 的句柄不一定在 finally 里全部释放，显式退出避免脚本挂住
process.exit(0)
