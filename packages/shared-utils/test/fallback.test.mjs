import test from 'node:test'
import assert from 'node:assert/strict'

// 模拟 Hermes 这类没有 Intl.Collator 的运行时：必须在 import 之前移除，
// 让模块内部的懒加载 Collator 探测走到降级分支。
const hadCollator = Object.prototype.hasOwnProperty.call(Intl, 'Collator')
const originalCollator = Intl.Collator
// @ts-expect-error 故意删除，模拟移动端运行时
delete Intl.Collator

const { getGroupLetter, groupContacts } = await import('../dist/esm/index.js')

test('没有 Intl.Collator 时 getGroupLetter 不抛异常', () => {
  assert.equal(getGroupLetter('张三'), '#')
  assert.equal(getGroupLetter('阿宝'), '#')
  // 英文、数字、符号不依赖 Collator，分组保持不变
  assert.equal(getGroupLetter('Alice'), 'A')
  assert.equal(getGroupLetter('alice'), 'A')
  assert.equal(getGroupLetter('123'), '#')
  assert.equal(getGroupLetter(''), '#')
})

test('没有 Intl.Collator 时 groupContacts 仍能分组排序', () => {
  const groups = groupContacts([{ name: '张三' }, { name: 'Bob' }], (item) => item.name)

  assert.deepEqual(
    groups.map((group) => group.letter),
    ['B', '#']
  )
  assert.deepEqual(
    groups.map((group) => group.items.map((item) => item.name)),
    [['Bob'], ['张三']]
  )
})

test.after(() => {
  if (hadCollator) {
    Intl.Collator = originalCollator
  } else {
    delete Intl.Collator
  }
})
