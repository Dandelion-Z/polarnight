import { Link } from 'expo-router'
import { StyleSheet, Text, View } from 'react-native'
import { Card } from '@/components/card'
import { Screen } from '@/components/screen'
import { fontSize, palette, spacing } from '@/config/theme'
import { env } from '@/config/env'
import { platformName } from '@/lib/platform'
import { useAppStore } from '@/stores/useAppStore'
import { useAuthStore } from '@/auth/auth-store'
import { authSession } from '@/auth/session-instance'
import { useProfileQuery } from '@/profile/profile-query'
import { calculateAge, formatAge, formatBirthDate } from '@/profile/validation'

export default function HomeScreen(): React.JSX.Element {
  const currentUser = useAuthStore((state) => state.user)
  const hasSeenWelcome = useAppStore((state) => state.hasSeenWelcome)
  const markWelcomeSeen = useAppStore((state) => state.markWelcomeSeen)
  const profileQuery = useProfileQuery()

  const age = profileQuery.data ? calculateAge(profileQuery.data.birthDate) : null

  return (
    <Screen scrollable>
      <Text style={styles.brand}>Polar Night</Text>
      <Text style={styles.tagline}>移动端基础设施已就绪（iOS / Android 共用同一份代码）</Text>

      <View style={styles.spacer} />

      <Card title="运行环境">
        <Text style={styles.body}>平台：{platformName}</Text>
        <Text style={styles.body}>环境：{env.appEnv}</Text>
        <Text style={styles.body}>
          API 基址：{env.apiBaseUrl || '未配置（参考 apps/mobile/.env.example）'}
        </Text>
      </Card>

      <Card title="个人资料">
        {profileQuery.isPending ? <Text style={styles.body}>正在加载资料…</Text> : null}
        {profileQuery.isError ? (
          <Text style={styles.body}>资料加载失败，可进入资料页重试</Text>
        ) : null}
        {profileQuery.data ? (
          <>
            <Text style={styles.body}>昵称：{profileQuery.data.nickname}</Text>
            <Text style={styles.body}>
              出生日期：{formatBirthDate(profileQuery.data.birthDate)}
            </Text>
            <Text style={styles.body}>年龄：{formatAge(age)}</Text>
          </>
        ) : null}
        <Link href="/profile" style={styles.link}>
          查看并修改资料
        </Link>
        <Link href="/friends" style={styles.link}>
          好友
        </Link>
        <Link href="/conversations" style={styles.link}>
          消息
        </Link>
      </Card>

      <Card title="本地状态（Zustand）">
        <Text style={styles.body}>欢迎页状态：{hasSeenWelcome ? '已看过' : '未看过'}</Text>
        <Text style={styles.link} onPress={hasSeenWelcome ? undefined : markWelcomeSeen}>
          {hasSeenWelcome ? '——' : '点击标记为已看过'}
        </Text>
      </Card>

      <Card title="当前账号">
        <Text style={styles.body}>用户名：{currentUser?.username ?? '未登录'}</Text>
        <Text style={styles.link} onPress={() => void authSession.logout()}>
          退出登录
        </Text>
      </Card>

      <Text style={styles.footer}>v0.1.0 · Expo SDK 58</Text>
    </Screen>
  )
}

const styles = StyleSheet.create({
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
  spacer: {
    height: spacing.xl
  },
  body: {
    color: palette.text,
    fontSize: fontSize.body,
    lineHeight: 22
  },
  link: {
    color: palette.accent,
    fontSize: fontSize.body,
    fontWeight: '600'
  },
  footer: {
    color: palette.textMuted,
    fontSize: fontSize.caption,
    textAlign: 'center',
    marginTop: spacing.lg
  }
})
