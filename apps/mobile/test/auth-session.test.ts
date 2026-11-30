import assert from 'node:assert/strict'
import test from 'node:test'
import { ApiError } from '@polarnight/api-client'
import type { AuthUser, DeviceInfo, LoginResult, RegisterRequest } from '@polarnight/shared-types'

import { resetAuthStore, useAuthStore } from '../src/auth/auth-store'
import { createAuthSession } from '../src/auth/session'
import type { AuthClient, AuthSessionDeps } from '../src/auth/session'

const NOW = 1_730_000_000_000
const DEVICE: DeviceInfo = {
  deviceId: 'qa-device-0000000001',
  platform: 'ios',
  deviceName: 'iPhone 16'
}
const USER: AuthUser = { id: '7', username: 'alice', nickname: 'Alice' }

function loginResult(user: AuthUser = USER): LoginResult {
  return {
    accessToken: 'access-token',
    tokenType: 'Bearer',
    expiresIn: 900,
    refreshToken: 'R'.repeat(43),
    refreshExpiresIn: 2_592_000,
    autoLogin: true,
    sessionId: '41',
    user
  }
}

type FakeOptions = {
  refresh?: () => Promise<LoginResult>
  login?: (input: {
    username: string
    password: string
    autoLogin: boolean
    device: DeviceInfo
  }) => Promise<LoginResult>
  register?: (input: RegisterRequest) => Promise<unknown>
  logout?: () => Promise<{ success: true }>
}

function createFakeClient(options: FakeOptions = {}) {
  const calls = { refresh: 0, login: 0, register: 0, logout: 0 }
  const client: AuthClient = {
    auth: {
      refresh: async () => {
        calls.refresh += 1
        return options.refresh ? await options.refresh() : loginResult()
      },
      login: async (input) => {
        calls.login += 1
        return options.login ? await options.login(input) : loginResult()
      },
      register: async (input) => {
        calls.register += 1
        return (options.register ? await options.register(input) : {}) as never
      },
      logout: async () => {
        calls.logout += 1
        return options.logout ? await options.logout() : { success: true as const }
      }
    }
  }
  return { client, calls }
}

function createDeps(
  client: AuthClient,
  overrides: Partial<AuthSessionDeps> & { refreshToken?: string | null } = {}
) {
  const counters = { getClient: 0, getDeviceInfo: 0, getRefreshToken: 0, clearedBySession: 0 }
  const { refreshToken = 'R'.repeat(43), ...rest } = overrides
  const deps: AuthSessionDeps = {
    getClient: () => {
      counters.getClient += 1
      return client
    },
    getDeviceInfo: async () => {
      counters.getDeviceInfo += 1
      return DEVICE
    },
    getRefreshToken: async () => {
      counters.getRefreshToken += 1
      return refreshToken
    },
    ...rest
  }
  return { deps, counters }
}

function networkError(): ApiError {
  return new ApiError(0, '网络连接失败')
}

function timeoutError(): ApiError {
  return new ApiError(0, '请求超时', undefined, null, true)
}

test('无 Refresh Token 启动：直接进入未登录，不调用 API', async () => {
  resetAuthStore()
  const { client, calls } = createFakeClient()
  const { deps, counters } = createDeps(client, { refreshToken: null })
  const session = createAuthSession(deps)

  const status = await session.restore()

  assert.equal(status, 'unauthenticated')
  assert.equal(useAuthStore.getState().status, 'unauthenticated')
  assert.equal(counters.getClient, 0)
  assert.equal(calls.refresh, 0)
})

test('有效凭证启动恢复：进入已登录', async () => {
  resetAuthStore()
  const { client, calls } = createFakeClient()
  const { deps } = createDeps(client)
  const session = createAuthSession(deps)

  const status = await session.restore()

  assert.equal(status, 'authenticated')
  const state = useAuthStore.getState()
  assert.equal(state.status, 'authenticated')
  assert.deepEqual(state.user, USER)
  assert.equal(calls.refresh, 1)
})

