import assert from 'node:assert/strict'
import test from 'node:test'
import { ApiError, createApiClient } from '../dist/esm/index.js'
import {
  createMemoryStorage,
  createMockAdapter,
  jsonBody,
  loginResult,
  readHeader
} from './helpers.mjs'

const profileBody = {
  success: true,
  data: {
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
}

/**
 * 组装一个"只认 access-2"的服务端：
 * 旧 Access Token 返回 401，刷新接口签发 access-2 / refresh-2。
 */
function setup({ refreshStatus = 200, cleared } = {}) {
  const storage = createMemoryStorage({ accessToken: 'access-1', refreshToken: 'refresh-1' })
  const counts = { refresh: 0, profile: 0 }

  const client = createApiClient({
    baseURL: 'https://api.test',
    tokenStorage: storage,
    onAuthCleared: (error) => {
      if (cleared) {
        cleared.push(error)
      }
    }
  })

  const mock = createMockAdapter(async (record) => {
    if (record.url === '/api/auth/refresh') {
      counts.refresh += 1

      if (refreshStatus !== 200) {
        return {
          status: refreshStatus,
          data: { success: false, error: '登录状态已失效，请重新登录' }
        }
      }

      return {
        status: 200,
        data: {
          success: true,
          data: loginResult({ accessToken: 'access-2', refreshToken: 'refresh-2' })
        }
      }
    }

    if (record.url === '/api/profile/me') {
      counts.profile += 1

      if (readHeader(record, 'authorization') === 'Bearer access-2') {
        return { status: 200, data: profileBody }
      }

      return { status: 401, data: { success: false, error: '未授权' } }
    }

    return { status: 404, data: { success: false, error: 'not found' } }
  })

  client.http.defaults.adapter = mock.adapter

  return { client, storage, counts, calls: mock.calls }
}

test('401 自动刷新后重放原请求', async () => {
  const { client, storage, counts } = setup()

  const profile = await client.profile.getMyProfile()

  assert.equal(profile.uid, '100001')
  assert.equal(counts.refresh, 1)
  assert.equal(counts.profile, 2)
  assert.equal(storage.state.accessToken, 'access-2')
  assert.equal(storage.state.refreshToken, 'refresh-2')
})

test('五个并发 401 只触发一次刷新', async () => {
  const { client, counts } = setup()

  const results = await Promise.all([
    client.profile.getMyProfile(),
    client.profile.getMyProfile(),
    client.profile.getMyProfile(),
    client.profile.getMyProfile(),
    client.profile.getMyProfile()
  ])

  assert.equal(results.length, 5)
  assert.equal(counts.refresh, 1)
  assert.equal(counts.profile, 10)
})

test('重放时携带刷新后的 Access Token', async () => {
  const { client, calls } = setup()

  await client.profile.getMyProfile()

  const profileCalls = calls.filter((call) => call.url === '/api/profile/me')

  assert.equal(readHeader(profileCalls[0], 'authorization'), 'Bearer access-1')
  assert.equal(readHeader(profileCalls[1], 'authorization'), 'Bearer access-2')
})

test('刷新失败时清理认证状态并抛出 401', async () => {
  const cleared = []
  const { client, storage, counts } = setup({ refreshStatus: 401, cleared })

  await assert.rejects(
    () => client.profile.getMyProfile(),
    (error) => {
      assert.ok(error instanceof ApiError)
      assert.equal(error.status, 401)
      assert.equal(error.message, '登录状态已失效，请重新登录')
      return true
    }
  )

  assert.equal(counts.refresh, 1)
  assert.equal(storage.state.cleared, 1)
  assert.equal(storage.state.accessToken, null)
  assert.equal(storage.state.refreshToken, null)
  assert.equal(cleared.length, 1)
  assert.equal(cleared[0].status, 401)
})

test('原请求最多只重试一次', async () => {
  const counts = { refresh: 0, profile: 0 }
  const storage = createMemoryStorage({ accessToken: 'access-1', refreshToken: 'refresh-1' })
  const client = createApiClient({ baseURL: 'https://api.test', tokenStorage: storage })

  // 服务端始终拒绝：每次刷新都签发新 Token，但重试后依然 401
  const mock = createMockAdapter(async (record) => {
    if (record.url === '/api/auth/refresh') {
      counts.refresh += 1
      return {
        status: 200,
        data: {
          success: true,
          data: loginResult({
            accessToken: `access-${counts.refresh + 1}`,
            refreshToken: `refresh-${counts.refresh + 1}`
          })
        }
      }
    }

    counts.profile += 1
    return { status: 401, data: { success: false, error: '未授权' } }
  })
  client.http.defaults.adapter = mock.adapter

  await assert.rejects(
    () => client.profile.getMyProfile(),
    (error) => {
      assert.equal(error.status, 401)
      return true
    }
  )

  assert.equal(counts.profile, 2)
  assert.equal(counts.refresh, 1)
})

test('冷启动只有 Refresh Token 时先刷新再发请求', async () => {
  const storage = createMemoryStorage({ accessToken: null, refreshToken: 'refresh-1' })
  const calls = []

  const client = createApiClient({ baseURL: 'https://api.test', tokenStorage: storage })
  const mock = createMockAdapter(async (record) => {
    calls.push(record)

    if (record.url === '/api/auth/refresh') {
      return {
        status: 200,
        data: {
          success: true,
          data: loginResult({ accessToken: 'access-9', refreshToken: 'refresh-9' })
        }
      }
    }

    return { status: 200, data: { success: true, friends: [] } }
  })
  client.http.defaults.adapter = mock.adapter

  await client.friends.list()

  assert.equal(calls[0].url, '/api/auth/refresh')
  assert.equal(calls[1].url, '/api/friends')
  assert.equal(readHeader(calls[1], 'authorization'), 'Bearer access-9')
})

test('登出撤销 Refresh Token 并清空本地凭证', async () => {
  const storage = createMemoryStorage({ accessToken: 'access-1', refreshToken: 'refresh-1' })
  const client = createApiClient({ baseURL: 'https://api.test', tokenStorage: storage })
  const mock = createMockAdapter(() => ({ status: 200, data: { success: true } }))
  client.http.defaults.adapter = mock.adapter

  await client.auth.logout()

  assert.equal(mock.calls[0].method, 'post')
  assert.equal(mock.calls[0].url, '/api/auth/logout')
  assert.deepEqual(jsonBody(mock.calls[0].data), { refreshToken: 'refresh-1' })
  assert.equal(storage.state.cleared, 1)
  assert.equal(storage.state.refreshToken, null)
})
