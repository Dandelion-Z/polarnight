import assert from 'node:assert/strict'
import test from 'node:test'
import type { Conversation, MessageItem } from '@polarnight/shared-types'

import {
  applyConversationRead,
  compareConversations,
  replaceConversation,
  totalUnread,
  touchConversationFromMessage
} from '../src/conversations/conversation-cache.ts'
import {
  formatConversationTime,
  formatMessagePreview
} from '../src/conversations/conversation-format.ts'

function conversation(overrides: Partial<Conversation> = {}): Conversation {
  return {
    peerId: '2',
    isPinned: false,
    isMuted: false,
    isHidden: false,
    lastMessageAt: '2026-11-30T10:00:00.000Z',
    lastMessageId: 'm1',
    lastActivityAt: '2026-11-30T10:00:00.000Z',
    lastOpenedAt: null,
    lastReadAt: null,
    lastReadMessageId: null,
    createdAt: '2026-11-30T09:00:00.000Z',
    updatedAt: '2026-11-30T10:00:00.000Z',
    version: '1',
    unreadCount: 0,
    ...overrides
  }
}

function message(overrides: Partial<MessageItem> = {}): MessageItem {
  return {
    id: 'm9',
    messageId: '11111111-1111-4111-8111-111111111111',
    senderId: '2',
    receiverId: '1',
    content: '你好',
    createdAt: '2026-11-30T11:00:00.000Z',
    ...overrides
  }
}

test('排序：置顶优先，其次最近活动，最后 peerId', () => {
  const list = [
    conversation({ peerId: '3', lastActivityAt: '2026-11-30T09:00:00.000Z' }),
    conversation({ peerId: '2', isPinned: true, lastActivityAt: '2026-11-30T08:00:00.000Z' }),
    conversation({ peerId: '1', lastActivityAt: '2026-11-30T12:00:00.000Z' }),
    conversation({ peerId: '5', lastActivityAt: '2026-11-30T12:00:00.000Z' })
  ]

  const sorted = list.slice().sort(compareConversations)
  assert.deepEqual(
    sorted.map((item) => item.peerId),
    ['2', '1', '5', '3']
  )
})

test('已读状态推进只改目标会话', () => {
  const list = [conversation({ peerId: '2', unreadCount: 3 }), conversation({ peerId: '3' })]
  const next = applyConversationRead(list, '2', {
    lastReadAt: '2026-11-30T11:30:00.000Z',
    lastReadMessageId: 'm9',
    unreadCount: 0
  })

  assert.equal(next?.[0]?.unreadCount, 0)
  assert.equal(next?.[0]?.lastReadMessageId, 'm9')
  assert.equal(next?.[1]?.unreadCount, 0)
  assert.equal(totalUnread(next), 0)
})

test('会话状态替换保持排序与总数一致', () => {
  const list = [
    conversation({ peerId: '2', lastActivityAt: '2026-11-30T10:00:00.000Z' }),
    conversation({ peerId: '3', lastActivityAt: '2026-11-30T12:00:00.000Z' })
  ]

  const next = replaceConversation(list, conversation({ peerId: '2', isPinned: true }))
  assert.deepEqual(
    next?.map((item) => item.peerId),
    ['2', '3']
  )
})

test('收到消息只更新已知会话并累计未读', () => {
  const list = [conversation({ peerId: '2', unreadCount: 1 }), conversation({ peerId: '3' })]
  const next = touchConversationFromMessage(list, message(), '1')

  assert.equal(next?.[0]?.lastMessageId, 'm9')
  assert.equal(next?.[0]?.unreadCount, 2)
  assert.equal(next?.[1]?.unreadCount, 0)
})

test('自己发出的消息不增加未读', () => {
  const list = [conversation({ peerId: '2', unreadCount: 2 })]
  const next = touchConversationFromMessage(list, message({ senderId: '1', receiverId: '2' }), '1')

  assert.equal(next?.[0]?.unreadCount, 2)
})

test('未知会话不会被凭空创建', () => {
  const list = [conversation({ peerId: '2' })]
  const next = touchConversationFromMessage(list, message({ senderId: '9', receiverId: '1' }), '1')

  assert.equal(next?.length, 1)
})

test('未加载缓存时移动端不发起改写', () => {
  assert.equal(
    applyConversationRead(undefined, '2', {
      lastReadAt: null,
      lastReadMessageId: null,
      unreadCount: 0
    }),
    undefined
  )
  assert.equal(touchConversationFromMessage(undefined, message(), '1'), undefined)
})

test('时间格式化按设备本地时区：今天显示时分，昨天显示“昨天”，更早显示日期', () => {
  const local = (year: number, month: number, day: number, hour: number, minute: number) =>
    new Date(year, month - 1, day, hour, minute).toISOString()
  const now = new Date(2026, 11, 1, 8, 0)
  assert.equal(formatConversationTime(local(2026, 12, 1, 9, 30), now), '09:30')
  assert.equal(formatConversationTime(local(2026, 11, 30, 9, 30), now), '昨天')
  assert.equal(formatConversationTime(local(2026, 3, 5, 9, 30), now), '03-05')
  assert.equal(formatConversationTime(local(2025, 3, 5, 9, 30), now), '2025-03-05')
  assert.equal(formatConversationTime(null, now), '')
})

test('消息预览折叠空白并截断', () => {
  assert.equal(formatMessagePreview('  你好\n世界  '), '你好 世界')
  assert.equal(formatMessagePreview(''), '')
  assert.equal(formatMessagePreview(null), '')
  assert.equal(formatMessagePreview('a'.repeat(80)).length, 61)
})
