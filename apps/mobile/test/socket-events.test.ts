import assert from 'node:assert/strict'
import test from 'node:test'

import {
  isTerminalSocketStatus,
  reduceSocketStatus,
  type SocketStatus
} from '../src/socket/socket-events'

test('初始状态机：connect-start → connected', () => {
  assert.equal(reduceSocketStatus('idle', { type: 'connect-start' }), 'connecting')
  assert.equal(reduceSocketStatus('connecting', { type: 'connect' }), 'connected')
})

test('连接中断：connected → reconnecting，不影响其他状态', () => {
  assert.equal(reduceSocketStatus('connected', { type: 'disconnect' }), 'reconnecting')
  assert.equal(reduceSocketStatus('reconnecting', { type: 'disconnect' }), 'reconnecting')
  assert.equal(reduceSocketStatus('idle', { type: 'disconnect' }), 'idle')
})

test('Token 到期：进入 reconnecting，等待刷新重连', () => {
  assert.equal(reduceSocketStatus('connected', { type: 'token-expired' }), 'reconnecting')
})

test('replaced / revoked 是终态，普通事件不能改变', () => {
  assert.equal(reduceSocketStatus('connected', { type: 'replaced' }), 'replaced')
  assert.equal(reduceSocketStatus('connected', { type: 'revoked' }), 'revoked')

  for (const event of [
    { type: 'connect-start' },
    { type: 'connect' },
    { type: 'disconnect' },
    { type: 'token-expired' },
    { type: 'error' }
  ] as const) {
    assert.equal(reduceSocketStatus('replaced', event), 'replaced')
    assert.equal(reduceSocketStatus('revoked', event), 'revoked')
  }
})

test('reset 可以从任何状态回到 idle（登出 / 重新登录）', () => {
  const states: SocketStatus[] = [
    'idle',
    'connecting',
    'connected',
    'reconnecting',
    'replaced',
    'revoked',
    'error'
  ]
  for (const state of states) {
    assert.equal(reduceSocketStatus(state, { type: 'reset' }), 'idle')
  }
})

test('error 状态可以被重新连接覆盖，且不会被普通断开事件改写', () => {
  assert.equal(reduceSocketStatus('error', { type: 'connect-start' }), 'connecting')
  assert.equal(reduceSocketStatus('error', { type: 'disconnect' }), 'error')
})

test('isTerminalSocketStatus 只对 replaced / revoked 为真', () => {
  assert.equal(isTerminalSocketStatus('replaced'), true)
  assert.equal(isTerminalSocketStatus('revoked'), true)
  assert.equal(isTerminalSocketStatus('error'), false)
  assert.equal(isTerminalSocketStatus('idle'), false)
})
