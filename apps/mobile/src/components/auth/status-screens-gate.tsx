import type { ReactNode } from 'react'
import { decideRootView } from '@/auth/auth-routing'
import { useAuthStore } from '@/auth/auth-store'
import { SplashScreen, UnavailableScreen } from './status-screens'

/**
 * 根级认证门禁：状态未确定时用全屏状态页替换整个导航树。
 *
 * - initializing → 启动页
 * - unavailable  → 服务不可用页（可重试）
 * - 其它         → 正常渲染路由栈，由各分组自己决定是否重定向
 */
export function AuthStatusScreens({ children }: { children: ReactNode }): React.JSX.Element {
  const status = useAuthStore((state) => state.status)
  const view = decideRootView(status)

  if (view === 'splash') {
    return <SplashScreen />
  }

  if (view === 'unavailable') {
    return <UnavailableScreen />
  }

  return <>{children}</>
}
