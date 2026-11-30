import { useEffect, useRef, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'

import { authSession } from '@/auth/session-instance'
import { useAuthStore } from '@/auth/auth-store'
import { setOnAuthCleared } from '@/lib/api-client'
import { resetAccountCaches } from '@/lib/query-cache'

/**
 * 认证 Provider。
 *
 * 职责只有两件：
 * 1. 应用启动时执行一次登录态恢复（并发调用由 session 的单飞逻辑合并）；
 * 2. 订阅 API Client 的 onAuthCleared，统一把 Store 切到未登录。
 *
 * 这里不渲染任何 loading 界面：状态由 `useAuthStore` 暴露，
 * 页面按需读取，避免 Provider 与路由结构耦合。
 */
export function AuthProvider({ children }: { children: ReactNode }): React.JSX.Element {
  const startedRef = useRef(false)
  const queryClient = useQueryClient()
  const status = useAuthStore((state) => state.status)

  useEffect(() => {
    // 注意顺序：先注册回调，再触发恢复，
    // 避免恢复过程中立即失效的凭证错过通知。
    const unsubscribe = setOnAuthCleared(() => {
      authSession.handleAuthCleared()
    })

    if (!startedRef.current) {
      startedRef.current = true
      void authSession.restore()
    }

    return unsubscribe
  }, [])

  useEffect(() => {
    // 登出 / 切换账号后清空全部缓存：会话、消息、好友、资料都没有按用户隔离，
    // 只清资料会让下一个账号看到上一个账号的列表数据。
    if (status === 'unauthenticated') {
      resetAccountCaches(queryClient)
    }
  }, [status, queryClient])

  return <>{children}</>
}
