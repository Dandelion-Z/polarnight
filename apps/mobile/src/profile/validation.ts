import { graphemeLength } from '@polarnight/shared-utils'

/**
 * 个人资料表单的纯逻辑：昵称 / 出生日期校验与年龄计算。
 *
 * 规则与服务端 `apps/server/src/services/profileValidation.ts` 保持一致：
 * - 昵称：trim 后 1～50 个字素；
 * - 出生日期：`YYYY-MM-DD`、真实日历日期、不能晚于今天；空字符串表示清空。
 *
 * 这里刻意不使用 `Intl`（Hermes 支持不完整），中国时区固定按 UTC+8 计算
 * （中国不实行夏令时）。
 */

export const NICKNAME_MAX_GRAPHEMES = 50

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/
const MIN_YEAR = 1900
const MAX_AGE = 150

export type FieldValidation<T> = { ok: true; value: T } | { ok: false; message: string }

type CalendarDate = { year: number; month: number; day: number }

function parseCalendarDate(value: string): CalendarDate | null {
  const match = DATE_PATTERN.exec(value)
  if (!match) {
    return null
  }

  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])

  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return null
  }
  if (year < MIN_YEAR || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null
  }

  // UTC 往返校验：2000-02-29 保留，2023-02-29 会被修正为 3 月 1 日
  const date = new Date(Date.UTC(year, month - 1, day))
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null
  }

  return { year, month, day }
}

function pad(value: number): string {
  return value < 10 ? `0${value}` : `${value}`
}

/** 中国时区的“今天”，返回 [year, month, day] */
function todayInChina(now: Date): CalendarDate {
  const shifted = new Date(now.getTime() + 8 * 60 * 60 * 1000)
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate()
  }
}

function toDateString(date: CalendarDate): string {
  return `${date.year}-${pad(date.month)}-${pad(date.day)}`
}

export function validateNickname(raw: string): FieldValidation<string> {
  const nickname = raw.trim()

  if (!nickname) {
    return { ok: false, message: '请输入昵称' }
  }

  if (graphemeLength(nickname) > NICKNAME_MAX_GRAPHEMES) {
    return { ok: false, message: `昵称最多 ${NICKNAME_MAX_GRAPHEMES} 个字符` }
  }

  return { ok: true, value: nickname }
}

/**
 * 校验出生日期输入。
 *
 * 空字符串视为“清空”，返回 `null`（服务端接受 `birthDate: null`）。
 */
export function validateBirthDate(
  raw: string,
  now: Date = new Date()
): FieldValidation<string | null> {
  const value = raw.trim()

  if (!value) {
    return { ok: true, value: null }
  }

  const parsed = parseCalendarDate(value)
  if (!parsed) {
    return { ok: false, message: '出生日期必须是有效的 YYYY-MM-DD 日期' }
  }

  if (toDateString(parsed) > toDateString(todayInChina(now))) {
    return { ok: false, message: '出生日期不能晚于今天' }
  }

  return { ok: true, value: toDateString(parsed) }
}

/**
 * 按出生日期计算年龄（周岁）。年龄不落库、不单独保存，每次由日期推导。
 *
 * 无法解析、晚于今天或超出合理范围时返回 null。
 */
export function calculateAge(
  birthDate: string | null | undefined,
  now: Date = new Date()
): number | null {
  if (!birthDate) {
    return null
  }

  const birth = parseCalendarDate(birthDate.trim())
  if (!birth) {
    return null
  }

  const today = todayInChina(now)
  let age = today.year - birth.year

  const hasHadBirthday =
    today.month > birth.month || (today.month === birth.month && today.day >= birth.day)

  if (!hasHadBirthday) {
    age -= 1
  }

  if (age < 0 || age > MAX_AGE) {
    return null
  }

  return age
}

/** 展示用的出生日期；未填写时给出明确占位，避免误以为加载失败 */
export function formatBirthDate(birthDate: string | null | undefined): string {
  return birthDate && birthDate.trim() ? birthDate : '未填写'
}

export function formatAge(age: number | null): string {
  return age === null ? '未填写' : `${age} 岁`
}
