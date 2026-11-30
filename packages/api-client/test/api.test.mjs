import assert from 'node:assert/strict'
import test from 'node:test'
import { createApiClient } from '../dist/esm/index.js'
import {
  createMemoryStorage,
  createMockAdapter,
  jsonBody,
  loginResult,
  readHeader
} from './helpers.mjs'

const profile = {
  id: '1',
  uid: '100001',
  nickname: 'Alice',
  avatarUrl: null,
  signature: null,
  countryCode: null,
  provinceCode: null,
  cityCode: null,
  gender: null,
  birthDate: null,
  age: null,
  level: 1,
  activityPoints: 0
}

const friendRequest = {
  id: '77',
  direction: 'incoming',
  status: 'pending',
  user: { id: '2', nickname: 'Bob', avatarUrl: null },
  createdAt: '2026-01-01T00:00:00.000Z',
  handledAt: null
}

const conversation = {
  peerId: '2',
  isPinned: false,
  isMuted: false,
  isHidden: false,
  lastMessageAt: null,
  lastMessageId: null,
  lastActivityAt: '2026-01-01T00:00:00.000Z',
  lastOpenedAt: null,
  lastReadAt: null,
  lastReadMessageId: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  version: '1',
  unreadCount: 0
}

/** 所有接口共用：根据路径返回符合真实服务端结构的响应 */
function respond(record) {
  const url = record.url

  if (url === '/api/auth/register') {
    return {
      status: 201,
      data: {
        success: true,
        data: {
          id: '1',
          username: 'alice',
          nickname: 'Alice',
          createdAt: '2026-01-01T00:00:00.000Z'
        }
      }
    }
  }
  if (url === '/api/auth/login') {
    return { status: 200, data: { success: true, data: loginResult() } }
  }
  if (url === '/api/auth/refresh') {
    return { status: 200, data: { success: true, data: loginResult({ accessToken: 'access-2' }) } }
  }
  if (url === '/api/auth/sessions') {
    return {
      status: 200,
      data: {
        success: true,
        sessions: [
          {
            sessionId: '9007199254740993',
            deviceId: 'qa-device-abcdefghijklmnop',
            platform: 'windows',
            deviceName: 'Electron on Windows',
            createdAt: '2026-01-01T00:00:00.000Z',
            expiresAt: '2026-01-31T00:00:00.000Z',
            current: true
          }
        ]
      }
    }
  }
  if (url.startsWith('/api/auth/sessions/')) {
    return { status: 200, data: { success: true } }
  }
  if (url === '/api/profile/me') {
    return { status: 200, data: { success: true, data: profile } }
  }
  if (url === '/api/profile/me/password') {
    return { status: 200, data: { success: true } }
  }
  if (url === '/api/profile/options') {
    return {
      status: 200,
      data: {
        success: true,
        data: {
          countries: [{ code: 'CN', name: '中国', nameEn: 'China' }],
          provinces: [{ code: '110000', name: '北京市', cities: [] }],
          versions: {
            country: { version: '1', updatedAt: '2026-01-01T00:00:00.000Z' },
            region: { version: '1', updatedAt: '2026-01-01T00:00:00.000Z' }
          }
        }
      }
    }
  }
  if (url === '/api/profile/2') {
    return { status: 200, data: { success: true, data: { ...profile, id: '2', remark: '老同学' } } }
  }
  if (url === '/api/profile/me/avatar') {
    return { status: 200, data: { success: true, data: profile } }
  }
  if (url === '/api/friends') {
    return {
      status: 200,
      data: {
        success: true,
        friends: [
          {
            id: '2',
            nickname: 'Bob',
            createdAt: '2026-01-01T00:00:00.000Z',
            isStarred: true,
            starredAt: '2026-01-02T00:00:00.000Z',
            remark: null,
            avatarUrl: null
          }
        ]
      }
    }
  }
  if (url === '/api/friends/2/remark') {
    return { status: 200, data: { success: true, data: { remark: '老同学' } } }
  }
  if (url === '/api/friends/2/star') {
    return {
      status: 200,
      data: { success: true, data: { friendId: '2', isStarred: false, starredAt: null } }
    }
  }
  if (url === '/api/friends/2') {
    return { status: 200, data: { success: true, message: '好友删除成功' } }
  }
  if (url === '/api/friends/requests') {
    if (record.method === 'post') {
      return { status: 201, data: { success: true, data: friendRequest } }
    }
    return {
      status: 200,
      data: { success: true, requests: [friendRequest], pendingIncomingCount: 1 }
    }
  }
  if (url.startsWith('/api/friends/requests/')) {
    return { status: 200, data: { success: true, data: friendRequest } }
  }
  if (url === '/api/conversations') {
    return { status: 200, data: { success: true, conversations: [conversation], unreadTotal: 3 } }
  }
  if (url.endsWith('/open') || url === '/api/conversations/2') {
    return { status: 200, data: { success: true, conversation } }
  }
  if (url === '/api/conversations/2/read') {
    return {
      status: 200,
      data: {
        success: true,
        data: { lastReadAt: '2026-01-01T00:00:00.000Z', lastReadMessageId: '10', unreadCount: 0 }
      }
    }
  }
  if (url === '/api/messages/2') {
    return {
      status: 200,
      data: { success: true, data: { messages: [], hasMore: false, nextCursor: null } }
    }
  }

  return { status: 404, data: { success: false, error: 'not found' } }
}

