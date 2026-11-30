import assert from 'node:assert/strict'
import test from 'node:test'

import { createSocketManager, type ManagedSocket } from '../src/socket/socket-manager'
import type { SocketStatus } from '../src/socket/socket-events'

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0))

class FakeSocket implements ManagedSocket {
  readonly accessToken: string
  connected = false
  connectCalls = 0
  disconnectCalls = 0
  /** 握手是否自动成功；false 用于模拟持续握手失败 */
  autoSucceed: boolean

  private readonly handlers = new Map<string, ((...args: unknown[]) => void)[]>()

  constructor(accessToken: string, autoSucceed = true) {
    this.accessToken = accessToken
    this.autoSucceed = autoSucceed
  }

  on(event: string, handler: (...args: unknown[]) => void): void {
    const list = this.handlers.get(event) ?? []
    list.push(handler)
    this.handlers.set(event, list)
  }

  connect(): void {
    this.connectCalls += 1
    this.connected = true
    if (this.autoSucceed) {
      this.emit('connect')
    }
  }

  disconnect(): void {
    if (!this.connected) {
      return
    }
    this.disconnectCalls += 1
    this.connected = false
    this.emit('disconnect')
  }

  emit(event: string, ...args: unknown[]): void {
    for (const handler of [...(this.handlers.get(event) ?? [])]) {
      handler(...args)
    }
  }

  /** 模拟网络层断开：连接状态先变成 false，再通知上层 */
  dropNetwork(): void {
    this.connected = false
    this.emit('disconnect')
  }
}

function createHarness(initialToken = 'token-1') {
  const sockets: FakeSocket[] = []
  const statuses: SocketStatus[] = []
  const counters = { refresh: 0, authLost: 0, created: 0 }

  let token: string | null = initialToken
  let authenticated = true
  let nextRefreshToken: string | null = 'token-2'
  let autoSucceed = true

  const manager = createSocketManager({
    createSocket: (accessToken) => {
      counters.created += 1
      const socket = new FakeSocket(accessToken, autoSucceed)
      sockets.push(socket)
      return socket
    },
    getAccessToken: async () => token,
    refreshAccessToken: async () => {
      counters.refresh += 1
      if (nextRefreshToken) {
        token = nextRefreshToken
      }
      return nextRefreshToken
    },
    isAuthenticated: () => authenticated,
    onAuthLost: () => {
      counters.authLost += 1
      authenticated = false
    }
  })

  manager.subscribe((status) => statuses.push(status))

  return {
    manager,
    sockets,
    statuses,
    counters,
    setToken: (value: string | null) => {
      token = value
    },
    setNextRefreshToken: (value: string | null) => {
      nextRefreshToken = value
    },
    setAuthenticated: (value: boolean) => {
      authenticated = value
    },
    setAutoSucceed: (value: boolean) => {
      autoSucceed = value
    }
  }
}

test('未登录时不建立连接', async () => {
  const harness = createHarness()
  harness.setAuthenticated(false)

  await harness.manager.connect()

  assert.equal(harness.sockets.length, 0)
  assert.equal(harness.manager.status, 'idle')
})

test('已登录时连接使用当前 Access Token', async () => {
  const harness = createHarness('token-abc')

  await harness.manager.connect()

  assert.equal(harness.sockets.length, 1)
  assert.equal(harness.sockets[0].accessToken, 'token-abc')
  assert.equal(harness.sockets[0].connectCalls, 1)
  assert.equal(harness.manager.status, 'connected')
})

test('并发与重复初始化只创建一个连接', async () => {
  const harness = createHarness()

  await Promise.all([
    harness.manager.connect(),
    harness.manager.connect(),
    harness.manager.connect()
  ])
  await harness.manager.connect()

  assert.equal(harness.counters.created, 1)
  assert.equal(harness.sockets.length, 1)
  assert.equal(harness.manager.status, 'connected')
})

test('登出后断开并复位；再次登录重新建立连接', async () => {
  const harness = createHarness()
  await harness.manager.connect()

  harness.manager.disconnect()

  assert.equal(harness.sockets[0].connected, false)
  assert.equal(harness.manager.status, 'idle')

  await harness.manager.connect()
  assert.equal(harness.sockets.length, 2)
  assert.equal(harness.manager.status, 'connected')
})

test('普通网络断开：保留连接实例与凭证，状态为 reconnecting', async () => {
  const harness = createHarness()
  await harness.manager.connect()

  harness.sockets[0].dropNetwork()

  assert.equal(harness.manager.status, 'reconnecting')
  assert.equal(harness.counters.refresh, 0)
  assert.equal(harness.counters.authLost, 0)
  assert.equal(harness.sockets.length, 1)
  assert.equal(harness.sockets[0].connected, false)
})

test('网络恢复（回到前台）：复用同一实例重连，不新建', async () => {
  const harness = createHarness()
  await harness.manager.connect()
  harness.sockets[0].dropNetwork()

  await harness.manager.resume()

  assert.equal(harness.sockets.length, 1)
  assert.equal(harness.sockets[0].connectCalls, 2)
  assert.equal(harness.manager.status, 'connected')
})

