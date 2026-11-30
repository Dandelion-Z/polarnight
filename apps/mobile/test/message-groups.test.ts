import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import type { MessageItem } from '@polarnight/shared-types'

import { buildChatList, formatDayLabel } from '../src/messages/message-groups'

const NOW = new Date(2026, 11, 1, 12, 0, 0)

function message(id: string, createdAt: Date, senderId = 'alice'): MessageItem {
  return {
    id,
    messageId: `mid-${id}`,
    senderId,
    receiverId: senderId === 'alice' ? 'bob' : 'alice',
    content: `hi-${id}`,
    createdAt: createdAt.toISOString()
  }
}

describe('buildChatList', () => {
  it('空列表返回空数组', () => {
    assert.deepEqual(buildChatList([], 'alice', NOW), [])
  })

  it('同一天的消息只插一个日期分隔，并从新到旧排列', () => {
    const items = buildChatList(
      [
        message('1', new Date(2026, 11, 1, 9, 0)),
        message('2', new Date(2026, 11, 1, 9, 5)),
        message('3', new Date(2026, 11, 1, 9, 10))
      ],
      'alice',
      NOW
    )

    assert.equal(items.length, 4)
    const types = items.map((item) => item.type)
    assert.deepEqual(types, ['message', 'message', 'message', 'day'])

    const day = items[3]
    assert.equal(day?.type, 'day')
    if (day?.type === 'day') {
      assert.equal(day.label, '今天')
    }
  })

  it('跨天时每天各一个分隔，反转后分隔位于当天最后一条消息上方', () => {
    const items = buildChatList(
      [
        message('2', new Date(2026, 10, 30, 20, 0)),
        message('3', new Date(2026, 10, 30, 20, 5)),
        message('1', new Date(2026, 11, 1, 9, 0))
      ],
      'alice',
      NOW
    )

    // 升序是 [day:昨天, m2, m3, day:今天, m1]，反转后为：m1, day(今天), m3, m2, day(昨天)
    assert.deepEqual(
      items.map((item) => (item.type === 'day' ? `day:${item.label}` : item.key)),
      ['1', 'day:今天', '3', '2', 'day:昨天']
    )
  })

  it('按发送者标记 mine', () => {
    const items = buildChatList(
      [
        message('1', new Date(2026, 11, 1, 9, 0), 'alice'),
        message('2', new Date(2026, 11, 1, 9, 1), 'bob')
      ],
      'alice',
      NOW
    )

    const bubbles = items.filter((item) => item.type === 'message')
    // 反转后是「新 → 旧」，因此先 bob 后 alice
    assert.deepEqual(
      bubbles.map((item) => item.type === 'message' && item.mine),
      [false, true]
    )
  })

  it('selfUserId 为空时全部视为对方消息', () => {
    const items = buildChatList([message('1', new Date(2026, 11, 1, 9, 0))], null, NOW)
    const bubble = items.find((item) => item.type === 'message')
    assert.ok(bubble && bubble.type === 'message' && bubble.mine === false)
  })
})

describe('formatDayLabel', () => {
  it('今天 / 昨天 / 同年月日 / 跨年', () => {
    assert.equal(formatDayLabel(new Date(2026, 11, 1, 8, 0).toISOString(), NOW), '今天')
    assert.equal(formatDayLabel(new Date(2026, 10, 30, 8, 0).toISOString(), NOW), '昨天')
    assert.equal(formatDayLabel(new Date(2026, 2, 5, 8, 0).toISOString(), NOW), '3月5日')
    assert.equal(formatDayLabel(new Date(2025, 1, 5, 8, 0).toISOString(), NOW), '2025年2月5日')
  })

  it('非法时间返回空串', () => {
    assert.equal(formatDayLabel('not-a-date', NOW), '')
  })
})
