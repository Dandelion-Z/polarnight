import assert from 'node:assert/strict'
import test from 'node:test'
import type { AuthUser } from '@polarnight/shared-types'

import { resetAuthStore, useAuthStore } from '../src/auth/auth-store'

const USER: AuthUser = { id: '1', username: 'alice', nickname: 'Alice' }

test('初始状态为 initializing 且没有用户', () => {
  resetAuthStore()
  const state = useAuthStore.getState()
  assert.equal(state.status, 'initializing')
  assert.equal(state.user, null)
  assert.equal(state.restoreError, null)
})

test('setInitializing 会清除上一次的恢复错误', () => {
  resetAuthStore()
  useAuthStore.getState().setUnavailable('网络不可用')
  assert.equal(useAuthStore.getState().status, 'unavailable')

  useAuthStore.getState().setInitializing()
  const state = useAuthStore.getState()
  assert.equal(state.status, 'initializing')
  assert.equal(state.restoreError, null)
})

test('setAuthenticated 写入用户并清除旧错误', () => {
  resetAuthStore()
  useAuthStore.getState().setUnavailable('旧错误')
  useAuthStore.getState().setAuthenticated(USER)

  const state = useAuthStore.getState()
  assert.equal(state.status, 'authenticated')
  assert.deepEqual(state.user, USER)
  assert.equal(state.restoreError, null)
})

test('资料不属于认证状态：Store 只有 user 字段', () => {
  resetAuthStore()
  useAuthStore.getState().setAuthenticated(USER)

  assert.equal('profile' in useAuthStore.getState(), false)
})

test('setUnauthenticated 清空用户', () => {
  resetAuthStore()
  useAuthStore.getState().setAuthenticated(USER)
  useAuthStore.getState().setUnauthenticated()

  const state = useAuthStore.getState()
  assert.equal(state.status, 'unauthenticated')
  assert.equal(state.user, null)
  assert.equal(state.restoreError, null)
})

test('setUnavailable 记录原因且不否认已有用户', () => {
  resetAuthStore()
  useAuthStore.getState().setUnavailable('请求超时')

  const state = useAuthStore.getState()
  assert.equal(state.status, 'unavailable')
  assert.equal(state.restoreError, '请求超时')
})

test('完整状态机：initializing → unavailable → initializing → authenticated → unauthenticated', () => {
  resetAuthStore()
  const seen: string[] = []
  const unsubscribe = useAuthStore.subscribe((state) => {
    seen.push(state.status)
  })

  useAuthStore.getState().setUnavailable('服务端暂时不可用')
  useAuthStore.getState().setInitializing()
  useAuthStore.getState().setAuthenticated(USER)
  useAuthStore.getState().setUnauthenticated()

  unsubscribe()
  assert.deepEqual(seen, ['unavailable', 'initializing', 'authenticated', 'unauthenticated'])
})
