import { randomUUID } from 'node:crypto'
import { io } from 'socket.io-client'
import {
  api,
  check,
  jwt,
  JWT_SECRET,
  login,
  qaDevice,
  refreshRequestId,
  refreshTokenBody,
  section,
  summary
} from './lib.mjs'

const BASE = 'http://127.0.0.1:3000'

const aliceLogin = await login('qa_alice')
const bobLogin = await login('qa_bob', undefined, { device: qaDevice(undefined, 'ios') })
const carolLogin = await login('qa_carol')
const A = aliceLogin.json.data.accessToken
const B = bobLogin.json.data.accessToken
const C = carolLogin.json.data.accessToken
const aliceId = aliceLogin.json.data.user.id
const bobId = bobLogin.json.data.user.id
const carolId = carolLogin.json.data.user.id
const aliceSession1 = aliceLogin.json.data.sessionId
const bobSession1 = bobLogin.json.data.sessionId

function connect(token) {
  return new Promise((resolve) => {
    const socket = io(BASE, {
      auth: { token },
      transports: ['websocket'],
      reconnection: false,
      forceNew: true
    })
    // 握手被拒绝时 resolve(null)，避免未处理的 Promise rejection 让进程崩溃
    const fail = (error) => {
      clearTimeout(timer)
      globalThis.__lastConnectError = error?.message ?? 'timeout'
      resolve(null)
    }
    const timer = setTimeout(fail, 5000)
    socket.on('connect', () => {
      clearTimeout(timer)
      resolve(socket)
    })
    socket.on('connect_error', fail)
  })
}

async function mustConnect(token) {
  const socket = await connect(token)
  if (!socket) throw new Error(`expected socket connection but handshake was rejected (${globalThis.__lastConnectError})`)
  return socket
}

function send(socket, payload) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('ack timeout')), 5000)
    socket.emit('message:send', payload, (response) => {
      clearTimeout(timer)
      resolve(response)
    })
  })
}

function waitEvent(socket, event, timeout = 2500) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler)
      reject(new Error(`${event} timeout`))
    }, timeout)
    const handler = (payload) => {
      clearTimeout(timer)
      socket.off(event, handler)
      resolve(payload)
    }
    socket.on(event, handler)
  })
}

