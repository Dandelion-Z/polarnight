import { Stack } from 'expo-router'
import { palette } from '@/config/theme'
import { AppProviders } from '@/providers/app-providers'
import { AuthStatusScreens } from '@/components/auth/status-screens-gate'

/**
 * 根布局：Provider + 认证状态门禁 + 路由栈。
 *
 * 认证恢复期间（initializing）与恢复暂时失败（unavailable）时，
 * 直接渲染全屏状态页而**不挂载 Stack**，这样登录页和首页都不会提前出现，
 * 也就没有闪烁；同时 Expo Router 的路由不会被反复 push/replace。
 */
export default function RootLayout(): React.JSX.Element {
  return (
    <AppProviders>
      <AuthStatusScreens>
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: palette.background }
          }}
        />
      </AuthStatusScreens>
    </AppProviders>
  )
}
