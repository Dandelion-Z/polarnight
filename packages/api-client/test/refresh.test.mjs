import assert from 'node:assert/strict'
import test from 'node:test'
import {
  ApiError,
  DEFAULT_REFRESH_IDEMPOTENCY_WINDOW_MS,
  TERMINAL_REFRESH_CODES,
  createApiClient,
  isTerminalRefreshError
} from '../dist/esm/index.js'
import {
  createMemoryStorage,
  createMockAdapter,
  jsonBody,
  loginResult,
  networkError,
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

/** 默认成功响应：旧 Access Token 作废，换成 access-2 / refresh-2 */
function defaultRefresh() {
  return {
    status: 200,
    data: {
      success: true,
      data: loginResult({
        accessToken: 'access-2',
        refreshToken: 'refresh-2',
        sessionId: '7'
      })
    }
  }
}

/**
 * 组装一个"只认 access-2"的服务端：
 * 旧 Access Token 返回 401，刷新接口的行为由 `refresh` 回调决定。
 */
function setup(options = {}) {
  const { refresh, now, clientOptions = {} } = options
  const storage =
    options.storage ?? createMemoryStorage({ accessToken: 'access-1', refreshToken: 'refresh-1' })
  const cleared = []

  const client = createApiClient({
    baseURL: 'https://api.test',
    tokenStorage: storage,
    onAuthCleared: (error) => {
      cleared.push(error)
    },
    ...(now ? { now } : {}),
    ...clientOptions
  })

  const refreshRequests = []
  const counts = { refresh: 0, profile: 0 }

  const mock = createMockAdapter(async (record, config) => {
    if (record.url === '/api/auth/refresh') {
      counts.refresh += 1
      refreshRequests.push(jsonBody(record.data))

      return refresh ? refresh(record, config, counts) : defaultRefresh()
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

  return { client, storage, counts, cleared, refreshRequests, calls: mock.calls }
}

test('401 自动刷新后重放原请求', async () => {
  const { client, storage, counts } = setup()

  const profile = await client.profile.getMyProfile()

  assert.equal(profile.uid, '100001')
  assert.equal(counts.refresh, 1)
  assert.equal(counts.profile, 2)
  assert.equal(storage.state.accessToken, 'access-2')
  assert.equal(storage.state.refreshToken, 'refresh-2')
  assert.equal(storage.state.pendingRefresh, null)
})

test('五个并发 401 只触发一次刷新', async () => {
  const { client, counts, refreshRequests } = setup()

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
  // 一次逻辑刷新只产生一个 requestId
  assert.equal(new Set(refreshRequests.map((body) => body.refreshRequestId)).size, 1)
})

test('重放时携带刷新后的 Access Token', async () => {
  const { client, calls } = setup()

  await client.profile.getMyProfile()

  const profileCalls = calls.filter((call) => call.url === '/api/profile/me')

  assert.equal(readHeader(profileCalls[0], 'authorization'), 'Bearer access-1')
  assert.equal(readHeader(profileCalls[1], 'authorization'), 'Bearer access-2')
})

test('401 没有错误码时仍视为终止性认证失效', async () => {
  const { client, storage, cleared, refreshRequests } = setup({
    refresh: () => ({
      status: 401,
      data: { success: false, error: '登录状态已失效，请重新登录' }
    })
  })

  await assert.rejects(
    () => client.profile.getMyProfile(),
    (error) => {
      assert.ok(error instanceof ApiError)
      assert.equal(error.status, 401)
      assert.equal(error.message, '登录状态已失效，请重新登录')
      assert.equal(isTerminalRefreshError(error), true)
      return true
    }
  )

  assert.equal(refreshRequests.length, 1)
  assert.equal(storage.state.cleared, 1)
  assert.equal(storage.state.accessToken, null)
  assert.equal(storage.state.refreshToken, null)
  assert.equal(storage.state.pendingRefresh, null)
  assert.equal(cleared.length, 1)
  assert.equal(cleared[0].status, 401)
})

for (const code of TERMINAL_REFRESH_CODES) {
  test(`刷新返回 ${code} 时清理凭证并触发 onAuthCleared`, async () => {
    const { client, storage, cleared } = setup({
      refresh: () => ({
        status: 401,
        data: { success: false, error: '登录状态已失效，请重新登录', code }
      })
    })

    await assert.rejects(
      () => client.profile.getMyProfile(),
      (error) => {
        assert.equal(error.status, 401)
        assert.equal(error.code, code)
        assert.equal(isTerminalRefreshError(error), true)
        return true
      }
    )

    assert.equal(storage.state.cleared, 1)
    assert.equal(storage.state.refreshToken, null)
    assert.equal(storage.state.pendingRefresh, null)
    assert.equal(cleared.length, 1)
    assert.equal(cleared[0].code, code)
  })
}

test('刷新遇到网络错误时保留凭证', async () => {
  const { client, storage, cleared, counts } = setup({
    refresh: (_record, config) => {
      throw networkError(config)
    }
  })

  await assert.rejects(
    () => client.profile.getMyProfile(),
    (error) => {
      assert.equal(error.status, 0)
      assert.equal(error.isNetworkError, true)
      assert.equal(error.isTimeout, false)
      assert.equal(isTerminalRefreshError(error), false)
      return true
    }
  )

  assert.equal(counts.refresh, 1)
  assert.equal(storage.state.cleared, 0)
  assert.equal(storage.state.refreshToken, 'refresh-1')
  assert.equal(storage.state.accessToken, 'access-1')
  // 待重试记录保留，下一次重试可以复用这个 requestId
  assert.ok(storage.state.pendingRefresh)
  assert.equal(cleared.length, 0)
})

test('刷新请求超时时不清除凭证且不触发 onAuthCleared', async () => {
  const { client, storage, cleared } = setup({
    refresh: (_record, config) => {
      throw networkError(config, 'ECONNABORTED')
    }
  })

  await assert.rejects(
    () => client.refreshTokens(),
    (error) => {
      assert.equal(error.status, 0)
      assert.equal(error.isTimeout, true)
      assert.equal(isTerminalRefreshError(error), false)
      return true
    }
  )

  assert.equal(storage.state.cleared, 0)
  assert.equal(storage.state.refreshToken, 'refresh-1')
  assert.equal(cleared.length, 0)
})

test('刷新遇到 HTTP 429 时保留凭证', async () => {
  const { client, storage, cleared } = setup({
    refresh: () => ({ status: 429, data: { success: false, error: '请求过于频繁，请稍后重试' } })
  })

  await assert.rejects(
    () => client.refreshTokens(),
    (error) => {
      assert.equal(error.status, 429)
      assert.equal(error.isRateLimited, true)
      assert.equal(error.isRetryable, true)
      return true
    }
  )

  assert.equal(storage.state.cleared, 0)
  assert.equal(storage.state.refreshToken, 'refresh-1')
  assert.equal(cleared.length, 0)
})

test('刷新遇到 HTTP 500 时保留凭证', async () => {
  const { client, storage, cleared } = setup({
    refresh: () => ({ status: 500, data: { success: false, error: '服务器内部错误' } })
  })

  await assert.rejects(
    () => client.refreshTokens(),
    (error) => {
      assert.equal(error.status, 500)
      assert.equal(error.isServerError, true)
      return true
    }
  )

  assert.equal(storage.state.cleared, 0)
  assert.equal(storage.state.refreshToken, 'refresh-1')
  assert.equal(cleared.length, 0)
})

test('刷新返回 409 INVALID_IDEMPOTENCY_KEY 时清理凭证', async () => {
  const { client, storage, cleared } = setup({
    refresh: () => ({
      status: 409,
      data: { success: false, error: '幂等请求与当前凭证不匹配', code: 'INVALID_IDEMPOTENCY_KEY' }
    })
  })

  await assert.rejects(
    () => client.refreshTokens(),
    (error) => {
      assert.equal(error.status, 409)
      assert.equal(error.code, 'INVALID_IDEMPOTENCY_KEY')
      return true
    }
  )

  assert.equal(storage.state.cleared, 1)
  assert.equal(storage.state.refreshToken, null)
  assert.equal(cleared.length, 1)
})

test('刷新返回 400 INVALID_REQUEST_ID 时保留凭证并丢弃待重试记录', async () => {
  const { client, storage, cleared } = setup({
    refresh: () => ({
      status: 400,
      data: { success: false, error: 'refreshRequestId 格式无效', code: 'INVALID_REQUEST_ID' }
    })
  })

  await assert.rejects(
    () => client.refreshTokens(),
    (error) => {
      assert.equal(error.status, 400)
      return true
    }
  )

  assert.equal(storage.state.cleared, 0)
  assert.equal(storage.state.pendingRefresh, null)
  assert.equal(cleared.length, 0)
})

test('刷新网络失败后重试复用同一个 requestId', async () => {
  let attempts = 0

  const { client, storage, refreshRequests } = setup({
    refresh: (_record, config) => {
      attempts += 1

      if (attempts === 1) {
        throw networkError(config)
      }

      return defaultRefresh()
    }
  })

  await assert.rejects(() => client.refreshTokens())

  const firstRequestId = refreshRequests[0].refreshRequestId

  assert.equal(refreshRequests.length, 1)
  assert.equal(storage.state.pendingRefresh.refreshRequestId, firstRequestId)
  assert.equal(storage.state.pendingRefresh.refreshToken, 'refresh-1')

  const accessToken = await client.refreshTokens()

  assert.equal(accessToken, 'access-2')
  assert.equal(refreshRequests.length, 2)
  assert.equal(refreshRequests[1].refreshRequestId, firstRequestId)
  assert.equal(refreshRequests[1].refreshToken, 'refresh-1')
  // 成功后待重试记录必须清掉
  assert.equal(storage.state.pendingRefresh, null)
})

test('刷新成功后保存新 Token 并清除待重试记录', async () => {
  const { client, storage } = setup()

  const accessToken = await client.refreshTokens()

  assert.equal(accessToken, 'access-2')
  assert.equal(storage.state.accessToken, 'access-2')
  assert.equal(storage.state.refreshToken, 'refresh-2')
  assert.equal(storage.state.pendingRefresh, null)
})

test('下一次刷新使用新的 requestId', async () => {
  const { client, refreshRequests } = setup()

  await client.refreshTokens()
  await client.refreshTokens()

  assert.equal(refreshRequests.length, 2)
  assert.notEqual(refreshRequests[0].refreshRequestId, refreshRequests[1].refreshRequestId)
  // 第二次刷新用的是第一次换回来的 Token
  assert.equal(refreshRequests[1].refreshToken, 'refresh-2')
})

test('待重试记录超出幂等窗口后不再复用', async () => {
  let clock = 1_000_000
  const staleRequestId = '11111111-1111-4111-8111-111111111111'

  const storage = createMemoryStorage({
    accessToken: 'access-1',
    refreshToken: 'refresh-1',
    pendingRefresh: {
      refreshToken: 'refresh-1',
      refreshRequestId: staleRequestId,
      startedAt: clock - DEFAULT_REFRESH_IDEMPOTENCY_WINDOW_MS - 1
    }
  })

  const { client, refreshRequests } = setup({ storage, now: () => clock })

  await client.refreshTokens()

  assert.notEqual(refreshRequests[0].refreshRequestId, staleRequestId)
})

test('待重试记录绑定的是旧 Token 时不会复用到新 Token 上', async () => {
  const clock = 1_000_000
  const orphanRequestId = '22222222-2222-4222-8222-222222222222'

  const storage = createMemoryStorage({
    accessToken: 'access-1',
    refreshToken: 'refresh-1',
    pendingRefresh: {
      refreshToken: 'refresh-from-another-session',
      refreshRequestId: orphanRequestId,
      startedAt: clock
    }
  })

  const { client, refreshRequests } = setup({ storage, now: () => clock })

  await client.refreshTokens()

  assert.notEqual(refreshRequests[0].refreshRequestId, orphanRequestId)
})

test('应用重启后能恢复待完成的刷新操作', async () => {
  const clock = 1_000_000
  let attempts = 0

  const refresh = (_record, config) => {
    attempts += 1

    if (attempts === 1) {
      throw networkError(config)
    }

    return defaultRefresh()
  }

  const storage = createMemoryStorage({ accessToken: 'access-1', refreshToken: 'refresh-1' })

  // 第一次进程：刷新因网络失败，待重试记录落盘
  const first = setup({ storage, refresh, now: () => clock })
  await assert.rejects(() => first.client.refreshTokens())
  const pendingRequestId = storage.state.pendingRefresh.refreshRequestId

  // 模拟进程重启：同一份存储，新客户端实例
  const second = setup({ storage, refresh, now: () => clock })
  await second.client.refreshTokens()

  assert.equal(second.refreshRequests.length, 1)
  assert.equal(second.refreshRequests[0].refreshRequestId, pendingRequestId)
  assert.equal(storage.state.pendingRefresh, null)
})

test('手动刷新复用待重试的 requestId', async () => {
  let attempts = 0

  const { client, refreshRequests } = setup({
    refresh: (_record, config) => {
      attempts += 1

      if (attempts === 1) {
        throw networkError(config)
      }

      return defaultRefresh()
    }
  })

  await assert.rejects(() => client.refreshTokens())
  const firstRequestId = refreshRequests[0].refreshRequestId

  const result = await client.auth.refresh()

  assert.equal(result.accessToken, 'access-2')
  assert.equal(refreshRequests[1].refreshRequestId, firstRequestId)
})

test('刷新过程中网络失败不产生无限重试', async () => {
  const { client, counts } = setup({
    refresh: (_record, config) => {
      throw networkError(config)
    }
  })

  await assert.rejects(() => client.profile.getMyProfile())

  assert.equal(counts.profile, 1)
  assert.equal(counts.refresh, 1)
})

test('原请求最多只重试一次', async () => {
  const { client, counts } = setup()

  const mock = createMockAdapter(async (record) => {
    if (record.url === '/api/auth/refresh') {
      counts.refresh += 1
      return defaultRefresh()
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

test('登出撤销 Refresh Token 并清空本地凭证与待重试记录', async () => {
  const storage = createMemoryStorage({
    accessToken: 'access-1',
    refreshToken: 'refresh-1',
    pendingRefresh: {
      refreshToken: 'refresh-1',
      refreshRequestId: '33333333-3333-4333-8333-333333333333',
      startedAt: Date.now()
    }
  })
  const client = createApiClient({ baseURL: 'https://api.test', tokenStorage: storage })
  const mock = createMockAdapter(() => ({ status: 200, data: { success: true } }))
  client.http.defaults.adapter = mock.adapter

  await client.auth.logout()

  assert.equal(mock.calls[0].method, 'post')
  assert.equal(mock.calls[0].url, '/api/auth/logout')
  assert.deepEqual(jsonBody(mock.calls[0].data), { refreshToken: 'refresh-1' })
  assert.equal(storage.state.cleared, 1)
  assert.equal(storage.state.refreshToken, null)
  assert.equal(storage.state.pendingRefresh, null)
})
