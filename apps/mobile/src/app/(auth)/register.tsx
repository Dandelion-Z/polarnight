import { useRef, useState } from 'react'
import { Link, useRouter } from 'expo-router'
import { StyleSheet, Text, View } from 'react-native'
import type { RegisterErrors } from '@/auth/form'
import { createSubmitController, describeAuthError, validateRegisterForm } from '@/auth/form'
import { authSession } from '@/auth/session-instance'
import { FormMessage, PrimaryButton } from '@/components/auth/primary-button'
import { TextField } from '@/components/auth/text-field'
import { Screen } from '@/components/screen'
import { fontSize, palette, spacing } from '@/config/theme'

/**
 * 注册页。
 *
 * 调用现有注册接口（`authSession.register`），成功后回到登录页并带上提示；
 * 注册不会自动登录，服务端流程保持不变。
 */
export default function RegisterScreen(): React.JSX.Element {
  const router = useRouter()

  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [nickname, setNickname] = useState('')
  const [errors, setErrors] = useState<RegisterErrors>({})
  const [message, setMessage] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const guard = useRef(createSubmitController()).current

  async function handleSubmit(): Promise<void> {
    const validation = validateRegisterForm({ username, password, nickname })
    if (!validation.ok) {
      setErrors(validation.errors)
      setMessage(null)
      return
    }

    setErrors({})
    setMessage(null)

    setSubmitting(true)
    try {
      await guard.submit(async () => {
        try {
          await authSession.register(validation.values)
          router.replace({
            pathname: '/login',
            params: { notice: '注册成功，请使用该账号登录', username: validation.values.username }
          })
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
        <Text style={styles.title}>创建账号</Text>
        <Text style={styles.tagline}>注册后使用账号密码登录</Text>
      </View>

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
        autoComplete="username-new"
        textContentType="username"
        returnKeyType="next"
        editable={!submitting}
        error={errors.username}
      />

      <TextField
        label="昵称"
        value={nickname}
        onChangeText={(value) => {
          setNickname(value)
          setErrors((current) => ({ ...current, nickname: undefined }))
        }}
        placeholder="展示给好友的名字"
        autoCorrect={false}
        autoComplete="name"
        textContentType="nickname"
        returnKeyType="next"
        maxLength={50}
        editable={!submitting}
        error={errors.nickname}
      />

      <TextField
        label="密码"
        value={password}
        onChangeText={(value) => {
          setPassword(value)
          setErrors((current) => ({ ...current, password: undefined }))
        }}
        placeholder="8～128 位"
        secret
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="new-password"
        textContentType="newPassword"
        returnKeyType="go"
        onSubmitEditing={() => void handleSubmit()}
        editable={!submitting}
        error={errors.password}
      />

      <PrimaryButton label="注册" loading={submitting} onPress={() => void handleSubmit()} />

      <View style={styles.footer}>
        <Text style={styles.footerText}>已有账号？</Text>
        <Link href="/login" style={styles.link} replace>
          返回登录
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
  title: {
    color: palette.text,
    fontSize: fontSize.title,
    fontWeight: '700'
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
