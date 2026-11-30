import assert from 'node:assert/strict'
import test from 'node:test'
import { ApiError, createApiClient, normalizeBaseUrl, toApiError } from '../dist/esm/index.js'
import {
  createMemoryStorage,
  createMockAdapter,
  jsonBody,
  loginResult,
  readHeader
} from './helpers.mjs'

const userProfile = {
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

function createClient(handler, storage = createMemoryStorage()) {
  const client = createApiClient({ baseURL: 'https://api.test/', tokenStorage: storage })
  const mock = createMockAdapter(handler)
  client.http.defaults.adapter = mock.adapter
  return { client, storage, calls: mock.calls }
}

test('baseURL 为空或格式错误时创建即失败', () => {
  assert.throws(() => createApiClient({ baseURL: '   ' }), /baseURL 不能为空/)
  assert.throws(() => createApiClient({ baseURL: 'api.test' }), /http:\/\/ 或 https:\/\//)
  assert.equal(normalizeBaseUrl('https://api.test///'), 'https://api.test')
})

test('请求使用真实路径与 HTTP 方法，baseURL 由应用注入', async () => {
  const { client, calls } = createClient(() => ({
    status: 200,
    data: { success: true, data: userProfile }
  }))

  const profile = await client.profile.getMyProfile()

  assert.equal(profile.uid, '100001')
  assert.equal(calls.length, 1)
  assert.equal(calls[0].method, 'get')
  assert.equal(calls[0].url, '/api/profile/me')
  assert.equal(calls[0].baseURL, 'https://api.test')
})

test('POST 请求发送 JSON 请求体', async () => {
  const { client, calls } = createClient(() => ({
    status: 201,
    data: {
      success: true,
      data: {
        id: '9',
        direction: 'outgoing',
        status: 'pending',
        user: { id: '2', nickname: 'Bob', avatarUrl: null },
        createdAt: '2026-01-01T00:00:00.000Z',
        handledAt: null
      }
    }
  }))

  await client.friends.sendRequest('100002')

  assert.equal(calls[0].method, 'post')
  assert.equal(calls[0].url, '/api/friends/requests')
  assert.deepEqual(jsonBody(calls[0].data), { uid: '100002' })
  assert.match(readHeader(calls[0], 'content-type') ?? '', /application\/json/)
})

test('有 Access Token 时自动注入 Authorization', async () => {
  const storage = createMemoryStorage({ accessToken: 'access-1', refreshToken: 'refresh-1' })
  const { client, calls } = createClient(
    () => ({ status: 200, data: { success: true, data: userProfile } }),
    storage
  )

  await client.profile.getMyProfile()

  assert.equal(readHeader(calls[0], 'authorization'), 'Bearer access-1')
})

test('没有 Token 时不发送 Authorization，也不触发刷新', async () => {
  const { client, calls } = createClient(() => ({
    status: 200,
    data: { success: true, friends: [] }
  }))

  await client.friends.list()

  assert.equal(calls.length, 1)
  assert.equal(readHeader(calls[0], 'authorization'), null)
})

test('服务端错误被转换成 ApiError，并保留服务端文案', async () => {
  const { client } = createClient(() => ({
    status: 400,
    data: { success: false, error: 'uid 格式不正确' }
  }))

  await assert.rejects(
    () => client.friends.sendRequest('abc'),
    (error) => {
      assert.ok(error instanceof ApiError)
      assert.equal(error.status, 400)
      assert.equal(error.message, 'uid 格式不正确')
      assert.deepEqual(error.details, { success: false, error: 'uid 格式不正确' })
      return true
    }
  )
})

test('网络层失败归一化为 status 0 的 ApiError', () => {
  const axiosError = new Error('socket hang up')
  axiosError.isAxiosError = true
  axiosError.code = 'ERR_NETWORK'

  const apiError = toApiError(axiosError)

  assert.equal(apiError.status, 0)
  assert.equal(apiError.isNetworkError, true)
  assert.match(apiError.message, /无法连接服务器/)
})

test('头像上传使用 multipart 表单字段 avatar', async () => {
  const { client, calls } = createClient(() => ({
    status: 200,
    data: { success: true, data: userProfile }
  }))

  const form = new FormData()
  form.append('avatar', new Blob(['fake-webp'], { type: 'image/webp' }), 'avatar.webp')

  await client.profile.uploadAvatar(form)

  assert.equal(calls[0].method, 'post')
  assert.equal(calls[0].url, '/api/profile/me/avatar')
  assert.ok(calls[0].data instanceof FormData)
  assert.equal(calls[0].data.has('avatar'), true)
})

test('登录成功后把服务端凭证交给存储适配器', async () => {
  const result = loginResult()
  const { client, storage, calls } = createClient(() => ({
    status: 200,
    data: { success: true, data: result }
  }))

  const returned = await client.auth.login({
    username: 'alice',
    password: 'secret123',
    autoLogin: true
  })

  assert.equal(returned.accessToken, 'access-1')
  assert.equal(calls[0].url, '/api/auth/login')
  assert.equal(jsonBody(calls[0].data).autoLogin, true)
  assert.equal(storage.state.accessToken, 'access-1')
  assert.equal(storage.state.refreshToken, 'refresh-1')
  assert.equal(storage.state.saved.length, 1)
  assert.equal(storage.state.saved[0].autoLogin, true)
})
