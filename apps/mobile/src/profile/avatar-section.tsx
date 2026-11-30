import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { ApiError } from '@polarnight/api-client'
import type { UserProfile } from '@polarnight/shared-types'

import { Avatar } from '@/components/avatar'
import { PrimaryButton } from '@/components/auth/primary-button'
import { palette, radius, spacing, fontSize } from '@/config/theme'
import { pickAvatarFromLibrary } from './avatar-picker'
import { useRemoveAvatarMutation, useUploadAvatarMutation } from './avatar-query'
import { validateAvatarCandidate } from './avatar'

type AvatarSectionProps = {
  profile: UserProfile
}

/**
 * 头像区域：展示 + 从相册更换 + 恢复默认头像。
 *
 * 与资料表单相互独立：上传/删除成功后只更新 TanStack Query 缓存，
 * 不影响昵称、出生日期等表单状态。
 */
export function AvatarSection({ profile }: AvatarSectionProps): React.JSX.Element {
  const uploadMutation = useUploadAvatarMutation()
  const removeMutation = useRemoveAvatarMutation()
  const [message, setMessage] = useState<string | null>(null)
  const [isInfo, setIsInfo] = useState(false)

  const busy = uploadMutation.isPending || removeMutation.isPending

  function report(text: string, info = false): void {
    setMessage(text)
    setIsInfo(info)
  }

  async function handlePick(): Promise<void> {
    if (busy) {
      return
    }

    try {
      const picked = await pickAvatarFromLibrary()

      if (picked.status === 'cancelled') {
        return
      }

      if (picked.status === 'denied') {
        report('需要相册访问权限，请在系统设置中允许 Polar Night 访问照片')
        return
      }

      // 客户端预校验，避免明显不合规的图片走一次网络
      const validation = validateAvatarCandidate({
        uri: picked.uri,
        mimeType: picked.mimeType,
        fileSize: picked.fileSize,
        width: picked.width,
        height: picked.height
      })

      if (!validation.ok) {
        report(validation.message)
        return
      }

      await uploadMutation.mutateAsync({ uri: picked.uri, mimeType: validation.mimeType })
      report('头像已更新', true)
    } catch (error) {
      report(describeAvatarError(error))
    }
  }

  async function handleRemove(): Promise<void> {
    if (busy) {
      return
    }

    try {
      await removeMutation.mutateAsync()
      report('已恢复默认头像', true)
    } catch (error) {
      report(describeAvatarError(error))
    }
  }

  return (
    <View style={styles.container}>
      <Avatar avatarUrl={profile.avatarUrl} size={88} />

      <View style={styles.actions}>
        <PrimaryButton
          label={busy ? '处理中…' : '更换头像'}
          onPress={() => void handlePick()}
          disabled={busy}
        />
        {profile.avatarUrl ? (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: busy }}
            disabled={busy}
            onPress={() => void handleRemove()}
            style={({ pressed }) => [
              styles.secondaryButton,
              busy ? styles.secondaryDisabled : null,
              pressed && !busy ? styles.secondaryPressed : null
            ]}
          >
            <Text style={styles.secondaryLabel}>恢复默认头像</Text>
          </Pressable>
        ) : null}
        <Text style={styles.hint}>支持 JPG、PNG、WebP，最大 5MB，最小 128×128</Text>
        {message ? (
          <Text style={[styles.message, isInfo ? styles.messageInfo : styles.messageError]}>
            {message}
          </Text>
        ) : null}
      </View>
    </View>
  )
}

function describeAvatarError(error: unknown): string {
  if (error instanceof ApiError) {
    return error.message
  }
  return '头像处理失败，请稍后重试'
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg
  },
  actions: {
    flex: 1,
    gap: spacing.sm
  },
  secondaryButton: {
    alignItems: 'center',
    borderColor: palette.border,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    height: 44,
    justifyContent: 'center'
  },
  secondaryDisabled: {
    opacity: 0.5
  },
  secondaryPressed: {
    backgroundColor: palette.surfaceMuted
  },
  secondaryLabel: {
    color: palette.text,
    fontSize: fontSize.body
  },
  hint: {
    color: palette.textMuted,
    fontSize: fontSize.caption
  },
  message: {
    fontSize: fontSize.caption
  },
  messageInfo: {
    color: palette.success
  },
  messageError: {
    color: palette.danger
  }
})
