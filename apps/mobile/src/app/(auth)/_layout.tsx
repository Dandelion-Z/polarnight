import { Redirect, Stack } from 'expo-router'
import { decideGroupAction } from '@/auth/auth-routing'
import { useAuthStore } from '@/auth/auth-store'
import { palette } from '@/config/theme'

/** 未登录分组（登录 / 注册）；已登录时直接送去首页 */
export default function AuthGroupLayout(): React.JSX.Element | null {
  const status = useAuthStore((state) => state.status)
  const action = decideGroupAction(status, 'auth')

  if (action === 'hold') {
    return null
  }

  if (action === 'redirect-home') {
    return <Redirect href="/" />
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
