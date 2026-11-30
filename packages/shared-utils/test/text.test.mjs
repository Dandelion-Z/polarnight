import test from 'node:test'
import assert from 'node:assert/strict'

import { graphemeLength, normalizeNickname } from '../dist/esm/index.js'

test('graphemeLength 按用户可见字符计数', () => {
  assert.equal(graphemeLength('abc'), 3)
  assert.equal(graphemeLength(''), 0)
  assert.equal(graphemeLength('你好'), 2)
  // 单个 Emoji
  assert.equal(graphemeLength('😀'), 1)
  // ZWJ 组合的家庭 Emoji 在用户看来是一个字符
  assert.equal(graphemeLength('👨‍👩‍👧‍👦'), 1)
  // 组合附加符号
  assert.equal(graphemeLength('e\u0301'), 1)
})

test('normalizeNickname 去空白并校验长度', () => {
  assert.deepEqual(normalizeNickname('  bob  '), { ok: true, value: 'bob' })
  assert.deepEqual(normalizeNickname('张三'), { ok: true, value: '张三' })

  assert.deepEqual(normalizeNickname('   '), {
    ok: false,
    message: 'nickname 长度必须为 1～50 个字符'
  })
  assert.deepEqual(normalizeNickname('a'.repeat(51)), {
    ok: false,
    message: 'nickname 长度必须为 1～50 个字符'
  })
})

test('normalizeNickname 恰好 50 个字符时通过', () => {
  const value = 'a'.repeat(50)
  assert.deepEqual(normalizeNickname(value), { ok: true, value })
})

test('normalizeNickname 保持服务端原有长度口径（UTF-16 单元）', () => {
  // 25 个 Emoji：UTF-16 长度是 50，正好落在 1～50 的边界内
  const emoji = '😀'.repeat(25)
  assert.equal(emoji.length, 50)
  assert.deepEqual(normalizeNickname(emoji), { ok: true, value: emoji })

  // 26 个 Emoji 的 UTF-16 长度是 52，按现有服务端规则属于超长
  assert.equal(normalizeNickname('😀'.repeat(26)).ok, false)
})
