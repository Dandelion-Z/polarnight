import assert from 'node:assert/strict'
import test from 'node:test'
import { ApiError } from '@polarnight/api-client'

import {
  createSubmitController,
  describeAuthError,
  togglePasswordVisibility,
  validateLoginForm,
  validateRegisterForm
} from '../src/auth/form'

test('登录校验：用户名会 trim 并转小写', () => {
  const result = validateLoginForm({ username: '  Alice_01 ', password: 'secret-123' })
  assert.equal(result.ok, true)
  assert.deepEqual(result.ok && result.values, { username: 'alice_01', password: 'secret-123' })
})

test('登录校验：缺少用户名 / 密码时给出字段级错误', () => {
  const result = validateLoginForm({ username: '  ', password: '' })
  assert.equal(result.ok, false)
  if (!result.ok) {
    assert.equal(result.errors.username, '请输入用户名')
    assert.equal(result.errors.password, '请输入密码')
  }
})

test('登录校验：用户名长度与字符集限制', () => {
  const short = validateLoginForm({ username: 'ab', password: 'secret-123' })
  assert.equal(short.ok, false)
  assert.match(short.ok === false ? (short.errors.username ?? '') : '', /3～20/)

  const invalidChars = validateLoginForm({ username: 'alice!', password: 'secret-123' })
  assert.equal(invalidChars.ok, false)
  assert.match(invalidChars.ok === false ? (invalidChars.errors.username ?? '') : '', /只能包含/)

  const tooLong = validateLoginForm({ username: 'a'.repeat(21), password: 'secret-123' })
  assert.equal(tooLong.ok, false)
})

test('登录校验：密码长度边界（7 位失败，8 位通过，128 位通过，129 位失败）', () => {
  assert.equal(validateLoginForm({ username: 'alice', password: 'a'.repeat(7) }).ok, false)
  assert.equal(validateLoginForm({ username: 'alice', password: 'a'.repeat(8) }).ok, true)
  assert.equal(validateLoginForm({ username: 'alice', password: 'a'.repeat(128) }).ok, true)
  assert.equal(validateLoginForm({ username: 'alice', password: 'a'.repeat(129) }).ok, false)
})

test('登录校验：密码不 trim（前后空格属于密码本身）', () => {
  const result = validateLoginForm({ username: 'alice', password: ' pass word ' })
  assert.equal(result.ok, true)
  assert.equal(result.ok && result.values.password, ' pass word ')
})

test('注册校验：成功时返回服务端需要的字段', () => {
  const result = validateRegisterForm({
    username: 'Bob_2025',
    password: 'secret-123',
    nickname: '  极夜  '
  })
  assert.equal(result.ok, true)
  assert.deepEqual(result.ok && result.values, {
    username: 'bob_2025',
    password: 'secret-123',
    nickname: '极夜'
  })
})

test('注册校验：昵称必填、长度按字素计算', () => {
  const empty = validateRegisterForm({ username: 'bob', password: 'secret-123', nickname: '   ' })
  assert.equal(empty.ok, false)
  assert.equal(empty.ok === false ? empty.errors.nickname : '', '请输入昵称')

  const emoji = '👨‍👩‍👧‍👦'
  const fifty = emoji.repeat(50)
  assert.equal(
    validateRegisterForm({ username: 'bob', password: 'secret-123', nickname: fifty }).ok,
    true
  )
  assert.equal(
    validateRegisterForm({ username: 'bob', password: 'secret-123', nickname: emoji.repeat(51) })
      .ok,
    false
  )
})

test('注册校验：同时汇报多个字段错误', () => {
  const result = validateRegisterForm({ username: '!', password: '1', nickname: '' })
  assert.equal(result.ok, false)
  if (!result.ok) {
    assert.ok(result.errors.username)
    assert.ok(result.errors.password)
    assert.ok(result.errors.nickname)
  }
})

test('错误文案：401 统一为账号或密码错误（不泄露服务端细节）', () => {
  assert.equal(describeAuthError(new ApiError(401, '用户名或密码错误')), '用户名或密码错误')
  assert.equal(
    describeAuthError(
      new ApiError(401, '登录状态已失效，请重新登录', undefined, 'SESSION_REVOKED')
    ),
    '用户名或密码错误'
  )
})

test('错误文案：409 用户名冲突、429 限流、5xx 与网络错误', () => {
  assert.match(describeAuthError(new ApiError(409, '用户名已被使用')), /已被占用/)
  assert.match(describeAuthError(new ApiError(429, 'too many')), /过于频繁/)
  assert.match(describeAuthError(new ApiError(503, 'boom')), /服务器暂时不可用/)
  assert.match(describeAuthError(new ApiError(0, '网络连接失败')), /无法连接服务器/)
})

test('错误文案：未知异常兜底，不回显原始堆栈', () => {
  assert.equal(describeAuthError(new Error('boom')), 'boom')
  assert.equal(describeAuthError('weird'), '操作失败，请稍后重试')
})

test('密码可见性切换是纯函数', () => {
  assert.equal(togglePasswordVisibility(false), true)
  assert.equal(togglePasswordVisibility(true), false)
})

test('提交防重：连续点击只执行一次任务', async () => {
  const guard = createSubmitController()
  let runs = 0
  let release: (() => void) | null = null

  const task = () =>
    new Promise<void>((resolve) => {
      runs += 1
      release = resolve
    })

  const first = guard.submit(task)
  const second = guard.submit(task)

  assert.equal(guard.submitting, true)
  assert.equal(await second, false)

  release?.()
  assert.equal(await first, true)
  assert.equal(runs, 1)
  assert.equal(guard.submitting, false)
})

test('提交防重：任务抛错后仍可再次提交', async () => {
  const guard = createSubmitController()

  await assert.rejects(() =>
    guard.submit(async () => {
      throw new Error('network down')
    })
  )
  assert.equal(guard.submitting, false)

  let ran = false
  assert.equal(
    await guard.submit(async () => {
      ran = true
    }),
    true
  )
  assert.equal(ran, true)
})
