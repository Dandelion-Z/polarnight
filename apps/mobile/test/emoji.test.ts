import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { EMOJI_OPTIONS, insertEmoji } from '../src/messages/emoji'

describe('insertEmoji', () => {
  it('在光标位置插入', () => {
    const result = insertEmoji('你好世界', '😀', { start: 2, end: 2 }, 2000)
    assert.ok(result.ok)
    assert.equal(result.value.text, '你好😀世界')
    assert.equal(result.value.caret, 4)
  })

  it('替换选中文本', () => {
    const result = insertEmoji('你好世界', '🎉', { start: 1, end: 3 }, 2000)
    assert.ok(result.ok)
    assert.equal(result.value.text, '你🎉界')
    assert.equal(result.value.caret, 3)
  })

  it('插入到末尾', () => {
    const result = insertEmoji('abc', '🚀', { start: 3, end: 3 }, 2000)
    assert.ok(result.ok)
    assert.equal(result.value.text, 'abc🚀')
  })

  it('超过最大长度时拒绝而不是静默截断', () => {
    const result = insertEmoji('😀😀', '😀', { start: 4, end: 4 }, 4)
    assert.equal(result.ok, false)
    assert.equal(!result.ok && result.reason, 'too-long')
  })

  it('非法选区被钳制到合法范围', () => {
    const result = insertEmoji('abc', '👍', { start: -5, end: 99 }, 2000)
    assert.ok(result.ok)
    assert.equal(result.value.text, '👍')
  })

  it('空输入可直接插入表情', () => {
    const result = insertEmoji('', '❤️', { start: 0, end: 0 }, 2000)
    assert.ok(result.ok)
    assert.equal(result.value.text, '❤️')
  })
})

describe('EMOJI_OPTIONS', () => {
  it('与桌面端保持一致（48 个且无重复）', () => {
    assert.equal(EMOJI_OPTIONS.length, 48)
    assert.equal(new Set(EMOJI_OPTIONS).size, 48)
  })
})