test('resume 在已是 connected 时不会重复连接', async () => {
  const harness = createHarness()
  await harness.manager.connect()

  await harness.manager.resume()

  assert.equal(harness.sockets[0].connectCalls, 1)
})

test('Token 到期：刷新一次后用新 Token 重建连接', async () => {
  const harness = createHarness()
  await harness.manager.connect()

  harness.sockets[0].emit('session:token-expired')
  await flush()

  assert.equal(harness.counters.refresh, 1)
  assert.equal(harness.sockets.length, 2)
  assert.equal(harness.sockets[1].accessToken, 'token-2')
  assert.equal(harness.sockets[0].connected, false)
  assert.equal(harness.manager.status, 'connected')
})

test('Token 到期但刷新失败（网络错误）：状态 error，不清理凭证', async () => {
  const harness = createHarness()
  await harness.manager.connect()
  harness.setNextRefreshToken(null)

  harness.sockets[0].emit('session:token-expired')
  await flush()

  assert.equal(harness.counters.refresh, 1)
  assert.equal(harness.counters.authLost, 0)
  assert.equal(harness.manager.status, 'error')
})

test('Session 被撤销：清理凭证，进入终态，不再连接', async () => {
  const harness = createHarness()
  await harness.manager.connect()

  harness.sockets[0].emit('session:revoked')
  await flush()

  assert.equal(harness.counters.authLost, 1)
  assert.equal(harness.manager.status, 'revoked')
  assert.equal(harness.sockets[0].connected, false)

  await harness.manager.connect()
  await harness.manager.resume()
  assert.equal(harness.sockets.length, 1)
})

test('同 Session 被替换：不登出、不重连，避免抢占新连接', async () => {
  const harness = createHarness()
  await harness.manager.connect()

  harness.sockets[0].emit('connection:replaced')
  await flush()

  assert.equal(harness.manager.status, 'replaced')
  assert.equal(harness.counters.authLost, 0)
  assert.equal(harness.sockets[0].connected, false)

  await harness.manager.connect()
  await harness.manager.resume()
  assert.equal(harness.sockets.length, 1)
  assert.equal(harness.sockets[0].connectCalls, 1)
})

test('握手认证失败：刷新一次并重连', async () => {
  const harness = createHarness()
  await harness.manager.connect()

  harness.sockets[0].emit('connect_error', new Error('unauthorized'))
  await flush()

  assert.equal(harness.counters.refresh, 1)
  assert.equal(harness.sockets.length, 2)
  assert.equal(harness.sockets[1].accessToken, 'token-2')
  assert.equal(harness.manager.status, 'connected')
})

test('握手反复失败：达到上限后停止，不无限刷新', async () => {
  const harness = createHarness()
  await harness.manager.connect()

  // 握手持续失败：不会收到 connect，恢复计数不会被清零
  harness.sockets[0].autoSucceed = false
  harness.setAutoSucceed(false)

  harness.sockets[0].emit('connect_error', new Error('unauthorized'))
  await flush()

  harness.sockets[1].connected = false
  harness.sockets[1].emit('connect_error', new Error('unauthorized'))
  await flush()

  assert.equal(harness.counters.refresh, 1)
  assert.equal(harness.counters.authLost, 0)
  assert.equal(harness.manager.status, 'error')

  // 第三次握手失败不会继续刷新
  harness.sockets[1].emit('connect_error', new Error('unauthorized'))
  await flush()
  assert.equal(harness.counters.refresh, 1)
})

test('状态订阅按顺序收到变化', async () => {
  const harness = createHarness()
  await harness.manager.connect()

  assert.deepEqual(harness.statuses, ['connecting', 'connected'])
})

test('登出再登录（重置）后可用新的 Token 连接', async () => {
  const harness = createHarness()
  await harness.manager.connect()
  harness.manager.disconnect()

  harness.setToken('token-3')
  await harness.manager.connect()

  assert.equal(harness.sockets.length, 2)
  assert.equal(harness.sockets[1].accessToken, 'token-3')
})

test('连接建立过程中登出：不会创建残留 Socket', async () => {
  const sockets: FakeSocket[] = []
  let authenticated = true
  let releaseToken: ((value: string) => void) | null = null

  const manager = createSocketManager({
    createSocket: (accessToken) => {
      const socket = new FakeSocket(accessToken)
      sockets.push(socket)
      return socket
    },
    getAccessToken: () =>
      new Promise<string>((resolve) => {
        releaseToken = resolve
      }),
    refreshAccessToken: async () => null,
    isAuthenticated: () => authenticated,
    onAuthLost: () => {
      authenticated = false
    }
  })

  const connecting = manager.connect()
  authenticated = false
  manager.disconnect()
  releaseToken?.('token-late')
  await connecting

  assert.equal(sockets.length, 0)
  assert.equal(manager.status, 'idle')
})

test('已登录但读不到 Access Token：不建连接，状态 error', async () => {
  const harness = createHarness()
  harness.setToken(null)

  await harness.manager.connect()

  assert.equal(harness.sockets.length, 0)
  assert.equal(harness.manager.status, 'error')
})
