import { useMemo } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import type { UserProfile } from '@polarnight/shared-types'
import { getFriendDisplayName, graphemeLength } from '@polarnight/shared-utils'
import { Card } from '@/components/card'
import { Screen } from '@/components/screen'
import { fontSize, palette, spacing } from '@/config/theme'
import { env } from '@/config/env'
import { platformName } from '@/lib/platform'
import { useAppStore } from '@/stores/useAppStore'

/**
 * 占位用的资料数据：只用来验证 @polarnight/shared-types 的类型可以在移动端直接使用。
 * 真正的资料数据会在 api-client 阶段由服务端返回。
 */
const previewProfile: UserProfile = {
  id: '1',
  uid: '10000001',
  nickname: 'Polar Night',
  avatarUrl: null,
  signature: '极夜之下，仍有灯火。',
  countryCode: 'CN',
  provinceCode: '110000',
  cityCode: '110101',
  gender: null,
  birthDate: null,
  age: null,
  level: 1,
  activityPoints: 0
}

export default function HomeScreen(): React.JSX.Element {
  const hasSeenWelcome = useAppStore((state) => state.hasSeenWelcome)
  const markWelcomeSeen = useAppStore((state) => state.markWelcomeSeen)

  // 以下计算同时用到 shared-types（类型）与 shared-utils（运行时函数），
  // 用来验证 Metro 能从 monorepo workspace 中正常解析共享包。
  const sharedCheck = useMemo(() => {
    const emoji = '👨‍👩‍👧‍👦'
    const displayName = getFriendDisplayName({ nickname: previewProfile.nickname, remark: '   ' })

    return {
      emoji,
      graphemeCount: graphemeLength(emoji),
      displayName,
      profileUid: previewProfile.uid
    }
  }, [])

  return (
    <Screen>
      <Text style={styles.brand}>Polar Night</Text>
      <Text style={styles.tagline}>移动端基础设施已就绪（iOS / Android 共用同一份代码）</Text>

      <View style={styles.spacer} />

      <Card title="运行环境">
        <Text style={styles.body}>平台：{platformName}</Text>
        <Text style={styles.body}>环境：{env.appEnv}</Text>
        <Text style={styles.body}>API 基址：{env.apiBaseUrl || '未配置（等待 HTTPS 域名）'}</Text>
      </Card>

      <Card title="共享包验证">
        <Text style={styles.body}>类型（shared-types）：UserProfile / uid = {sharedCheck.profileUid}</Text>
        <Text style={styles.body}>
          字素计数（shared-utils）：&quot;{sharedCheck.emoji}&quot; = {sharedCheck.graphemeCount}
        </Text>
        <Text style={styles.body}>好友显示名：{sharedCheck.displayName}</Text>
      </Card>

      <Card title="本地状态（Zustand）">
        <Text style={styles.body}>
          欢迎页状态：{hasSeenWelcome ? '已看过' : '未看过'}
        </Text>
        <Text style={styles.link} onPress={hasSeenWelcome ? undefined : markWelcomeSeen}>
          {hasSeenWelcome ? '——' : '点击标记为已看过'}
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
