import assert from 'node:assert/strict'
import test from 'node:test'

import {
  calculateAge,
  formatAge,
  formatBirthDate,
  validateBirthDate,
  validateNickname
} from '../src/profile/validation'

// 2026-03-15T04:00:00Z = 中国时区 2026-03-15 12:00
const NOW = new Date('2026-03-15T04:00:00.000Z')

test('昵称：trim 后 1～50 个字素', () => {
  assert.deepEqual(validateNickname('  Alice  '), { ok: true, value: 'Alice' })
  assert.deepEqual(validateNickname(''), { ok: false, message: '请输入昵称' })
  assert.deepEqual(validateNickname('   '), { ok: false, message: '请输入昵称' })

  const max = 'a'.repeat(50)
  assert.deepEqual(validateNickname(max), { ok: true, value: max })
  assert.deepEqual(validateNickname('a'.repeat(51)), {
    ok: false,
    message: '昵称最多 50 个字符'
  })
})

test('昵称：按字素计数，家庭 emoji 算 1 个字符', () => {
  const family = '👨‍👩‍👧‍👦'
  assert.equal(validateNickname(family.repeat(50)).ok, true)
  assert.equal(validateNickname(family.repeat(51)).ok, false)
})

test('出生日期：空字符串表示清空', () => {
  assert.deepEqual(validateBirthDate('', NOW), { ok: true, value: null })
  assert.deepEqual(validateBirthDate('   ', NOW), { ok: true, value: null })
})

test('出生日期：必须是 YYYY-MM-DD 且是真实日历日期', () => {
  assert.deepEqual(validateBirthDate('2000-02-29', NOW), { ok: true, value: '2000-02-29' })
  assert.deepEqual(validateBirthDate(' 1995-07-01 ', NOW), { ok: true, value: '1995-07-01' })

  for (const invalid of [
    '2000/02/29',
    '2000-2-9',
    '1995-13-01',
    '1995-00-10',
    '1995-04-31',
    '1900-02-29',
    '1899-12-31',
    'abcd-ef-gh'
  ]) {
    const result = validateBirthDate(invalid, NOW)
    assert.equal(result.ok, false, invalid)
    if (!result.ok) {
      assert.equal(result.message, '出生日期必须是有效的 YYYY-MM-DD 日期')
    }
  }
})

test('出生日期：不能晚于今天（中国时区）', () => {
  assert.deepEqual(validateBirthDate('2026-03-15', NOW), { ok: true, value: '2026-03-15' })

  const future = validateBirthDate('2026-03-16', NOW)
  assert.equal(future.ok, false)
  if (!future.ok) {
    assert.equal(future.message, '出生日期不能晚于今天')
  }
})

test('年龄：按出生日期实时计算，不单独保存', () => {
  assert.equal(calculateAge('2000-03-15', NOW), 26)
  assert.equal(calculateAge('2000-03-16', NOW), 25)
  assert.equal(calculateAge('2000-03-14', NOW), 26)
  assert.equal(calculateAge('2026-03-15', NOW), 0)
})

test('年龄：闰日出生的人按 2 月 28 日之后才满岁', () => {
  assert.equal(calculateAge('2000-02-29', new Date('2026-02-28T04:00:00.000Z')), 25)
  assert.equal(calculateAge('2000-02-29', new Date('2026-03-01T04:00:00.000Z')), 26)
})

test('年龄：无效 / 未来 / 缺失日期返回 null', () => {
  assert.equal(calculateAge(null, NOW), null)
  assert.equal(calculateAge(undefined, NOW), null)
  assert.equal(calculateAge('', NOW), null)
  assert.equal(calculateAge('not-a-date', NOW), null)
  assert.equal(calculateAge('2027-01-01', NOW), null)
})

test('展示格式：未填写时给出占位文案', () => {
  assert.equal(formatBirthDate(null), '未填写')
  assert.equal(formatBirthDate('1995-07-01'), '1995-07-01')
  assert.equal(formatAge(null), '未填写')
  assert.equal(formatAge(26), '26 岁')
})
