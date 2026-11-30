import { ActivityIndicator, StyleSheet, Text, View } from 'react-native'
import { palette, fontSize, spacing } from '@/config/theme'
import { authSession } from '@/auth/session-instance'
import { useAuthStore } from '@/auth/auth-store'
import { PrimaryButton, FormMessage } from './primary-button'
import { Screen } from '@/components/screen'

/** 启动中：恢复登录态期间的全屏状态，避免先闪一下登录页 */
export function SplashScreen(): React.JSX.Element {
  return (
    <Screen scrollable={false}>
      <View style={styles.center}>
        <Text style={styles.brand}>Polar Night</Text>
        <ActivityIndicator color={palette.accent} size="large" style={styles.spinner} />
        <Text style={styles.hint}>正在恢复登录状态…</Text>
      </View>
    </Screen>
  )
}

/**
 * 认证暂时无法确认（网络 / 超时 / 服务端不可用）。
 *
 * 关键点：这里**不清除凭证、也不假装已登出**，只提示并提供重试。
 */
export function UnavailableScreen(): React.JSX.Element {
  const restoreError = useAuthStore((state) => state.restoreError)

  return (
    <Screen scrollable={false}>
      <View style={styles.center}>
        <Text style={styles.brand}>Polar Night</Text>
        <Text style={styles.title}>暂时无法连接服务器</Text>
        <Text style={styles.hint}>你的登录状态仍然保留，网络恢复后可以继续使用。</Text>
        <View style={styles.message}>
          <FormMessage message={restoreError} />
        </View>
        <PrimaryButton label="重试" onPress={() => void authSession.restore()} />
      </View>
    </Screen>
  )
}

const styles = StyleSheet.create({
  center: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center'
  },
  brand: {
    color: palette.text,
    fontSize: fontSize.display,
    fontWeight: '700',
    letterSpacing: 0.5
  },
  title: {
    color: palette.text,
    fontSize: fontSize.subtitle,
    fontWeight: '600',
    marginTop: spacing.xl
  },
  spinner: {
    marginTop: spacing.xl
  },
  hint: {
    color: palette.textMuted,
    fontSize: fontSize.body,
    marginTop: spacing.md,
    textAlign: 'center'
  },
  message: {
    alignSelf: 'stretch',
    marginTop: spacing.lg
  }
})
