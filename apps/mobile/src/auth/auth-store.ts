import { create } from 'zustand'
import type { AuthUser } from '@polarnight/shared-types'

/**
 * 移动端认证状态（Zustand）。
 *
 * 只保存“当前是谁”这一层状态，不包含任何 API 调用：
 * 编排逻辑在 `auth/session.ts`，Provider 在 `providers/auth-provider.tsx`。
 * 这样 Store ← Session ← Provider 单向依赖，不会形成循环。
 *
 * 状态说明：
 * - `initializing`：应用启动、正在恢复登录态（或正在重试恢复）；
 * - `authenticated`：已登录，`user` 非空；
 * - `unauthenticated`：确认没有登录态（无凭证 / 凭证已失效）；
 * - `unavailable`：凭证可能仍然有效，但这次恢复因为网络 / 超时 / 服务端不可用
 *   而无法完成。**此时不能清除凭证，也不能当作已登出**，可以稍后重试。
 */
export type AuthStatus = 'initializing' | 'authenticated' | 'unauthenticated' | 'unavailable'

export type AuthState = {
  status: AuthStatus
  /** 当前登录用户（来自登录 / 刷新响应，或启动恢复） */
  user: AuthUser | null
  /** 最近一次恢复失败的原因（仅用于提示，不包含 Token） */
  restoreError: string | null

  setInitializing: () => void
  setAuthenticated: (user: AuthUser) => void
  setUnauthenticated: () => void
  setUnavailable: (message: string) => void
}

export const useAuthStore = create<AuthState>((set) => ({
  status: 'initializing',
  user: null,
  restoreError: null,

  setInitializing: () => set({ status: 'initializing', restoreError: null }),

  setAuthenticated: (user) => set({ status: 'authenticated', user, restoreError: null }),

  setUnauthenticated: () => set({ status: 'unauthenticated', user: null, restoreError: null }),

  setUnavailable: (message) => set({ status: 'unavailable', restoreError: message })
}))

/** 仅供测试 / 调试：把 Store 恢复到初始状态 */
export function resetAuthStore(): void {
  useAuthStore.setState({
    status: 'initializing',
    user: null,
    restoreError: null
  })
}
