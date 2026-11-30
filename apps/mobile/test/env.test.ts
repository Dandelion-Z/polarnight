import assert from 'node:assert/strict'
import test from 'node:test'
import { checkApiBaseUrl } from '../src/config/api-base-url'
import { createTokenStorage, REFRESH_TOKEN_KEY } from '../src/lib/token-storage-core'
import type { AuthTokens } from '@polarnight/api-client'
import { createFakeSecureStore } from './helpers'
import { PENDING_REFRESH_KEY } from '../src/lib/pending-refresh'

const NOW = 1_730_000_000_000

function tokens(overrides: Partial<AuthTokens> = {}): AuthTokens {
  return {
    accessToken: 'access-token',
    expiresAt: NOW + 15 * 60_000,
    refreshToken: 'R'.repeat(43),
    refreshExpiresAt: NOW + 30 * 24 * 3_600_000,
    autoLogin: true,
    sessionId: '1',
    ...overrides
  }
}

test('autoLogin=true 时 Refresh Token 持久化，清理时同时清理 PendingRefresh', async () => {
  const fake = createFakeSecureStore()
  const storage = createTokenStorage({ store: fake, now: () => NOW })

  await storage.saveTokens(tokens())
  await storage.savePendingRefresh({
    refreshToken: 'R'.repeat(43),
    refreshRequestId: '0f0f0f0f-1111-4222-8333-444455556666',
    startedAt: NOW
  })

  assert.equal(fake.data.has(REFRESH_TOKEN_KEY), true)
  assert.equal(fake.data.has(PENDING_REFRESH_KEY), true)

  await storage.clearTokens()

  assert.equal(fake.data.has(REFRESH_TOKEN_KEY), false)
  assert.equal(fake.data.has(PENDING_REFRESH_KEY), false)
  assert.equal(await storage.getRefreshToken(), null)
  assert.equal(await storage.getPendingRefresh(), null)
})

test('autoLogin=false 时不持久化 Refresh Token', async () => {
  const fake = createFakeSecureStore()
  const storage = createTokenStorage({ store: fake, now: () => NOW })

  await storage.saveTokens(tokens({ autoLogin: false }))

  assert.equal(fake.data.has(REFRESH_TOKEN_KEY), false)
  assert.equal(storage.getAccessToken(), 'access-token')
})

test('PendingRefresh 与 Refresh Token 使用不同的存储 key', async () => {
  const fake = createFakeSecureStore()
  const storage = createTokenStorage({ store: fake, now: () => NOW })

  await storage.saveTokens(tokens())
  await storage.savePendingRefresh({
    refreshToken: 'R'.repeat(43),
    refreshRequestId: '11112222-3333-4444-8555-666677778888',
    startedAt: NOW
  })

  assert.deepEqual([...fake.data.keys()].sort(), [PENDING_REFRESH_KEY, REFRESH_TOKEN_KEY].sort())
})

test('凭证明文不会出现在其它 key 中', async () => {
  const fake = createFakeSecureStore()
  const storage = createTokenStorage({ store: fake, now: () => NOW })

  await storage.saveTokens(tokens())
  await storage.savePendingRefresh({
    refreshToken: 'R'.repeat(43),
    refreshRequestId: '11112222-3333-4444-8555-666677778888',
    startedAt: NOW
  })

  for (const [key, value] of fake.data) {
    if (key === REFRESH_TOKEN_KEY) {
      assert.match(value, /"refreshToken"/)
    } else if (key === PENDING_REFRESH_KEY) {
      assert.match(value, /"refreshRequestId"/)
    } else {
      assert.fail(`出现了未预期的存储项：${key}`)
    }
  }
})

test('Refresh Token 过期后读取返回 null 并删除记录', async () => {
  const fake = createFakeSecureStore()
  const storage = createTokenStorage({ store: fake, now: () => NOW + 60 * 24 * 3_600_000 })

  await storage.saveTokens(tokens())
  // 内存缓存仍然有效，所以先构造“重启后从存储读取”的场景
  const restarted = createTokenStorage({ store: fake, now: () => NOW + 60 * 24 * 3_600_000 })

  assert.equal(await restarted.getRefreshToken(), null)
  assert.equal(fake.data.has(REFRESH_TOKEN_KEY), false)
})

// ---- env 校验 ----

test('空 API 基址明确报 missing', () => {
  const result = checkApiBaseUrl('   ', 'development')

  assert.equal(result.ok, false)
  assert.equal(result.ok === false && result.reason, 'missing')
})

test('开发环境允许局域网 HTTP 地址', () => {
  const result = checkApiBaseUrl('http://192.168.1.23:3000', 'development')

  assert.equal(result.ok, true)
  assert.equal(result.ok === true && result.baseUrl, 'http://192.168.1.23:3000')
  assert.equal(result.ok === true && result.warning, undefined)
})

test('开发环境使用 localhost 时给出警告（真机不可用）', () => {
  const result = checkApiBaseUrl('http://localhost:3000/', 'development')

  assert.equal(result.ok, true)
  assert.equal(result.ok === true && result.baseUrl, 'http://localhost:3000')
  assert.match(result.ok === true ? result.warning ?? '' : '', /局域网 IP/)
})

test('生产环境拒绝 HTTP', () => {
  const result = checkApiBaseUrl('http://api.polarnight.example', 'production')

  assert.equal(result.ok, false)
  assert.equal(result.ok === false && result.reason, 'insecure')
})

test('生产环境拒绝 localhost', () => {
  const result = checkApiBaseUrl('https://localhost:3000', 'production')

  assert.equal(result.ok, false)
  assert.equal(result.ok === false && result.reason, 'loopback')
})

test('生产环境接受 HTTPS 域名', () => {
  const result = checkApiBaseUrl('https://api.polarnight.example/', 'production')

  assert.equal(result.ok, true)
  assert.equal(result.ok === true && result.baseUrl, 'https://api.polarnight.example')
})

test('拒绝非 http(s) 与带查询参数的地址', () => {
  for (const value of ['ftp://x.example', 'api.example.com', 'https://a.example?x=1', 'https://a.example/#f']) {
    const result = checkApiBaseUrl(value, 'development')
    assert.equal(result.ok, false, value)
    assert.equal(result.ok === false && result.reason, 'malformed', value)
  }
})
