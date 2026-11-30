import assert from 'node:assert/strict'
import test from 'node:test'

import { decideGroupAction, decideRootView } from '../src/auth/auth-routing'
import { resetAuthStore, useAuthStore } from '../src/auth/auth-store'

test('initializing：根视图显示启动页，两个分组都不渲染（不闪烁）', () => {
  resetAuthStore()
  assert.equal(decideRootView('initializing'), 'splash')
  assert.equal(decideGroupAction('initializing', 'auth'), 'hold')
  assert.equal(decideGroupAction('initializing', 'app'), 'hold')
})

test('authenticated：进入应用导航，已登录分组渲染', () => {
  resetAuthStore()
  useAuthStore.getState().setAuthenticated({ id: '1', username: 'alice', nickname: 'Alice' })

  assert.equal(decideRootView('authenticated'), 'navigation')
  assert.equal(decideGroupAction('authenticated', 'app'), 'render')
})

test('authenticated 访问登录分组：重定向首页', () => {
  assert.equal(decideGroupAction('authenticated', 'auth'), 'redirect-home')
})

test('unauthenticated：登录分组渲染，应用分组重定向登录页', () => {
  resetAuthStore()
  useAuthStore.getState().setUnauthenticated()

  assert.equal(decideRootView('unauthenticated'), 'navigation')
  assert.equal(decideGroupAction('unauthenticated', 'auth'), 'render')
  assert.equal(decideGroupAction('unauthenticated', 'app'), 'redirect-login')
})

test('unavailable：根视图显示服务不可用页，不进入导航树', () => {
  resetAuthStore()
  useAuthStore.getState().setUnavailable('网络连接失败')

  assert.equal(decideRootView('unavailable'), 'unavailable')
  assert.equal(decideGroupAction('unavailable', 'auth'), 'hold')
  assert.equal(decideGroupAction('unavailable', 'app'), 'hold')
})

test('Session 失效：从已登录切到未登录后，应用分组改为重定向登录页', () => {
  resetAuthStore()
  useAuthStore.getState().setAuthenticated({ id: '1', username: 'alice', nickname: 'Alice' })
  assert.equal(decideGroupAction(useAuthStore.getState().status, 'app'), 'render')

  // API Client 的 onAuthCleared 会走到这里
  useAuthStore.getState().setUnauthenticated()

  assert.equal(decideGroupAction(useAuthStore.getState().status, 'app'), 'redirect-login')
  assert.equal(useAuthStore.getState().user, null)
})

test('unavailable 手动恢复：setInitializing 后回到启动页，恢复成功进入应用', () => {
  resetAuthStore()
  useAuthStore.getState().setUnavailable('请求超时')
  assert.equal(decideRootView(useAuthStore.getState().status), 'unavailable')

  useAuthStore.getState().setInitializing()
  assert.equal(decideRootView(useAuthStore.getState().status), 'splash')

  useAuthStore.getState().setAuthenticated({ id: '1', username: 'alice', nickname: 'Alice' })
  assert.equal(decideRootView(useAuthStore.getState().status), 'navigation')
})
