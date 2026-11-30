/**
 * 文本长度与昵称校验。
 *
 * 与平台无关：字素簇切分使用 `unicode-segmenter`（纯 JS 实现 UAX #29），
 * 不依赖 `Intl.Segmenter`——Hermes（React Native）没有内置该 API，
 * 而 Node.js / Electron / 浏览器可以直接复用同一份实现，保证三端计数一致。
 */

import { countGraphemes } from 'unicode-segmenter/grapheme'

export type TextValidation = { ok: true; value: string } | { ok: false; message: string }

/**
 * 按用户可见字符（字素簇）计数，Emoji、组合字符都算一个字符。
 */
export function graphemeLength(value: string): number {
  return countGraphemes(value)
}

/**
 * 昵称规则：去除首尾空白后长度为 1～50 个字符。
 * 注册与个人资料修改共用这一套规则。
 */
export function normalizeNickname(value: string): TextValidation {
  const normalized = value.trim()

  if (normalized.length < 1 || normalized.length > 50) {
    return { ok: false, message: 'nickname 长度必须为 1～50 个字符' }
  }

  return { ok: true, value: normalized }
}
