import assert from 'node:assert/strict'
import test from 'node:test'

import {
  MAX_FRIEND_REMARK_LENGTH,
  UID_PATTERN,
  describeRequestStatus,
  formatFriendTime,
  validateFriendRemark,
  validateUidInput
} from '../src/friends/friend-validation'

test('UID 必须是纯数字且不能以 0 开头', () => {
  assert.equal(UID_PATTERN.test('12345'), true)
  assert.equal(UID_PATTERN.test('1234'), false)
  assert.equal(UID_PATTERN.test('012345'), false)
  assert.equal(UID_PATTERN.test('1234567890123456789'), true)
  assert.equal(UID_PATTERN.test('12345678901234567890'), false)
})

test('UID 输入会 trim 并给出针对性错误', () => {
  assert.deepEqual(validateUidInput('  10086 '), { ok: true, value: '10086' })

  const empty = validateUidInput('   ')
  assert.equal(empty.ok, false)
  assert.match(empty.ok === false ? empty.message : '', /请输入/)

  const notNumber = validateUidInput('12ab')
  assert.equal(notNumber.ok, false)
  assert.match(notNumber.ok === false ? notNumber.message : '', /只能是数字/)

  const badFormat = validateUidInput('0123')
  assert.equal(badFormat.ok, false)
  assert.match(badFormat.ok === false ? badFormat.message : '', /5 至 19 位/)
})

test('备注留空等价于清空', () => {
  assert.deepEqual(validateFriendRemark('   '), { ok: true, value: null })
  assert.deepEqual(validateFriendRemark(''), { ok: true, value: null })
  assert.deepEqual(validateFriendRemark(' 老王 '), { ok: true, value: '老王' })
})

test('备注按字素簇限制 50 个字符', () => {
  const justFit = '😀'.repeat(MAX_FRIEND_REMARK_LENGTH)
  assert.deepEqual(validateFriendRemark(justFit), { ok: true, value: justFit })

  const tooLong = '😀'.repeat(MAX_FRIEND_REMARK_LENGTH + 1)
  const result = validateFriendRemark(tooLong)
  assert.equal(result.ok, false)
  assert.match(result.ok === false ? result.message : '', /最多 50 个字符/)
})

test('申请状态文案覆盖四种状态', () => {
  assert.equal(describeRequestStatus('pending'), '等待处理')
  assert.equal(describeRequestStatus('accepted'), '已同意')
  assert.equal(describeRequestStatus('rejected'), '已拒绝')
  assert.equal(describeRequestStatus('expired'), '已过期')
})

test('时间格式化只保留到分钟，非法输入返回空串', () => {
  assert.equal(formatFriendTime('2026-11-30T08:05:09.123Z'), '2026-11-30 08:05')
  assert.equal(formatFriendTime(null), '')
  assert.equal(formatFriendTime('not-a-date'), '')
})
