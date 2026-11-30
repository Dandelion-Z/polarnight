import test from 'node:test'
import assert from 'node:assert/strict'

import {
  formatBadgeCount,
  getFriendDisplayName,
  getGroupLetter,
  groupContacts
} from '../dist/esm/index.js'

test('formatBadgeCount 按下限截断并支持自定义上限', () => {
  assert.equal(formatBadgeCount(0), '0')
  assert.equal(formatBadgeCount(5), '5')
  assert.equal(formatBadgeCount(99), '99')
  assert.equal(formatBadgeCount(100), '99+')
  assert.equal(formatBadgeCount(1000, 9), '9+')
  assert.equal(formatBadgeCount(Number.NaN), '0')
  assert.equal(formatBadgeCount(5, 0), '5')
})

test('getFriendDisplayName 优先备注，空白备注回退昵称', () => {
  assert.equal(getFriendDisplayName({ nickname: 'Alice' }), 'Alice')
  assert.equal(getFriendDisplayName({ nickname: 'Alice', remark: null }), 'Alice')
  assert.equal(getFriendDisplayName({ nickname: 'Alice', remark: '  ' }), 'Alice')
  assert.equal(getFriendDisplayName({ nickname: 'Alice', remark: '  老板  ' }), '老板')
})

test('getGroupLetter 覆盖英文、拼音、符号与空名称', () => {
  assert.equal(getGroupLetter('Alice'), 'A')
  assert.equal(getGroupLetter('alice'), 'A')
  assert.equal(getGroupLetter('张三'), 'Z')
  assert.equal(getGroupLetter('阿宝'), 'A')
  assert.equal(getGroupLetter('八'), 'B')
  assert.equal(getGroupLetter('123'), '#')
  assert.equal(getGroupLetter(''), '#')
  assert.equal(getGroupLetter('   '), '#')
})

test('groupContacts 按字母分组排序，并把 # 放在最后', () => {
  const friends = [
    { name: '张三' },
    { name: 'Alice' },
    { name: '123' },
    { name: 'bob' },
    { name: '阿宝' }
  ]

  const groups = groupContacts(friends, (friend) => friend.name)

  assert.deepEqual(
    groups.map((group) => group.letter),
    ['A', 'B', 'Z', '#']
  )
  assert.deepEqual(
    [...(groups[0]?.items.map((friend) => friend.name) ?? [])].sort(),
    ['Alice', '阿宝'].sort()
  )
  assert.deepEqual(
    groups[3]?.items.map((friend) => friend.name),
    ['123']
  )
})

test('groupContacts 不修改传入数组的顺序', () => {
  const friends = [{ name: '张三' }, { name: 'Alice' }]
  const snapshot = [...friends]

  groupContacts(friends, (friend) => friend.name)

  assert.deepEqual(friends, snapshot)
})
