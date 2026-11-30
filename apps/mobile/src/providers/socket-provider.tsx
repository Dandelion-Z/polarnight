import { useEffect } from 'react'
import type { ReactNode } from 'react'
import { AppState } from 'react-native'
import type { AppStateStatus } from 'react-native'

import { useAuthStore } from '@/auth/auth-store'
import { socketManager } from '@/socket/socket-instance'

/**
 * Socket 生命周期 Provider。
 *
 * - 认证状态变为 authenticated → 建立连接；
 * - 变为 unauthenticated（登出 / Session 撤销）→ 断开并重置；
 * - 应用回到前台 → 检查并恢复必要的连接。
 *
 * 不在后台假设长连接一直存在：移动端可能随时被系统挂起，
 * 因此只在回到前台时按需恢复。
 */
export function SocketProvider({ children }: { children: ReactNode }): React.JSX.Element {
  const authStatus = useAuthStore((state) => state.status)

  useEffect(() => {
    if (authStatus === 'authenticated') {
      void socketManager.connect()
      return
    }

    if (authStatus === 'unauthenticated') {
      socketManager.disconnect()
    }
  }, [authStatus])

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state: AppStateStatus) => {
      if (state === 'active') {
        void socketManager.resume()
      }
    })

    return () => {
      subscription.remove()
    }
  }, [])

  return <>{children}</>
}
