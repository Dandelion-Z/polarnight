/**
 * 会话列表的展示格式化（纯逻辑，便于单元测试）。
 * 时间格式化不依赖 Intl：Hermes 上没有完整 ICU 支持。
 */

/**
 * 把 ISO 时间格式化为会话列表右侧的简短时间。
 *
 * 服务端返回 UTC ISO 字符串，这里按设备本地时区展示（用户看到的是自己的日历日）。
 */
export function formatConversationTime(iso: string | null | undefined, now = new Date()): string {
  const date = parseIso(iso)
  if (!date) {
    return ''
  }

  const today = toDateKey(now)
  const yesterday = toDateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))
  const current = toDateKey(date)

  if (current.year === today.year && current.month === today.month && current.day === today.day) {
    return `${pad(date.getHours())}:${pad(date.getMinutes())}`
  }

  if (
    current.year === yesterday.year &&
    current.month === yesterday.month &&
    current.day === yesterday.day
  ) {
    return '昨天'
  }

  if (current.year === today.year) {
    return `${current.month}-${current.day}`
  }

  return `${current.year}-${current.month}-${current.day}`
}

/** 气泡内的时间：始终显示本地 时:分（日期由分组标题承担） */
export function formatClockTime(iso: string | null | undefined): string {
  const date = parseIso(iso)
  if (!date) {
    return ''
  }
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function parseIso(iso: string | null | undefined): Date | null {
  if (!iso) {
    return null
  }
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? null : date
}

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

function toDateKey(date: Date): { year: string; month: string; day: string } {
  const year = String(date.getFullYear())
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return { year, month, day }
}

/** 单行消息预览：去掉换行、折叠空白并截断，避免长文本撑破列表 */
export function formatMessagePreview(content: string | null | undefined, maxLength = 60): string {
  const text = (content ?? '').replace(/\s+/g, ' ').trim()

  if (text === '') {
    return ''
  }

  return text.length > maxLength ? `${text.slice(0, maxLength)}…` : text
}
