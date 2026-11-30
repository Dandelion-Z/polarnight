import { useState } from 'react'
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native'
import { ApiError } from '@polarnight/api-client'
import type { Friend } from '@polarnight/shared-types'
import { getFriendDisplayName } from '@polarnight/shared-utils'

import { PrimaryButton } from '@/components/auth/primary-button'
import { TextField } from '@/components/auth/text-field'
import { fontSize, palette, radius, spacing } from '@/config/theme'
import { validateFriendRemark } from './friend-validation'
import { useSetFriendRemarkMutation } from './friends-query'

type FriendRemarkModalProps = {
  friend: Friend | null
  onClose: () => void
}

/**
 * 好友备注编辑弹窗。
 *
 * 备注只影响自己看到的名字：留空保存等价于清空备注，
 * 展示时自动回退到对方昵称（getFriendDisplayName 与桌面端共用同一实现）。
 */
export function FriendRemarkModal({ friend, onClose }: FriendRemarkModalProps): React.JSX.Element {
  const mutation = useSetFriendRemarkMutation()
  // 调用方用 `key={friend.id}` 保证切换好友时重新挂载，初始值直接来自 props
  const [draft, setDraft] = useState(() => friend?.remark ?? '')
  const [error, setError] = useState<string | null>(null)

  async function handleSave(): Promise<void> {
    if (!friend) {
      return
    }

    const validation = validateFriendRemark(draft)
    if (!validation.ok) {
      setError(validation.message)
      return
    }

    try {
      await mutation.mutateAsync({ friendId: friend.id, remark: validation.value })
      onClose()
    } catch (saveError) {
      setError(saveError instanceof ApiError ? saveError.message : '备注保存失败，请稍后重试')
    }
  }

  return (
    <Modal
      visible={friend !== null}
      transparent
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <Text style={styles.title}>设置备注</Text>
          <Text style={styles.subtitle}>
            对方昵称：{friend ? getFriendDisplayName(friend) : ''}
          </Text>

          <TextField
            label="备注"
            value={draft}
            onChangeText={(value) => {
              setDraft(value)
              setError(null)
            }}
            placeholder="留空表示不设置备注"
            error={error}
            autoCapitalize="none"
            returnKeyType="done"
            onSubmitEditing={() => void handleSave()}
          />

          <PrimaryButton
            label={mutation.isPending ? '保存中…' : '保存'}
            onPress={() => void handleSave()}
            disabled={mutation.isPending}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: mutation.isPending }}
            disabled={mutation.isPending}
            onPress={onClose}
            style={({ pressed }) => [styles.cancel, pressed ? styles.cancelPressed : null]}
          >
            <Text style={styles.cancelLabel}>取消</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  backdrop: {
    alignItems: 'center',
    backgroundColor: 'rgba(4, 8, 16, 0.72)',
    flex: 1,
    justifyContent: 'center',
    padding: spacing.xl
  },
  card: {
    backgroundColor: palette.surface,
    borderColor: palette.border,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.xl,
    width: '100%'
  },
  title: {
    color: palette.text,
    fontSize: fontSize.subtitle,
    fontWeight: '600'
  },
  subtitle: {
    color: palette.textMuted,
    fontSize: fontSize.caption,
    marginBottom: spacing.md,
    marginTop: spacing.xs
  },
  cancel: {
    alignItems: 'center',
    marginTop: spacing.md,
    paddingVertical: spacing.sm
  },
  cancelPressed: {
    opacity: 0.7
  },
  cancelLabel: {
    color: palette.textMuted,
    fontSize: fontSize.body
  }
})
