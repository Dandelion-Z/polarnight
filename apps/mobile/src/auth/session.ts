import { ApiError, isTerminalRefreshError } from '@polarnight/api-client'
import type { AuthApi } from '@polarnight/api-client'
import type { AuthUser, DeviceInfo, RegisterRequest } from '@polarnight/shared-types'

import { useAuthStore } from './auth-store'
import type { AuthStatus } from './auth-store'

/**
 * 认证编排：登录、注册、登出、启动恢复。
 *
 * 这里刻意不 import 任何 Expo / React 相关模块，也不 import Provider，
 * 依赖通过参数注入，方便单元测试；真实接线在 `session-instance.ts`。
 *
 * 依赖方向：auth-store ← auth-session ← auth-provider，
 * api-client 只通过工厂函数拿实例，不会反向 import 认证层，因此没有循环依赖。
 */
export type AuthClient = {
  auth: Pick<AuthApi, 'login' | 'register' | 'logout' | 'refresh'>
}

export type AuthSessionDeps = {
  /** 获取已配置好的 API Client；未配置 baseURL 时应抛错（此时视为暂时不可用） */
  getClient: () => AuthClient
  /** 获取本机稳定设备信息 */
  getDeviceInfo: () => Promise<DeviceInfo>
  /** 读取本地 Refresh Token；没有则返回 null */
  getRefreshToken: () => Promise<string | null>
}

export type AuthSession = {
  restore: () => Promise<AuthStatus>
  login: (username: string, password: string) => Promise<AuthUser>
  register: (input: RegisterRequest) => Promise<void>
  logout: () => Promise<void>
  /** 供 API Client 的 onAuthCleared 回调使用 */
  handleAuthCleared: () => void
}

function describeError(error: unknown): string {
  if (error instanceof ApiError) {
    return error.message
  }
  if (error instanceof Error && error.message) {
    return error.message
  }
  return '暂无法连接服务器'
}

/**
 * 判断错误是否代表“登录态确定失效”。
 *
 * 只有明确的服务端判定（401 / 幂等冲突 409）才算失效；
 * 网络错误、超时、429、5xx 都只表示“这次恢复没成功”，必须保留凭证。
 */
function isSessionInvalid(error: unknown): boolean {
  if (!(error instanceof ApiError)) {
    return false
  }
  return isTerminalRefreshError(error)
}

export function createAuthSession(deps: AuthSessionDeps): AuthSession {
  /** 并发恢复共享同一个 Promise；结束后清空，允许显式重试 */
  let restorePromise: Promise<AuthStatus> | null = null

  async function runRestore(): Promise<AuthStatus> {
    const store = useAuthStore.getState()
    store.setInitializing()

    let refreshToken: string | null
    try {
      refreshToken = await deps.getRefreshToken()
    } catch {
      // 本地凭证读取失败（例如 Keychain 被锁）：不能删除凭证，也不能判定登出
      store.setUnavailable('无法读取本地登录状态')
      return 'unavailable'
    }

    if (!refreshToken) {
      store.setUnauthenticated()
      return 'unauthenticated'
    }

    let client: AuthClient
    try {
      client = deps.getClient()
    } catch (error) {
      store.setUnavailable(describeError(error))
      return 'unavailable'
    }

    try {
      // 复用 API Client：拦截器会在缺少 Access Token 时自动用 Refresh Token 换取，
      // 这里不需要重复实现刷新逻辑。
      const result = await client.auth.refresh()

      // 只保存认证身份；个人资料由 TanStack Query 单独维护（/api/profile/me），
      // 避免同一份服务端数据在 Store 与查询缓存里各存一份。
      store.setAuthenticated(result.user)

      return 'authenticated'
    } catch (error) {
      if (isSessionInvalid(error)) {
        // API Client 已经清理了本地凭证并回调 onAuthCleared，这里只同步状态
        store.setUnauthenticated()
        return 'unauthenticated'
      }
      store.setUnavailable(describeError(error))
      return 'unavailable'
    }
  }

  function restore(): Promise<AuthStatus> {
    if (!restorePromise) {
      restorePromise = runRestore().finally(() => {
        restorePromise = null
      })
    }
    return restorePromise
  }

  async function login(username: string, password: string): Promise<AuthUser> {
    const device = await deps.getDeviceInfo()
    // 移动端始终持久化 Refresh Token（autoLogin 固定 true）
    const result = await deps.getClient().auth.login({
      username,
      password,
      autoLogin: true,
      device
    })
    useAuthStore.getState().setAuthenticated(result.user)
    return result.user
  }

  async function register(input: RegisterRequest): Promise<void> {
    await deps.getClient().auth.register(input)
  }

  async function logout(): Promise<void> {
    try {
      await deps.getClient().auth.logout()
    } catch {
      // 服务端不可达时仍然要清掉本地状态，否则用户会被卡在已登录界面
    } finally {
      useAuthStore.getState().setUnauthenticated()
    }
  }

  function handleAuthCleared(): void {
    useAuthStore.getState().setUnauthenticated()
  }

  return { restore, login, register, logout, handleAuthCleared }
}
