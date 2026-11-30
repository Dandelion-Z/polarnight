import test from 'node:test'
import assert from 'node:assert/strict'

import { graphemeLength } from '../dist/esm/index.js'

// 这些用例覆盖 unicode-segmenter 替换 Intl.Segmenter 后必须保持一致的行为，
// 同时也是移动端（Hermes 无 Intl.Segmenter）依赖的核心能力。

test('graphemeLength 处理基础文本', () => {
  assert.equal(graphemeLength(''), 0)
  assert.equal(graphemeLength('abc'), 3)
  assert.equal(graphemeLength('你好'), 2)
})

test('graphemeLength 把单个 Emoji 计为一个字符', () => {
  assert.equal(graphemeLength('😀'), 1)
  assert.equal(graphemeLength('😀😀😀'), 3)
})

test('graphemeLength 把 ZWJ 组合 Emoji 计为一个字符', () => {
  // 家庭 Emoji：4 个人 + 3 个 ZWJ 连接符
  assert.equal(graphemeLength('👨‍👩‍👧‍👦'), 1)
  // 职业 Emoji：人物 + ZWJ + 工具
  assert.equal(graphemeLength('👩‍💻'), 1)
})

test('graphemeLength 处理肤色修饰符', () => {
  assert.equal(graphemeLength('👍🏽'), 1)
  assert.equal(graphemeLength('👍🏽👍'), 2)
})

test('graphemeLength 把国旗 Emoji 计为一个字符', () => {
  // 两个区域指示符组成的国旗
  assert.equal(graphemeLength('🇨🇳'), 1)
  assert.equal(graphemeLength('🇨🇳🇯🇵'), 2)
})

test('graphemeLength 处理组合附加符号与变体选择符', () => {
  // e + 组合重音
  assert.equal(graphemeLength('e\u0301'), 1)
  // 带变体选择符的字符
  assert.equal(graphemeLength('❤\uFE0F'), 1)
})