function createClient() {
  const client = createApiClient({
    baseURL: 'https://api.test',
    tokenStorage: createMemoryStorage({ accessToken: 'access-1', refreshToken: 'refresh-1' })
  })
  const mock = createMockAdapter(respond)
  client.http.defaults.adapter = mock.adapter
  return { client, calls: mock.calls }
}

test('认证接口使用真实路径', async () => {
  const { client, calls } = createClient()

  await client.auth.register({ username: 'alice', password: 'secret123', nickname: 'Alice' })
  await client.auth.refresh()

  assert.equal(calls[0].url, '/api/auth/register')
  assert.equal(calls[1].url, '/api/auth/refresh')
  const refreshBody = jsonBody(calls[1].data)
  assert.equal(refreshBody.refreshToken, 'refresh-1')
  assert.match(
    refreshBody.refreshRequestId,
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
  )
  assert.equal(readHeader(calls[0], 'authorization'), null)
  assert.equal(readHeader(calls[1], 'authorization'), null)
})

test('个人资料接口：读取、修改、密码、选项、好友资料、备注、头像删除', async () => {
  const { client, calls } = createClient()

  await client.profile.getMyProfile()
  await client.profile.updateMyProfile({ nickname: 'Alice W' })
  await client.profile.changePassword({
    currentPassword: 'old-secret',
    newPassword: 'new-secret',
    currentRefreshToken: 'refresh-1'
  })
  const options = await client.profile.getProfileOptions()
  const friendProfile = await client.profile.getFriendProfile('2')
  const remark = await client.profile.setFriendRemark('2', '老同学')
  await client.profile.deleteAvatar()

  assert.deepEqual(
    calls.map((call) => `${call.method} ${call.url}`),
    [
      'get /api/profile/me',
      'patch /api/profile/me',
      'patch /api/profile/me/password',
      'get /api/profile/options',
      'get /api/profile/2',
      'patch /api/friends/2/remark',
      'delete /api/profile/me/avatar'
    ]
  )
  assert.equal(options.countries[0].code, 'CN')
  assert.equal(friendProfile.remark, '老同学')
  assert.equal(remark, '老同学')
  assert.deepEqual(jsonBody(calls[2].data), {
    currentPassword: 'old-secret',
    newPassword: 'new-secret',
    currentRefreshToken: 'refresh-1'
  })
})

