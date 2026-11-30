import { Stack } from 'expo-router'
import { AppProviders } from '@/providers/app-providers'
import { palette } from '@/config/theme'

/**
 * 根布局：Expo Router 的导航容器 + 全局 Provider。
 * 之后新增登录、聊天等页面时，只需要在 src/app 下添加对应的路由文件。
 */
export default function RootLayout(): React.JSX.Element {
  return (
    <AppProviders>
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: palette.background }
        }}
      >
        <Stack.Screen name="index" />
      </Stack>
    </AppProviders>
  )
}
