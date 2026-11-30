import assert from 'node:assert/strict'
import test from 'node:test'
import type { MessageItem } from '@polarnight/shared-types'

import {
  appendMessage,
  compareMessages,
  createHistory,
  emptyHistory,
  mergeMessages,
  prependPage
} from '../src/messages/message-cache.ts'

function message(overrides: Partial<MessageItem> = {}): MessageItem {
  return {
    id: '1',
    messageId: '11111111-1111-4111-8111-111111111111',
    senderId: '2',
    receiverId: '1',
    content: '你好',
    createdAt: '2026-12-01T00:00:00.000000Z',
    ...overrides
  }
}

test('合并去重：相同 id 或相同 messageId 只保留一条', () => {
  const first = message({ id: '1', messageId: 'a' })
  const merged = mergeMessages([first], [first, { ...first, id: '2' }])

  assert.equal(merged.length, 1)
})

test('合并后按时间升序排列', () => {
  const merged = mergeMessages(
    [message({ id: '2', messageId: 'b', createdAt: '2026-12-01T00:00:02.000000Z' })],
    [message({ id: '1', messageId: 'a', createdAt: '2026-12-01T00:00:01.000000Z' })]
  )

  assert.deepEqual(
    merged.map((item) => item.id),
    ['1', '2']
  )
})

test('同一时间戳时按自增主键排序，不受长度影响的字符串比较错误影响', () => {
  const same = '2026-12-01T00:00:00.000000Z'
  const merged = mergeMessages(
    [],
    [
      message({ id: '10', messageId: 'c', createdAt: same }),
      message({ id: '9', messageId: 'b', createdAt: same })
    ]
  )

  assert.deepEqual(
    merged.map((item) => item.id),
    ['9', '10']
  )
})

test('首页替换：以服务端页为准', () => {
  const history = createHistory({
    messages: [message({ id: '1', messageId: 'a' })],
    hasMore: true,
    nextCursor: 'cursor-1'
  })

  assert.equal(history.messages.length, 1)
  assert.equal(history.hasMore, true)
  assert.equal(history.nextCursor, 'cursor-1')
})

test('向上翻页：更早的一页插到头部并去重', () => {
  const history = createHistory({
    messages: [message({ id: '3', messageId: 'c' })],
    hasMore: true,
    nextCursor: 'cursor-1'
  })

  const next = prependPage(history, {
    messages: [message({ id: '1', messageId: 'a' }), message({ id: '2', messageId: 'b' })],
    hasMore: false,
    nextCursor: null
  })

  assert.deepEqual(
    next.messages.map((item) => item.id),
    ['1', '2', '3']
  )
  assert.equal(next.hasMore, false)
  assert.equal(next.nextCursor, null)
})

test('翻页边界：重复页不产生重复消息', () => {
  const history = createHistory({
    messages: [message({ id: '2', messageId: 'b' })],
    hasMore: true,
    nextCursor: 'cursor-1'
  })

  const next = prependPage(history, {
    messages: [message({ id: '2', messageId: 'b' })],
    hasMore: true,
    nextCursor: 'cursor-2'
  })

  assert.equal(next.messages.length, 1)
})

test('追加消息：重复推送只保留一条且不改变游标', () => {
  const history = createHistory({
    messages: [message({ id: '1', messageId: 'a' })],
    hasMore: true,
    nextCursor: 'cursor-1'
  })

  const once = appendMessage(history, message({ id: '2', messageId: 'b' }))
  const twice = appendMessage(once, message({ id: '2', messageId: 'b' }))

  assert.equal(twice.messages.length, 2)
  assert.equal(twice.nextCursor, 'cursor-1')
})

test('空缓存追加单条消息可直接渲染', () => {
  const history = appendMessage(emptyHistory, message({ id: '5', messageId: 'e' }))
  assert.equal(history.messages.length, 1)
  assert.equal(history.hasMore, false)
})

test('compareMessages：时间不同按时间，时间相同按主键', () => {
  assert.ok(
    compareMessages(
      message({ id: '1', messageId: 'a', createdAt: '2026-12-01T00:00:01.000000Z' }),
      message({ id: '2', messageId: 'b', createdAt: '2026-12-01T00:00:02.000000Z' })
    ) < 0
  )

  assert.equal(
    compareMessages(message({ id: '1', messageId: 'a' }), message({ id: '1', messageId: 'b' })),
    0
  )
})