test('好友接口：列表、星标、删除、申请列表与处理', async () => {
  const { client, calls } = createClient()

  const friends = await client.friends.list()
  const star = await client.friends.setStar('2', false)
  const message = await client.friends.remove('2')
  const requests = await client.friends.listRequests()
  await client.friends.sendRequest('100002')
  await client.friends.acceptRequest('77')
  await client.friends.rejectRequest('78')

  assert.equal(friends.length, 1)
  assert.equal(friends[0].isStarred, true)
  assert.equal(star.isStarred, false)
  assert.equal(message, '好友删除成功')
  assert.equal(requests.pendingIncomingCount, 1)

  assert.deepEqual(jsonBody(calls[1].data), { starred: false })
  assert.deepEqual(jsonBody(calls[4].data), { uid: '100002' })
  assert.equal(calls[5].url, '/api/friends/requests/77/accept')
  assert.equal(calls[6].url, '/api/friends/requests/78/reject')
})

test('会话接口：列表、打开、标记已读、更新状态', async () => {
  const { client, calls } = createClient()

  const list = await client.conversations.list({ includeHidden: true })
  await client.conversations.open('2')
  const readState = await client.conversations.markRead('2', '10')
  await client.conversations.update('2', { isPinned: true, version: '1' })

  assert.equal(list.unreadTotal, 3)
  assert.equal(list.conversations[0].peerId, '2')
  assert.equal(readState.unreadCount, 0)

  assert.deepEqual(calls[0].params, { includeHidden: true })
  assert.deepEqual(jsonBody(calls[2].data), { lastReadMessageId: '10' })
  assert.deepEqual(jsonBody(calls[3].data), { isPinned: true, version: '1' })
})

test('消息历史接口：分页参数只传有值的字段', async () => {
  const { client, calls } = createClient()

  await client.messages.history('2', { limit: 30, before: '120' })
  await client.messages.history('2', { after: '130', order: 'asc' })

  assert.deepEqual(calls[0].params, { limit: 30, before: '120' })
  assert.deepEqual(calls[1].params, { after: '130', order: 'asc' })
  assert.equal(calls[0].baseURL, 'https://api.test')
})

test('刷新支持显式 refreshRequestId（同一次逻辑刷新复用）', async () => {
  const { client, calls } = createClient()

  await client.auth.refresh({ refreshRequestId: '6f1a3f0c-1f2e-4a4b-9c6a-1c1e2d3f4a5b' })

  assert.deepEqual(jsonBody(calls[0].data), {
    refreshToken: 'refresh-1',
    refreshRequestId: '6f1a3f0c-1f2e-4a4b-9c6a-1c1e2d3f4a5b'
  })
})

test('设备 Session 接口：查询与注销指定设备', async () => {
  const { client, calls } = createClient()

  const sessions = await client.auth.listSessions()
  await client.auth.revokeSession('9007199254740993')

  assert.equal(sessions.length, 1)
  assert.equal(sessions[0].sessionId, '9007199254740993')
  assert.equal(sessions[0].current, true)
  assert.equal(calls[0].url, '/api/auth/sessions')
  assert.equal(calls[1].method, 'delete')
  assert.equal(calls[1].url, '/api/auth/sessions/9007199254740993')
})

test('刷新冲突的错误码会保留在 ApiError 上', async () => {
  const client = createApiClient({
    baseURL: 'https://api.test',
    tokenStorage: createMemoryStorage({ accessToken: 'access-1', refreshToken: 'refresh-1' })
  })
  const mock = createMockAdapter(() => ({
    status: 409,
    data: { success: false, error: '刷新请求与幂等记录不匹配', code: 'INVALID_IDEMPOTENCY_KEY' }
  }))
  client.http.defaults.adapter = mock.adapter

  await assert.rejects(
    () => client.auth.refresh(),
    (error) => {
      assert.equal(error.status, 409)
      assert.equal(error.code, 'INVALID_IDEMPOTENCY_KEY')
      assert.equal(error.message, '刷新请求与幂等记录不匹配')
      return true
    }
  )
})