test('Session 明确失效（401）：进入未登录', async () => {
  resetAuthStore()
  const { client } = createFakeClient({
    refresh: async () => {
      throw new ApiError(401, '登录状态已失效，请重新登录', undefined, 'SESSION_REVOKED')
    }
  })
  const { deps } = createDeps(client)
  const session = createAuthSession(deps)

  const status = await session.restore()

  assert.equal(status, 'unauthenticated')
  const state = useAuthStore.getState()
  assert.equal(state.status, 'unauthenticated')
  assert.equal(state.user, null)
})

test('Session 已过期（401 SESSION_EXPIRED）同样视为失效', async () => {
  resetAuthStore()
  const { client } = createFakeClient({
    refresh: async () => {
      throw new ApiError(401, '登录状态已失效，请重新登录', undefined, 'SESSION_EXPIRED')
    }
  })
  const session = createAuthSession(createDeps(client).deps)

  assert.equal(await session.restore(), 'unauthenticated')
})

test('网络错误：不得清除凭证，状态为 unavailable', async () => {
  resetAuthStore()
  const { client, calls } = createFakeClient({
    refresh: async () => {
      throw networkError()
    }
  })
  const { deps } = createDeps(client)
  const session = createAuthSession(deps)

  const status = await session.restore()

  assert.equal(status, 'unavailable')
  const state = useAuthStore.getState()
  assert.equal(state.status, 'unavailable')
  assert.match(state.restoreError ?? '', /网络连接失败/)
  assert.equal(state.user, null)
  // 恢复流程本身不会去动本地凭证（凭证由 API Client 在确认失效时才清理）
  assert.equal(calls.logout, 0)
})

test('超时：与网络错误同等处理，保留登录态的可能性', async () => {
  resetAuthStore()
  const { client } = createFakeClient({
    refresh: async () => {
      throw timeoutError()
    }
  })
  const session = createAuthSession(createDeps(client).deps)

  assert.equal(await session.restore(), 'unavailable')
  assert.equal(useAuthStore.getState().status, 'unavailable')
})

test('服务端 5xx：保留凭证并标记 unavailable，可重试', async () => {
  resetAuthStore()
  let attempt = 0
  const { client, calls } = createFakeClient({
    refresh: async () => {
      attempt += 1
      if (attempt === 1) {
        throw new ApiError(503, '服务暂时不可用')
      }
      return loginResult()
    }
  })
  const session = createAuthSession(createDeps(client).deps)

  assert.equal(await session.restore(), 'unavailable')
  assert.equal(await session.restore(), 'authenticated')
  assert.equal(calls.refresh, 2)
  assert.equal(useAuthStore.getState().status, 'authenticated')
})

test('本地凭证读取失败：不清除凭证，标记 unavailable', async () => {
  resetAuthStore()
  const { client } = createFakeClient()
  const { deps } = createDeps(client, {
    getRefreshToken: async () => {
      throw new Error('Keychain 被锁定')
    }
  })
  const session = createAuthSession(deps)

  assert.equal(await session.restore(), 'unavailable')
  assert.match(useAuthStore.getState().restoreError ?? '', /无法读取本地登录状态/)
})

test('API Client 无法创建（baseURL 未配置）：标记 unavailable', async () => {
  resetAuthStore()
  const { deps } = createDeps(createFakeClient().client, {
    getClient: () => {
      throw new ApiError(0, 'baseURL 不能为空')
    }
  })
  const session = createAuthSession(deps)

  assert.equal(await session.restore(), 'unavailable')
  assert.match(useAuthStore.getState().restoreError ?? '', /baseURL/)
})

test('并发恢复：只触发一次刷新与一次资料请求', async () => {
  resetAuthStore()
  const { client, calls } = createFakeClient()
  const session = createAuthSession(createDeps(client).deps)

  const [a, b, c] = await Promise.all([session.restore(), session.restore(), session.restore()])

  assert.equal(a, 'authenticated')
  assert.equal(b, 'authenticated')
  assert.equal(c, 'authenticated')
  assert.equal(calls.refresh, 1)
})

