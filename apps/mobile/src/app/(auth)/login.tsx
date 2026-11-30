import { useRef, useState } from 'react'
import { Link, useLocalSearchParams } from 'expo-router'
import { StyleSheet, Text, View } from 'react-native'
import type { LoginErrors } from '@/auth/form'
import { createSubmitController, describeAuthError, validateLoginForm } from '@/auth/form'
import { authSession } from '@/auth/session-instance'
import { FormMessage, PrimaryButton } from '@/components/auth/primary-button'
import { TextField } from '@/components/auth/text-field'
import { Screen } from '@/components/screen'
import { fontSize, palette, spacing } from '@/config/theme'

/**
 * 登录页。
 *
 * 只负责收集输入并调用 `authSession.login`，Token / 设备信息 / 刷新逻辑全部
 * 由已有的 Session + API Client 处理；成功后由 `(auth)/_layout` 自动跳转首页。
 */
export default function LoginScreen(): React.JSX.Element {
  const params = useLocalSearchParams<{ notice?: string; username?: string }>()

  const [username, setUsername] = useState(params.username ?? '')
  const [password, setPassword] = useState('')
  const [errors, setErrors] = useState<LoginErrors>({})
  const [message, setMessage] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const guard = useRef(createSubmitController()).current

  async function handleSubmit(): Promise<void> {
    const validation = validateLoginForm({ username, password })
    if (!validation.ok) {
      setErrors(validation.errors)
      setMessage(null)
      return
    }

    setErrors({})
    setMessage(null)

    setSubmitting(true)
    try {
      // 重复点击会被 guard 拦下（按钮同时进入 disabled 状态）
      await guard.submit(async () => {
        try {
          await authSession.login(validation.values.username, validation.values.password)
          // 登录成功后状态变为 authenticated，由分组布局重定向到首页
        } catch (error) {
          setMessage(describeAuthError(error))
        }
      })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Screen scrollable>
      <View style={styles.header}>
        <Text style={styles.brand}>Polar Night</Text>
        <Text style={styles.tagline}>登录后继续</Text>
      </View>

      <FormMessage message={params.notice ?? null} variant="info" />
      <FormMessage message={message} />

      <TextField
        label="用户名"
        value={username}
        onChangeText={(value) => {
          setUsername(value)
          setErrors((current) => ({ ...current, username: undefined }))
        }}
        placeholder="3～20 位字母、数字或下划线"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="username"
        textContentType="username"
        returnKeyType="next"
        editable={!submitting}
        error={errors.username}
      />

      <TextField
        label="密码"
        value={password}
        onChangeText={(value) => {
          setPassword(value)
          setErrors((current) => ({ ...current, password: undefined }))
        }}
        placeholder="至少 8 位"
        secret
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="current-password"
        textContentType="password"
        returnKeyType="go"
        onSubmitEditing={() => void handleSubmit()}
        editable={!submitting}
        error={errors.password}
      />

      <PrimaryButton label="登录" loading={submitting} onPress={() => void handleSubmit()} />

      <View style={styles.footer}>
        <Text style={styles.footerText}>还没有账号？</Text>
        <Link href="/register" style={styles.link} replace>
          立即注册
        </Link>
      </View>
    </Screen>
  )
}

const styles = StyleSheet.create({
  header: {
    marginBottom: spacing.xl,
    marginTop: spacing.xxl
  },
  brand: {
    color: palette.text,
    fontSize: fontSize.display,
    fontWeight: '700',
    letterSpacing: 0.5
  },
  tagline: {
    color: palette.textMuted,
    fontSize: fontSize.body,
    marginTop: spacing.sm
  },
  footer: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'center',
    marginTop: spacing.lg
  },
  footerText: {
    color: palette.textMuted,
    fontSize: fontSize.body
  },
  link: {
    color: palette.accent,
    fontSize: fontSize.body,
    fontWeight: '600',
    marginLeft: spacing.xs
  }
})
