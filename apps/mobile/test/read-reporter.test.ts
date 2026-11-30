import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { createReadReporter } from '../src/messages/read-reporter'

const state = {
  lastReadAt: '2026-12-01T10:00:00.000Z',
  lastReadMessageId: 'server-id',
  unreadCount: 0
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

describe('createReadReporter', () => {
  it('连续上报被合并为一次请求，只发最新位置', async () => {
    const calls: Array<{ peerId: string; messageId: string }> = []
    const reporter = createReadReporter({
      delayMs: 10,
      markRead: async (peerId, messageId) => {
        calls.push({ peerId, messageId })
        return state
      },
      onState: () => undefined
    })

    reporter.report('p1', 'm1')
    reporter.report('p1', 'm2')
    reporter.report('p1', 'm3')

    await sleep(30)

    assert.deepEqual(calls, [{ peerId: 'p1', messageId: 'm3' }])
    reporter.dispose()
  })

  it('请求进行中到达的新位置在结束后再发一次', async () => {
    const calls: string[] = []
    const reporter = createReadReporter({
      delayMs: 5,
      markRead: async (_peerId, messageId) => {
        calls.push(messageId)
        await sleep(15)
        return state
      },
      onState: () => undefined
    })

    reporter.report('p1', 'm1')
    await sleep(10)
    reporter.report('p1', 'm2')

    await sleep(60)

    assert.deepEqual(calls, ['m1', 'm2'])
    reporter.dispose()
  })

  it('相同位置不重复请求', async () => {
    let count = 0
    const reporter = createReadReporter({
      delayMs: 5,
      markRead: async () => {
        count += 1
        return state
      },
      onState: () => undefined
    })

    reporter.report('p1', 'm1')
    await sleep(25)
    reporter.report('p1', 'm1')
    await sleep(25)

    assert.equal(count, 1)
    reporter.dispose()
  })

  it('上报成功后用服务端状态回写缓存', async () => {
    const seen: string[] = []
    const reporter = createReadReporter({
      delayMs: 5,
      markRead: async () => ({ ...state, unreadCount: 3 }),
      onState: (peerId, next) => seen.push(`${peerId}:${next.unreadCount}`)
    })

    reporter.report('p1', 'm1')
    await sleep(25)

    assert.deepEqual(seen, ['p1:3'])
    reporter.dispose()
  })

  it('失败后不记录位置，下次上报会重试', async () => {
    const calls: string[] = []
    let shouldFail = true
    const errors: unknown[] = []

    const reporter = createReadReporter({
      delayMs: 5,
      markRead: async (_peerId, messageId) => {
        calls.push(messageId)
        if (shouldFail) {
          throw new Error('network')
        }
        return state
      },
      onState: () => undefined,
      onError: (error) => errors.push(error)
    })

    reporter.report('p1', 'm1')
    await sleep(25)
    shouldFail = false
    reporter.report('p1', 'm1')
    await sleep(25)

    assert.deepEqual(calls, ['m1', 'm1'])
    assert.equal(errors.length, 1)
    reporter.dispose()
  })

  it('flush 立即发送待处理的上报', async () => {
    const calls: string[] = []
    const reporter = createReadReporter({
      delayMs: 5000,
      markRead: async (_peerId, messageId) => {
        calls.push(messageId)
        return state
      },
      onState: () => undefined
    })

    reporter.report('p1', 'm9')
    await reporter.flush()

    assert.deepEqual(calls, ['m9'])
    reporter.dispose()
  })

  it('dispose 后不再发送', async () => {
    const calls: string[] = []
    const reporter = createReadReporter({
      delayMs: 10,
      markRead: async (_peerId, messageId) => {
        calls.push(messageId)
        return state
      },
      onState: () => undefined
    })

    reporter.report('p1', 'm1')
    reporter.dispose()
    await sleep(30)

    assert.deepEqual(calls, [])
  })

  it('空 messageId 被忽略', async () => {
    const calls: string[] = []
    const reporter = createReadReporter({
      delayMs: 5,
      markRead: async (_peerId, messageId) => {
        calls.push(messageId)
        return state
      },
      onState: () => undefined
    })

    reporter.report('p1', '')
    await sleep(20)

    assert.deepEqual(calls, [])
    reporter.dispose()
  })
})