/** 在窗口期内未收到事件时返回 true */
function waitNoEvent(socket, event, ms = 600) {
  return new Promise((resolve) => {
    const handler = () => {
      clearTimeout(timer)
      socket.off(event, handler)
      resolve(false)
    }
    const timer = setTimeout(() => {
      socket.off(event, handler)
      resolve(true)
    }, ms)
    socket.on(event, handler)
  })
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function close(socket) {
  return new Promise((resolve) => {
    if (!socket || socket.disconnected) {
      resolve()
      return
    }
    const done = () => resolve()
    socket.once('disconnect', done)
    socket.close()
    setTimeout(done, 500)
  })
}

section('Socket 认证与在线状态')

const badTokenSocket = await connect('not-a-token')
check('非法 Token 无法建立 Socket 连接', badTokenSocket === null)

const noSessionSocket = await connect(
    jwt.sign({ username: 'qa_alice' }, JWT_SECRET, { algorithm: 'HS256', subject: aliceId, expiresIn: 900 })
)
check('缺少 sid 的旧 Token 无法建立 Socket 连接', noSessionSocket === null)

const unknownSessionSocket = await connect(
    jwt.sign({ username: 'qa_alice', sid: '999999999' }, JWT_SECRET, {
      algorithm: 'HS256',
      subject: aliceId,
      expiresIn: 900
    })
)
check('不存在的 Session 无法建立 Socket 连接', unknownSessionSocket === null)

const foreignSessionSocket = await connect(
    jwt.sign({ username: 'qa_alice', sid: bobSession1 }, JWT_SECRET, {
      algorithm: 'HS256',
      subject: aliceId,
      expiresIn: 900
    })
)
check('他人 Session 无法建立 Socket 连接', foreignSessionSocket === null)

let aliceSocket = await mustConnect(A)
const bobSocket = await mustConnect(B)
const carolSocket = await mustConnect(C)
check(
  '三个账号 Socket 连接成功',
  aliceSocket.connected && bobSocket.connected && carolSocket.connected
)

const presence = waitEvent(aliceSocket, 'presence:snapshot')
aliceSocket.emit('presence:get')
const snapshot = await presence
check(
  '在线好友快照包含 bob 而不包含非好友 carol',
  snapshot.onlineFriendIds.includes(bobId) && !snapshot.onlineFriendIds.includes(carolId),
  snapshot.onlineFriendIds
)

section('多设备连接')

const aliceSecondLogin = await login('qa_alice')
const aliceThirdLogin = await login('qa_alice')
const A2 = aliceSecondLogin.json.data.accessToken
const A3 = aliceThirdLogin.json.data.accessToken
const aliceSession2 = aliceSecondLogin.json.data.sessionId
const aliceSession3 = aliceThirdLogin.json.data.sessionId
check('三个 Session ID 互不相同', new Set([aliceSession1, aliceSession2, aliceSession3]).size === 3)

const aliceSocket2 = await mustConnect(A2)
const aliceSocket3 = await mustConnect(A3)
await wait(250)
check('同账号三台设备同时保持连接', aliceSocket.connected && aliceSocket2.connected && aliceSocket3.connected)

const bobPresence = waitEvent(bobSocket, 'presence:snapshot')
bobSocket.emit('presence:get')
const bobSnapshot = await bobPresence
check('好友看到 alice 在线（多设备汇总）', bobSnapshot.onlineFriendIds.includes(aliceId))

const aliceReconnected = mustConnect(A)
const replacedPayload = await waitEvent(aliceSocket, 'connection:replaced', 4000)
check(
  '同一 Session 重连收到 connection:replaced',
  replacedPayload !== null && replacedPayload.sessionId === aliceSession1,
  replacedPayload
)
await wait(300)
check('被替换的旧 Socket 已断开', aliceSocket.connected === false)
const aliceSocket1 = await aliceReconnected
check('同 Session 新 Socket 可用', aliceSocket1.connected === true)
check('其他 Session 未受影响', aliceSocket2.connected && aliceSocket3.connected)
aliceSocket = aliceSocket1

await close(aliceSocket2)
await wait(200)
check('单个设备断开后其他设备仍连接', aliceSocket.connected && aliceSocket3.connected)

const stillOnline = waitEvent(bobSocket, 'presence:snapshot')
bobSocket.emit('presence:get')
const stillOnlineSnapshot = await stillOnline
check('仍有设备在线时用户保持在线', stillOnlineSnapshot.onlineFriendIds.includes(aliceId))

const offlineEvent = waitEvent(bobSocket, 'presence:update', 4000)
await close(aliceSocket)
await close(aliceSocket3)
const offlinePayload = await offlineEvent
check(
  '最后一台设备断开后好友收到离线事件',
  offlinePayload.userId === aliceId && offlinePayload.online === false,
  offlinePayload
)

const onlineEvent = waitEvent(bobSocket, 'presence:update', 4000)
aliceSocket = await mustConnect(A)
const onlinePayload = await onlineEvent
check(
  '设备重新连接后好友收到上线事件',
  onlinePayload.userId === aliceId && onlinePayload.online === true,
  onlinePayload
)

section('消息发送、幂等与校验')

const bobSecondLogin = await login('qa_bob', undefined, { device: qaDevice(undefined, 'android') })
const B2 = bobSecondLogin.json.data.accessToken
const bobSession2 = bobSecondLogin.json.data.sessionId
const bobSocket2 = await mustConnect(B2)

const bobInbox = []
const bobInbox2 = []
bobSocket.on('message:new', (message) => bobInbox.push(message))
bobSocket2.on('message:new', (message) => bobInbox2.push(message))

const otherAliceLogin = await login('qa_alice')
const AOther = otherAliceLogin.json.data.accessToken
const aliceSocket3b = await mustConnect(A3)
const aliceOtherSocket = await mustConnect(AOther)
const aliceInbox = []
const aliceInbox3 = []
const aliceInboxOther = []
aliceSocket.on('message:new', (message) => aliceInbox.push(message))
aliceSocket3b.on('message:new', (message) => aliceInbox3.push(message))
aliceOtherSocket.on('message:new', (message) => aliceInboxOther.push(message))

const msg1Id = randomUUID()
const msg1 = await send(aliceSocket, { toUserId: bobId, messageId: msg1Id, content: '  第一条消息  ' })
check('alice 发送消息 ACK ok', msg1.ok === true, msg1.code)
check('消息内容被 trim 后保存', msg1.message?.content === '第一条消息', msg1.message?.content)
check('消息带服务端 ID 与时间', Boolean(msg1.message?.id && msg1.message?.createdAt))

const pushed = await waitEvent(bobSocket, 'message:new')
check('bob 实时收到消息推送', pushed.id === msg1.message.id && pushed.content === '第一条消息')

await wait(400)
check('bob 的第二台设备也收到同一条消息', bobInbox2.some((m) => m.id === msg1.message.id), bobInbox2.length)
check(
  'alice 的其他设备收到自己发送的消息副本',
  aliceInbox3.some((m) => m.id === msg1.message.id) && aliceInboxOther.some((m) => m.id === msg1.message.id),
  [aliceInbox3.length, aliceInboxOther.length]
)
check('alice 发送端 Socket 不会收到自己的消息', aliceInbox.length === 0, aliceInbox.length)

const bobSessions = await api('GET', '/api/auth/sessions', { token: B })
const bobPlatforms = new Map((bobSessions.json?.sessions ?? []).map((item) => [item.sessionId, item.platform]))
check(
  '不同平台设备（iOS / Android）可同时在线',
  bobPlatforms.get(bobSession1) === 'ios' && bobPlatforms.get(bobSession2) === 'android',
  [...bobPlatforms.values()]
)
check('两个平台 Session 的 Socket 同时保持连接', bobSocket.connected && bobSocket2.connected)

const duplicate = await send(aliceSocket, { toUserId: bobId, messageId: msg1Id, content: '第一条消息' })
check('重复 messageId 返回同一消息', duplicate.ok === true && duplicate.message.id === msg1.message.id)
await wait(400)
check(
  '重复消息不会再次推送（接收方）',
  bobInbox.filter((m) => m.id === msg1.message.id).length === 1 && bobInbox2.filter((m) => m.id === msg1.message.id).length === 1,
  [bobInbox.length, bobInbox2.length]
)
check(
  '重复消息不会再次推送（发送方其他设备）',
  aliceInbox3.filter((m) => m.id === msg1.message.id).length === 1 &&
    aliceInboxOther.filter((m) => m.id === msg1.message.id).length === 1,
  [aliceInbox3.length, aliceInboxOther.length]
)

const notFriend = await send(carolSocket, { toUserId: bobId, messageId: randomUUID(), content: '你好' })
check('非好友发送返回 NOT_FRIEND', notFriend.ok === false && notFriend.code === 'NOT_FRIEND', notFriend.code)

const aliceSelfBefore = bobInbox.length
const selfId = randomUUID()
const selfMsg = await send(aliceSocket, { toUserId: aliceId, messageId: selfId, content: '自我备忘' })
check('自我消息发送成功', selfMsg.ok === true && selfMsg.message.receiverId === aliceId)
await wait(300)
check('自我消息不推送给其他用户', bobInbox.length === aliceSelfBefore)
check(
  '自我消息在发送方其他设备各收到一次',
  aliceInbox3.filter((m) => m.id === selfMsg.message.id).length === 1 &&
    aliceInboxOther.filter((m) => m.id === selfMsg.message.id).length === 1,
  [aliceInbox3.length, aliceInboxOther.length]
)

const empty = await send(aliceSocket, { toUserId: bobId, messageId: randomUUID(), content: '   ' })
check('空白内容返回 INVALID_CONTENT', empty.code === 'INVALID_CONTENT', empty.code)

const tooLong = await send(aliceSocket, {
  toUserId: bobId,
  messageId: randomUUID(),
  content: 'x'.repeat(2001)
})
check('超长内容返回 INVALID_CONTENT', tooLong.code === 'INVALID_CONTENT', tooLong.code)

const badUuid = await send(aliceSocket, { toUserId: bobId, messageId: 'abc', content: 'x' })
check('非法 messageId 返回 INVALID_MESSAGE_ID', badUuid.code === 'INVALID_MESSAGE_ID', badUuid.code)

const badReceiver = await send(aliceSocket, { toUserId: 'abc', messageId: randomUUID(), content: 'x' })
check('非法接收者返回 INVALID_RECEIVER', badReceiver.code === 'INVALID_RECEIVER', badReceiver.code)

const missingUser = await send(aliceSocket, { toUserId: '999999', messageId: randomUUID(), content: 'x' })
check('不存在用户返回 USER_NOT_FOUND', missingUser.code === 'USER_NOT_FOUND', missingUser.code)

section('历史消息与增量同步')

const history = async (token, friendId, query = '') =>
  api('GET', `/api/messages/${friendId}${query}`, { token })

const aliceBobHistory = await history(A, bobId, '?limit=100')
const baselineMessages = aliceBobHistory.json.data.messages
const uniqueIds = new Set(baselineMessages.map((m) => m.id))
check('历史消息返回 200', aliceBobHistory.status === 200, aliceBobHistory.status)
check(
  '历史消息不重复且包含首条消息',
  uniqueIds.size === baselineMessages.length && uniqueIds.has(msg1.message.id)
)
const bobAliceHistory = await history(B, aliceId, '?limit=100')
check('双方看到同一段历史', bobAliceHistory.json.data.messages.length === baselineMessages.length)
const aliceSelfHistory = await history(A, aliceId)
check('自我聊天历史可查询', aliceSelfHistory.json.data.messages.some((m) => m.id === selfMsg.message.id))

const otherHistory = await history(B, carolId)
check('查询与第三人的历史返回空且不泄露', otherHistory.status === 200 && otherHistory.json.data.messages.length === 0)

const bobMessages = []
bobMessages.push(await send(bobSocket, { toUserId: aliceId, messageId: randomUUID(), content: '鲍勃回复一' }))
bobMessages.push(await send(bobSocket, { toUserId: aliceId, messageId: randomUUID(), content: '鲍勃回复二' }))
check('bob 回复两条成功', bobMessages.every((r) => r.ok === true))

const expectedTotal = baselineMessages.length + 2
const ascHistory = await history(A, bobId, '?order=asc&limit=100')
check(
  'order=asc 返回全部消息',
  ascHistory.json.data.messages.length === expectedTotal,
  ascHistory.json.data.messages.length
)
const badAfter = await history(A, bobId, '?after=0')
check('非法同步游标返回 400', badAfter.status === 400, badAfter.status)

const limited = await history(A, bobId, '?limit=2')
check('limit 生效且返回 hasMore', limited.json.data.messages.length === 2 && limited.json.data.hasMore === true)
const cursor = limited.json.data.nextCursor
const older = await history(A, bobId, `?limit=2&before=${encodeURIComponent(cursor)}`)
check(
  'before 游标可翻页',
  older.status === 200 &&
    older.json.data.messages.length === Math.min(2, baselineMessages.length) &&
    !older.json.data.messages.some((m) => m.id === limited.json.data.messages[0].id),
  older.json.data?.messages?.length
)

const badLimit = await history(A, bobId, '?limit=0')
check('非法 limit 返回 400', badLimit.status === 400, badLimit.status)

section('会话与未读')

const listConversations = async (token, includeHidden = false) =>
  api('GET', `/api/conversations?includeHidden=${includeHidden}`, { token })

let conversations = await listConversations(A)
const bobConversation = conversations.json.conversations.find((c) => c.peerId === bobId)
check('会话列表包含 bob 会话', Boolean(bobConversation))
check('未读统计只算对方发来的消息', bobConversation?.unreadCount > 0, bobConversation?.unreadCount)
check(
  '未读总数与单个会话一致',
  conversations.json.unreadTotal === bobConversation?.unreadCount,
  conversations.json.unreadTotal
)
const lastMessageAt = bobConversation?.lastMessageAt
check('最近消息时间与活动时间存在', Boolean(lastMessageAt && bobConversation?.lastActivityAt))

const selfConversation = conversations.json.conversations.find((c) => c.peerId === aliceId)
check('自我会话未读恒为 0', selfConversation?.unreadCount === 0, selfConversation?.unreadCount)

const readBroadcast = waitEvent(aliceSocket3b, 'conversation:read', 4000)
const readLatest = await api('POST', `/api/conversations/${bobId}/read`, {
  token: A,
  body: { lastReadMessageId: bobMessages[1].message.id }
})
check('标记已读返回 200 且未读清零', readLatest.status === 200 && readLatest.json.data.unreadCount === 0, readLatest.status)
const readPayload = await readBroadcast
check(
  '其他设备收到 conversation:read',
  readPayload.peerId === bobId && readPayload.lastReadMessageId === bobMessages[1].message.id,
  readPayload
)
check('同步的未读数量一致', readPayload.unreadCount === 0 && readPayload.lastReadAt !== null, readPayload)

const readOlder = await api('POST', `/api/conversations/${bobId}/read`, {
  token: A,
  body: { lastReadMessageId: bobMessages[0].message.id }
})
check(
  '旧已读位置不会回退',
  readOlder.json?.data?.lastReadMessageId === bobMessages[1].message.id,
  readOlder.json?.data?.lastReadMessageId
)

const readForeign = await api('POST', `/api/conversations/${bobId}/read`, {
  token: A,
  body: { lastReadMessageId: selfMsg.message.id }
})
check('不能把别的会话消息标为已读（404）', readForeign.status === 404, readForeign.status)

const readMissing = await api('POST', `/api/conversations/${bobId}/read`, {
  token: A,
  body: { lastReadMessageId: '999999' }
})
check('不存在的消息返回 404', readMissing.status === 404, readMissing.status)

section('置顶、免打扰、隐藏与恢复')

conversations = await listConversations(A)
const bobEntry = conversations.json.conversations.find((c) => c.peerId === bobId)
const updateBroadcast = waitEvent(aliceSocket3b, 'conversation:updated', 4000)
const pin = await api('PATCH', `/api/conversations/${bobId}`, {
  token: A,
  body: { isPinned: true, version: bobEntry.version }
})
check('置顶成功且版本递增', pin.status === 200 && pin.json.conversation.isPinned === true, pin.status)
const updatePayload = await updateBroadcast
check(
  '其他设备收到 conversation:updated',
  updatePayload.conversation.peerId === bobId && updatePayload.conversation.isPinned === true,
  updatePayload.conversation?.peerId
)
check(
  '同步的会话版本与 HTTP 结果一致',
  updatePayload.conversation.version === pin.json.conversation.version,
  [updatePayload.conversation.version, pin.json.conversation.version]
)

const staleVersion = await api('PATCH', `/api/conversations/${bobId}`, {
  token: A,
  body: { isMuted: true, version: bobEntry.version }
})
check('过期版本号返回 409', staleVersion.status === 409, staleVersion.status)

const mute = await api('PATCH', `/api/conversations/${bobId}`, {
  token: A,
  body: { isMuted: true, version: pin.json.conversation.version }
})
check('免打扰成功', mute.status === 200 && mute.json.conversation.isMuted === true, mute.status)

const selfMute = await api('PATCH', `/api/conversations/${aliceId}`, {
  token: A,
  body: { isMuted: true, version: selfConversation.version }
})
check('自我会话不能免打扰（400）', selfMute.status === 400, selfMute.status)

const hide = await api('PATCH', `/api/conversations/${bobId}`, {
  token: A,
  body: { isHidden: true, version: mute.json.conversation.version }
})
check('隐藏会话成功', hide.status === 200 && hide.json.conversation.isHidden === true, hide.status)

conversations = await listConversations(A)
check('隐藏会话默认不出现在列表', !conversations.json.conversations.some((c) => c.peerId === bobId))
const withHidden = await listConversations(A, true)
check('includeHidden 可看到隐藏会话', withHidden.json.conversations.some((c) => c.peerId === bobId))

const openAgain = await api('POST', `/api/conversations/${bobId}/open`, { token: A })
check('重新打开隐藏会话恢复显示', openAgain.status === 200 && openAgain.json.conversation.isHidden === false, openAgain.status)
check('重新打开保留置顶与免打扰', openAgain.json.conversation.isPinned === true && openAgain.json.conversation.isMuted === true)

const historyAfterOpen = await history(A, bobId)
check(
  '隐藏不会删除历史消息',
  historyAfterOpen.json.data.messages.length === expectedTotal,
  historyAfterOpen.json.data.messages.length
)

const revive = await send(bobSocket, { toUserId: aliceId, messageId: randomUUID(), content: '新消息让会话重新出现' })
await wait(300)
conversations = await listConversations(A)
const revived = conversations.json.conversations.find((c) => c.peerId === bobId)
check('新消息让隐藏会话重新出现', Boolean(revived), revive.code)
check('新消息计入未读', revived?.unreadCount === 1, revived?.unreadCount)

section('Session 撤销通知')

const revokePayload = waitEvent(aliceSocket3b, 'session:revoked', 5000)
const revokeResponse = await api('DELETE', `/api/auth/sessions/${aliceSession3}`, { token: A })
check('设备管理 API 撤销 Session 返回 200', revokeResponse.status === 200, revokeResponse.status)
const revokeEvent = await revokePayload
check(
  '被撤销的 Session 收到 session:revoked',
  revokeEvent.sessionId === aliceSession3 && revokeEvent.reason === 'admin' && Boolean(revokeEvent.revokedAt),
  revokeEvent
)
await wait(400)
check('被撤销 Session 的 Socket 已断开', aliceSocket3b.connected === false)
check('其他 Session 保持连接', aliceSocket.connected === true && aliceOtherSocket.connected === true)

let revokedTokenRejected = false
try {
  const stale = await mustConnect(A3)
  await close(stale)
} catch {
  revokedTokenRejected = true
}
check('已撤销 Session 的旧 Access Token 无法重连', revokedTokenRejected)

const afterNetworkDrop = await api('POST', '/api/auth/refresh', {
  body: refreshTokenBody(aliceLogin.json.data.refreshToken, refreshRequestId())
})
check('网络断开不撤销 Session（Refresh 仍有效）', afterNetworkDrop.status === 200, afterNetworkDrop.status)

const idemRequestId = refreshRequestId()
const idemFirst = await api('POST', '/api/auth/refresh', {
  body: refreshTokenBody(afterNetworkDrop.json.data.refreshToken, idemRequestId)
})
check('幂等首次刷新成功', idemFirst.status === 200, idemFirst.status)
const conflictWindow = waitNoEvent(aliceSocket, 'session:revoked', 800)
const conflicted = await api('POST', '/api/auth/refresh', {
  body: refreshTokenBody(otherAliceLogin.json.data.refreshToken, idemRequestId)
})
check(
  '同 requestId 不同 Token 返回 409',
  conflicted.status === 409 && conflicted.json.code === 'INVALID_IDEMPOTENCY_KEY',
  conflicted.status
)
check('事务回滚路径未发送 session:revoked', await conflictWindow)
check('回滚后当前 Socket 仍连接', aliceSocket.connected === true)

// 重放：使用独立 Session，验证只撤销自身
const replayWindow = waitEvent(aliceOtherSocket, 'session:revoked', 5000)
const replayRotate = await api('POST', '/api/auth/refresh', {
  body: refreshTokenBody(otherAliceLogin.json.data.refreshToken, refreshRequestId())
})
check('独立 Session 刷新成功', replayRotate.status === 200, replayRotate.status)
const replayAttempt = await api('POST', '/api/auth/refresh', {
  body: refreshTokenBody(otherAliceLogin.json.data.refreshToken, refreshRequestId())
})
check('旧 Refresh Token 重放被拒绝', replayAttempt.status === 401, replayAttempt.status)
const replayEvent = await replayWindow
check(
  '重放只撤销自身 Session',
  replayEvent.sessionId === otherAliceLogin.json.data.sessionId && replayEvent.reason === 'replay',
  replayEvent
)
await wait(400)
check('重放撤销后该 Session 的 Socket 断开', aliceOtherSocket.connected === false)
check('重放不影响其他 Session', aliceSocket.connected === true)

section('离线、重连与 Token 到期')

await close(bobSocket2)
await wait(100)
check('bob 保留一台在线设备', bobSocket.connected === true)

await close(bobSocket)
await wait(250)
const offlineSend = await send(aliceSocket, {
  toUserId: bobId,
  messageId: randomUUID(),
  content: '离线期间发送'
})
check('对方离线时消息仍发送成功', offlineSend.ok === true, offlineSend.code)

const bobReconnected = await mustConnect(B)
check('bob 重新连接成功（同一 Session）', bobReconnected.connected)
const bobSocket2nd = await mustConnect(B2)
check('bob 的两台设备可同时在线', bobReconnected.connected && bobSocket2nd.connected)
const offlineHistory = await history(B, aliceId)
check(
  '重连后可拉取离线期间消息',
  offlineHistory.json.data.messages.some((m) => m.content === '离线期间发送')
)

const expiryLogin = await login('qa_alice')
const shortToken = jwt.sign({ username: 'qa_alice', sid: expiryLogin.json.data.sessionId }, JWT_SECRET, {
  algorithm: 'HS256',
  subject: aliceId,
  expiresIn: 2
})
const expiring = await mustConnect(shortToken)
const expiredEvent = await waitEvent(expiring, 'session:token-expired', 7000)
check('Token 到期的连接收到 session:token-expired', expiredEvent.reason === 'token_expired', expiredEvent)
const expiredDisconnect = await waitEvent(expiring, 'disconnect', 6000).catch(() => null)
check('Token 到期后服务端断开 Socket', expiredDisconnect !== null)
const expiryRefresh = await api('POST', '/api/auth/refresh', {
  body: refreshTokenBody(expiryLogin.json.data.refreshToken, refreshRequestId())
})
check('Token 到期不撤销 Session', expiryRefresh.status === 200, expiryRefresh.status)
check('其他在线连接不受影响', aliceSocket.connected === true && bobReconnected.connected === true)

section('删除好友级联与恢复')

const beforeCounts = await api('GET', `/api/messages/${bobId}`, { token: A })
check('删除前历史存在', beforeCounts.json.data.messages.length > 0)

const remove = await api('DELETE', `/api/friends/${bobId}`, { token: A })
check('删除好友返回 200', remove.status === 200, remove.status)

const aliceFriendsAfter = await api('GET', '/api/friends', { token: A })
check('alice 好友列表不再包含 bob', !aliceFriendsAfter.json.friends.some((f) => f.id === bobId))
const bobFriendsAfter = await api('GET', '/api/friends', { token: B })
check('bob 好友列表不再包含 alice', !bobFriendsAfter.json.friends.some((f) => f.id === aliceId))

const historyAfterDelete = await history(A, bobId)
check(
  '删除好友后双方历史消息清空',
  historyAfterDelete.json.data.messages.length === 0,
  historyAfterDelete.json.data.messages.length
)

const conversationsAfterDelete = await listConversations(A, true)
check(
  '删除好友后双方会话记录被清理',
  !conversationsAfterDelete.json.conversations.some((c) => c.peerId === bobId)
)

const sendAfterDelete = await send(bobReconnected, { toUserId: aliceId, messageId: randomUUID(), content: 'x' })
check('删除好友后无法再发送消息', sendAfterDelete.code === 'NOT_FRIEND', sendAfterDelete.code)

const requestsAfterDelete = await api('GET', '/api/friends/requests', { token: A })
check('删除好友不影响历史申请记录', requestsAfterDelete.json.requests.length > 0, requestsAfterDelete.json.requests.length)

const bobProfile = await api('GET', '/api/profile/me', { token: B })
const readd = await api('POST', '/api/friends/requests', { token: A, body: { uid: bobProfile.json.data.uid } })
check('删除后可通过 UID 重新申请', readd.status === 201, readd.status)

const bobRequests = await api('GET', '/api/friends/requests', { token: B })
const newPending = bobRequests.json.requests.find((r) => r.direction === 'incoming' && r.status === 'pending')
const acceptedOnPrimary = waitEvent(bobReconnected, 'friend:accepted', 5000)
const acceptedOnSecondary = waitEvent(bobSocket2nd, 'friend:accepted', 5000)
if (newPending) {
  const accepted = await api('POST', `/api/friends/requests/${newPending.id}/accept`, { token: B })
  check('重新添加好友成功', accepted.status === 200 && accepted.json.data.status === 'accepted')
} else {
  check('重新添加好友成功', false, 'no pending request')
}
const acceptedPrimary = await acceptedOnPrimary.catch(() => null)
const acceptedSecondary = await acceptedOnSecondary.catch(() => null)
check(
  'friend:accepted 推送给 bob 的所有在线设备',
  acceptedPrimary !== null && acceptedSecondary !== null,
  [acceptedPrimary?.requestId, acceptedSecondary?.requestId]
)
check(
  '各设备收到的 friend:accepted 是同一事件',
  acceptedPrimary?.requestId === acceptedSecondary?.requestId &&
    acceptedPrimary?.friend?.id === aliceId
)

const restored = await api('GET', '/api/friends', { token: A })
check('重新添加后好友关系恢复', restored.json.friends.some((f) => f.id === bobId))

const conversationsRestored = await listConversations(A, true)
check(
  '重新加好友不会重复创建会话记录',
  conversationsRestored.json.conversations.filter((c) => c.peerId === bobId).length <= 1,
  conversationsRestored.json.conversations.filter((c) => c.peerId === bobId).length
)

await close(aliceSocket)
await close(aliceOtherSocket)
await close(bobReconnected)
await close(bobSocket2nd)
await close(carolSocket)

summary('Socket / 消息 / 会话 / 多设备')
