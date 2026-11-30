import type { MessageItem } from '@polarnight/shared-types'

/**
 * 聊天列表的渲染项：日期分隔 + 消息气泡。
 *
 * 返回顺序为「新 → 旧」，与 inverted FlatList 的数据顺序一致
 * （data[0] 渲染在屏幕底部）。日期分隔在升序里位于当天第一条消息之前，
 * 反转后自然落在当天最后一条消息的上方。
 */
export type ChatListItem =
  | { type: 'day'; key: string; label: string }
  | { type: 'message'; key: string; message: MessageItem; mine: boolean }

type DayKey = { year: number; month: number; day: number }

function toLocalDay(iso: string): DayKey | null {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) {
    return null
  }
  return { year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate() }
}

function dayKey(day: DayKey): string {
  return `${day.year}-${String(day.month).padStart(2, '0')}-${String(day.day).padStart(2, '0')}`
}

function shiftDay(day: DayKey, offsetDays: number): DayKey {
  const date = new Date(day.year, day.month - 1, day.day + offsetDays)
  return { year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate() }
}

/** 日期分隔文案：今天 / 昨天 / 同年只写月日 / 跨年补年份 */
export function formatDayLabel(iso: string, now = new Date()): string {
  const day = toLocalDay(iso)
  if (!day) {
    return ''
  }

  const today: DayKey = {
    year: now.getFullYear(),
    month: now.getMonth() + 1,
    day: now.getDate()
  }

  const key = dayKey(day)
  if (key === dayKey(today)) {
    return '今天'
  }
  if (key === dayKey(shiftDay(today, -1))) {
    return '昨天'
  }
  if (day.year === today.year) {
    return `${day.month}月${day.day}日`
  }
  return `${day.year}年${day.month}月${day.day}日`
}

/**
 * 构建聊天列表项。
 *
 * @param messages 按时间升序的消息（message-cache 的输出）
 * @param selfUserId 当前用户 id，用于左右气泡
 */
export function buildChatList(
  messages: readonly MessageItem[],
  selfUserId: string | null,
  now = new Date()
): ChatListItem[] {
  const ascending: ChatListItem[] = []
  let currentDayKey: string | null = null

  for (const message of messages) {
    const day = toLocalDay(message.createdAt)
    const key = day ? dayKey(day) : ''

    if (key !== currentDayKey) {
      currentDayKey = key
      ascending.push({
        type: 'day',
        key: `day-${key || message.id}`,
        label: formatDayLabel(message.createdAt, now)
      })
    }

    ascending.push({
      type: 'message',
      key: message.id,
      message,
      mine: selfUserId !== null && message.senderId === selfUserId
    })
  }

  return ascending.reverse()
}
