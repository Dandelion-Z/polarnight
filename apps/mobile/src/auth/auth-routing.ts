import type { AuthStatus } from './auth-store'

/**
 * 认证路由决策（纯函数）。
 *
 * 把「状态 → 该渲染什么」从组件里抽出来，避免 UI 里散落 if/else，
 * 也方便在没有渲染器的环境里做单元测试。
 */

/** 根布局应该渲染的三种视图 */
export type RootView = 'splash' | 'unavailable' | 'navigation'

export function decideRootView(status: AuthStatus): RootView {
  switch (status) {
    case 'initializing':
      return 'splash'
    case 'unavailable':
      return 'unavailable'
    default:
      return 'navigation'
  }
}

export type RouteGroup = 'auth' | 'app'

/**
 * - `render`：正常渲染该分组
 * - `redirect-login`：跳到登录页
 * - `redirect-home`：跳到应用首页
 * - `hold`：状态尚未确定，先不渲染该分组（根视图已在显示启动页 / 不可用页）
 */
export type GroupAction = 'render' | 'redirect-login' | 'redirect-home' | 'hold'

export function decideGroupAction(status: AuthStatus, group: RouteGroup): GroupAction {
  if (group === 'auth') {
    if (status === 'authenticated') {
      return 'redirect-home'
    }
    if (status === 'unauthenticated') {
      return 'render'
    }
    return 'hold'
  }

  // group === 'app'
  if (status === 'authenticated') {
    return 'render'
  }
  if (status === 'unauthenticated') {
    return 'redirect-login'
  }
  return 'hold'
}
