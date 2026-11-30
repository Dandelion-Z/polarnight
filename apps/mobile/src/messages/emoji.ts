/**
 * Emoji 选择面板的数据与插入逻辑（移植自桌面端 ChatScreen 的表情列表）。
 * 纯逻辑，不依赖 React / React Native，便于单测。
 */

export const EMOJI_OPTIONS = [
  '😀',
  '😄',
  '😁',
  '😆',
  '😅',
  '😂',
  '🤣',
  '🙂',
  '😉',
  '😊',
  '😍',
  '🥰',
  '😘',
  '😜',
  '🤪',
  '😎',
  '🤔',
  '🙄',
  '😴',
  '🥱',
  '😢',
  '😭',
  '😤',
  '😡',
  '👍',
  '👎',
  '👏',
  '🙏',
  '💪',
  '👌',
  '✌️',
  '🤝',
  '❤️',
  '💔',
  '💯',
  '🎉',
  '🔥',
  '✨',
  '🌹',
  '🍀',
  '☀️',
  '🌙',
  '⭐️',
  '🍺',
  '☕️',
  '🍰',
  '🎁',
  '🚀'
] as const

export type EmojiInsertion = {
  /** 插入后的完整文本 */
  text: string
  /** 插入后光标应处的位置（UTF-16 下标，与 TextInput selection 一致） */
  caret: number
}

export type EmojiInsertResult =
  { ok: true; value: EmojiInsertion } | { ok: false; reason: 'too-long' }

/**
 * 在指定选区插入 Emoji。
 *
 * 与服务端限制保持一致：插入后若超过 `maxLength` 则拒绝，
 * 由调用方提示用户（静默截断会让用户以为输入丢失）。
 */
export function insertEmoji(
  current: string,
  emoji: string,
  selection: { start: number; end: number },
  maxLength: number
): EmojiInsertResult {
  const start = clamp(selection.start, 0, current.length)
  const end = clamp(selection.end, start, current.length)
  const next = current.slice(0, start) + emoji + current.slice(end)

  if (next.length > maxLength) {
    return { ok: false, reason: 'too-long' }
  }

  return { ok: true, value: { text: next, caret: start + emoji.length } }
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min
  }
  return Math.min(Math.max(value, min), max)
}