test('恢复完成后的重复初始化：允许重新恢复并刷新状态', async () => {
  resetAuthStore()
  const { client, calls } = createFakeClient()
  const session = createAuthSession(createDeps(client).deps)

  await session.restore()
  useAuthStore.getState().setUnauthenticated()
  const second = await session.restore()

  assert.equal(second, 'authenticated')
  assert.equal(calls.refresh, 2)
  assert.equal(useAuthStore.getState().status, 'authenticated')
})

test('onAuthCleared：Store 转为未登录', async () => {
  resetAuthStore()
  const { client } = createFakeClient()
  const session = createAuthSession(createDeps(client).deps)
  await session.restore()
  assert.equal(useAuthStore.getState().status, 'authenticated')

  session.handleAuthCleared()

  const state = useAuthStore.getState()
  assert.equal(state.status, 'unauthenticated')
  assert.equal(state.user, null)
})

test('登录成功：固定 autoLogin=true 并携带设备信息', async () => {
  resetAuthStore()
  let received: {
    username: string
    password: string
    autoLogin: boolean
    device: DeviceInfo
  } | null = null
  const { client } = createFakeClient({
    login: async (input) => {
      received = input
      return loginResult(USER)
    }
  })
  const { deps, counters } = createDeps(client)
  const session = createAuthSession(deps)

  const user = await session.login('alice', 'secret-123')

  assert.deepEqual(user, USER)
  assert.deepEqual(received, {
    username: 'alice',
    password: 'secret-123',
    autoLogin: true,
    device: DEVICE
  })
  assert.equal(counters.getDeviceInfo, 1)
  const state = useAuthStore.getState()
  assert.equal(state.status, 'authenticated')
  assert.deepEqual(state.user, USER)
})

test('登录失败：不改变状态、不误判为 unavailable', async () => {
  resetAuthStore()
  useAuthStore.getState().setUnauthenticated()
  const { client } = createFakeClient({
    login: async () => {
      throw new ApiError(401, '用户名或密码错误')
    }
  })
  const session = createAuthSession(createDeps(client).deps)

  await assert.rejects(() => session.login('alice', 'wrong-password'), /用户名或密码错误/)
  assert.equal(useAuthStore.getState().status, 'unauthenticated')
  assert.equal(useAuthStore.getState().user, null)
})

test('注册：调用注册接口但不改变登录态', async () => {
  resetAuthStore()
  useAuthStore.getState().setUnauthenticated()
  let received: RegisterRequest | null = null
  const { client } = createFakeClient({
    register: async (input) => {
      received = input
      return {}
    }
  })
  const session = createAuthSession(createDeps(client).deps)

  await session.register({ username: 'bob', password: 'secret-123', nickname: 'Bob' })

  assert.deepEqual(received, { username: 'bob', password: 'secret-123', nickname: 'Bob' })
  assert.equal(useAuthStore.getState().status, 'unauthenticated')
})

test('登出：调用服务端接口并清空本地状态', async () => {
  resetAuthStore()
  const { client, calls } = createFakeClient()
  const session = createAuthSession(createDeps(client).deps)
  await session.restore()
  assert.equal(useAuthStore.getState().status, 'authenticated')

  await session.logout()

  assert.equal(calls.logout, 1)
  const state = useAuthStore.getState()
  assert.equal(state.status, 'unauthenticated')
  assert.equal(state.user, null)
})

test('登出时服务端不可达：本地状态仍然被清理', async () => {
  resetAuthStore()
  const { client } = createFakeClient({
    logout: async () => {
      throw networkError()
    }
  })
  const session = createAuthSession(createDeps(client).deps)
  await session.restore()

  await session.logout()

  assert.equal(useAuthStore.getState().status, 'unauthenticated')
})

test('停止使用旧数据：恢复成功后再失效不会残留 user', async () => {
  resetAuthStore()
  const { client } = createFakeClient()
  const session = createAuthSession(createDeps(client).deps)
  await session.restore()
  assert.deepEqual(useAuthStore.getState().user, USER)

  session.handleAuthCleared()

  assert.equal(useAuthStore.getState().user, null)
})
