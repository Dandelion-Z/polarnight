import { Redirect, Stack } from 'expo-router'
import { decideGroupAction } from '@/auth/auth-routing'
import { useAuthStore } from '@/auth/auth-store'
import { palette } from '@/config/theme'

/** 已登录分组（应用页面）；未登录时送去登录页 */
export default function AppGroupLayout(): React.JSX.Element | null {
  const status = useAuthStore((state) => state.status)
  const action = decideGroupAction(status, 'app')

  if (action === 'hold') {
    return null
  }

  if (action === 'redirect-login') {
    return <Redirect href="/login" />
  }

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: palette.background }
      }}
    />
  )
}
