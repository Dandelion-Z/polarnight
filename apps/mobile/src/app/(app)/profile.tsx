import { useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { ApiError } from '@polarnight/api-client'
import type { UserProfile } from '@polarnight/shared-types'
import { Card } from '@/components/card'
import { PrimaryButton, FormMessage } from '@/components/auth/primary-button'
import { TextField } from '@/components/auth/text-field'
import { Screen } from '@/components/screen'
import { fontSize, palette, spacing } from '@/config/theme'
import { useAuthStore } from '@/auth/auth-store'
import { useProfileQuery, useUpdateProfileMutation } from '@/profile/profile-query'
import { AvatarSection } from '@/profile/avatar-section'
import {
  calculateAge,
  formatAge,
  formatBirthDate,
  validateBirthDate,
  validateNickname
} from '@/profile/validation'

/**
 * 个人资料页：读取 + 修改昵称 / 出生日期。
 *
 * 数据源：
 * - 用户名来自认证信息（Auth Store，登录时确定、不可修改）；
 * - 昵称 / 出生日期来自 `/api/profile/me`（TanStack Query 缓存）；
 * - 年龄不落库，按出生日期实时计算。
 */
export default function ProfileScreen(): React.JSX.Element {
  const username = useAuthStore((state) => state.user?.username ?? '')
  const profileQuery = useProfileQuery()

  return (
    <Screen scrollable>
      <Text style={styles.title}>个人资料</Text>

      {profileQuery.isPending ? <Text style={styles.hint}>正在加载资料…</Text> : null}

      {profileQuery.isError ? (
        <View style={styles.block}>
          <FormMessage message={describeProfileError(profileQuery.error)} />
          <PrimaryButton label="重试" onPress={() => void profileQuery.refetch()} />
        </View>
      ) : null}

      {profileQuery.data ? (
        <>
          <ProfileSummary profile={profileQuery.data} username={username} />
          <ProfileEditor profile={profileQuery.data} />
        </>
      ) : null}
    </Screen>
  )
}

function ProfileSummary({
  profile,
  username
}: {
  profile: UserProfile
  username: string
}): React.JSX.Element {
  const age = calculateAge(profile.birthDate)

  return (
    <>
      <Card title="头像">
        <AvatarSection profile={profile} />
      </Card>

      <Card title="基本信息">
        <Text style={styles.body}>用户名：{username || profile.uid}</Text>
        <Text style={styles.body}>昵称：{profile.nickname}</Text>
        <Text style={styles.body}>出生日期：{formatBirthDate(profile.birthDate)}</Text>
        <Text style={styles.body}>年龄：{formatAge(age)}</Text>
        <Text style={styles.muted}>UID：{profile.uid}</Text>
      </Card>
    </>
  )
}

function ProfileEditor({ profile }: { profile: UserProfile }): React.JSX.Element {
  const mutation = useUpdateProfileMutation()

  // null 表示“跟随服务端数据”，用户输入后才变成受控值
  const [nicknameInput, setNicknameInput] = useState<string | null>(null)
  const [birthDateInput, setBirthDateInput] = useState<string | null>(null)
  const [nicknameError, setNicknameError] = useState<string | null>(null)
  const [birthDateError, setBirthDateError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  const nickname = nicknameInput ?? profile.nickname
  const birthDate = birthDateInput ?? profile.birthDate ?? ''

  function applyProfile(next: UserProfile): void {
    setNicknameInput(next.nickname)
    setBirthDateInput(next.birthDate ?? '')
  }

  async function handleSave(): Promise<void> {
    const nicknameResult = validateNickname(nickname)
    const birthDateResult = validateBirthDate(birthDate)

    setNicknameError(nicknameResult.ok ? null : nicknameResult.message)
    setBirthDateError(birthDateResult.ok ? null : birthDateResult.message)
    setMessage(null)

    if (!nicknameResult.ok || !birthDateResult.ok) {
      return
    }

    try {
      const updated = await mutation.mutateAsync({
        nickname: nicknameResult.value,
        birthDate: birthDateResult.value
      })
      applyProfile(updated)
      setMessage('资料已更新')
    } catch (error) {
      setMessage(describeProfileError(error))
    }
  }

  return (
    <Card title="修改资料">
      <FormMessage message={message} variant={message === '资料已更新' ? 'info' : 'error'} />

      <TextField
        label="昵称"
        value={nickname}
        onChangeText={(value) => {
          setNicknameInput(value)
          setNicknameError(null)
        }}
        placeholder="1～50 个字符"
        editable={!mutation.isPending}
        error={nicknameError}
        maxLength={100}
      />

      <TextField
        label="出生日期"
        value={birthDate}
        onChangeText={(value) => {
          setBirthDateInput(value)
          setBirthDateError(null)
        }}
        placeholder="YYYY-MM-DD，留空表示清除"
        editable={!mutation.isPending}
        error={birthDateError}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="numbers-and-punctuation"
        maxLength={10}
      />

      <Text style={styles.muted}>年龄由出生日期自动计算，无需单独填写。</Text>

      <PrimaryButton label="保存" onPress={() => void handleSave()} loading={mutation.isPending} />
    </Card>
  )
}

function describeProfileError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.isNetworkError) {
      return '无法连接服务器，请检查网络后重试'
    }
    if (error.isUnauthorized) {
      return '登录状态已失效，请重新登录'
    }
    if (error.status === 400) {
      return error.message || '资料不符合要求'
    }
    if (error.isServerError) {
      return '服务器暂时不可用，请稍后重试'
    }
    return error.message || '操作失败，请稍后重试'
  }

  if (error instanceof Error && error.message) {
    return error.message
  }

  return '操作失败，请稍后重试'
}

const styles = StyleSheet.create({
  title: {
    color: palette.text,
    fontSize: fontSize.title,
    fontWeight: '700',
    marginBottom: spacing.md
  },
  hint: {
    color: palette.textMuted,
    fontSize: fontSize.body,
    marginBottom: spacing.md
  },
  block: {
    gap: spacing.sm,
    marginBottom: spacing.md
  },
  body: {
    color: palette.text,
    fontSize: fontSize.body,
    lineHeight: 22
  },
  muted: {
    color: palette.textMuted,
    fontSize: fontSize.caption
  }
})
