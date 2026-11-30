import { useState } from 'react'
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native'
import { ApiError } from '@polarnight/api-client'
import type { Friend, FriendRequestItem } from '@polarnight/shared-types'
import { getFriendDisplayName } from '@polarnight/shared-utils'

import { Avatar } from '@/components/avatar'
import { Card } from '@/components/card'
import { Screen } from '@/components/screen'
import { FormMessage, PrimaryButton } from '@/components/auth/primary-button'
import { TextField } from '@/components/auth/text-field'
import { fontSize, palette, radius, spacing } from '@/config/theme'
import { FriendRemarkModal } from '@/friends/friend-remark-modal'
import {
  useAcceptFriendRequestMutation,
  useFriendRequestsQuery,
  useFriendsQuery,
  useRejectFriendRequestMutation,
  useRemoveFriendMutation,
  useSendFriendRequestMutation
} from '@/friends/friends-query'
import {
  describeRequestStatus,
  formatFriendTime,
  validateUidInput
} from '@/friends/friend-validation'

/**
 * 好友页：按 UID 申请、处理申请、好友列表（备注 / 删除）。
 *
 * 数据全部来自 TanStack Query：
 * - 好友列表 `['friends','list']`
 * - 申请列表 `['friends','requests']`
 * 关系类操作成功后两者一起失效，备注修改只就地更新列表缓存。
 */
export default function FriendsScreen(): React.JSX.Element {
  const friendsQuery = useFriendsQuery()
  const requestsQuery = useFriendRequestsQuery()
  const sendMutation = useSendFriendRequestMutation()
  const acceptMutation = useAcceptFriendRequestMutation()
  const rejectMutation = useRejectFriendRequestMutation()
  const removeMutation = useRemoveFriendMutation()

  const [uid, setUid] = useState('')
  const [uidError, setUidError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [info, setInfo] = useState(false)
  const [remarkTarget, setRemarkTarget] = useState<Friend | null>(null)

  const pendingIncoming =
    (requestsQuery.data?.requests ?? []).filter(
      (item) => item.direction === 'incoming' && item.status === 'pending'
    ).length ||
    requestsQuery.data?.pendingIncomingCount ||
    0

  function report(text: string, isInfo = false): void {
    setMessage(text)
    setInfo(isInfo)
  }

  async function handleSend(): Promise<void> {
    const validation = validateUidInput(uid)
    if (!validation.ok) {
      setUidError(validation.message)
      return
    }

    setUidError(null)
    setMessage(null)

    try {
      const item = await sendMutation.mutateAsync(validation.value)
      setUid('')
      report(`好友申请已发送给 ${getFriendDisplayName(item.user)}`, true)
    } catch (error) {
      report(describeFriendError(error, '好友申请发送失败，请稍后重试'))
    }
  }

  async function handleAccept(item: FriendRequestItem): Promise<void> {
    try {
      await acceptMutation.mutateAsync(item.id)
      report(`已添加 ${getFriendDisplayName(item.user)} 为好友`, true)
    } catch (error) {
      report(describeFriendError(error, '处理申请失败，请稍后重试'))
    }
  }

  async function handleReject(item: FriendRequestItem): Promise<void> {
    try {
      await rejectMutation.mutateAsync(item.id)
      report('已拒绝该好友申请', true)
    } catch (error) {
      report(describeFriendError(error, '处理申请失败，请稍后重试'))
    }
  }

  function confirmRemove(friend: Friend): void {
    Alert.alert(
      '删除好友',
      `删除后将同时清空与「${getFriendDisplayName(friend)}」的聊天记录，且无法恢复。`,
      [
        { text: '取消', style: 'cancel' },
        {
          text: '删除',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              try {
                const text = await removeMutation.mutateAsync(friend.id)
                report(text, true)
              } catch (error) {
                report(describeFriendError(error, '删除好友失败，请稍后重试'))
              }
            })()
          }
        }
      ]
    )
  }

  function refreshAll(): void {
    setMessage(null)
    void friendsQuery.refetch()
    void requestsQuery.refetch()
  }

  return (
    <Screen scrollable>
      <Text style={styles.title}>好友</Text>

      {message ? <FormMessage message={message} variant={info ? 'info' : 'error'} /> : null}

      <Card title="添加好友">
        <TextField
          label="对方 UID"
          value={uid}
          onChangeText={(value) => {
            setUid(value)
            setUidError(null)
          }}
          placeholder="5 至 19 位数字"
          keyboardType="number-pad"
          maxLength={19}
          error={uidError}
          returnKeyType="send"
          onSubmitEditing={() => void handleSend()}
        />
        <PrimaryButton
          label={sendMutation.isPending ? '发送中…' : '发送好友申请'}
          onPress={() => void handleSend()}
          disabled={sendMutation.isPending}
        />
      </Card>

      <Card title={pendingIncoming > 0 ? `好友申请（${pendingIncoming} 条待处理）` : '好友申请'}>
        {requestsQuery.isPending ? <Text style={styles.hint}>正在加载申请…</Text> : null}
        {requestsQuery.isError ? (
          <Text style={styles.hint}>申请加载失败，点上方“好友”页可下拉刷新或重试</Text>
        ) : null}
        {requestsQuery.data && requestsQuery.data.requests.length === 0 ? (
          <Text style={styles.hint}>暂无好友申请</Text>
        ) : null}
        {requestsQuery.data?.requests.map((item) => (
          <RequestRow
            key={item.id}
            item={item}
            busy={acceptMutation.isPending || rejectMutation.isPending}
            onAccept={() => void handleAccept(item)}
            onReject={() => void handleReject(item)}
          />
        ))}
      </Card>

      <Card title={`好友列表${friendsQuery.data ? `（${friendsQuery.data.length}）` : ''}`}>
        <View style={styles.toolbar}>
          <Pressable accessibilityRole="button" onPress={refreshAll} style={styles.refresh}>
            <Text style={styles.link}>刷新</Text>
          </Pressable>
        </View>

        {friendsQuery.isPending ? <Text style={styles.hint}>正在加载好友…</Text> : null}
        {friendsQuery.isError ? (
          <View style={styles.block}>
            <Text style={styles.hint}>
              {describeFriendError(friendsQuery.error, '好友加载失败')}
            </Text>
            <PrimaryButton label="重试" onPress={() => void friendsQuery.refetch()} />
          </View>
        ) : null}
        {friendsQuery.data && friendsQuery.data.length === 0 ? (
          <Text style={styles.hint}>还没有好友，输入对方 UID 发送申请吧</Text>
        ) : null}
        {friendsQuery.data?.map((friend) => (
          <FriendRow
            key={friend.id}
            friend={friend}
            busy={removeMutation.isPending}
            onEditRemark={() => setRemarkTarget(friend)}
            onRemove={() => confirmRemove(friend)}
          />
        ))}
      </Card>

      <FriendRemarkModal
        key={remarkTarget?.id ?? 'none'}
        friend={remarkTarget}
        onClose={() => setRemarkTarget(null)}
      />
    </Screen>
  )
}

function FriendRow({
  friend,
  busy,
  onEditRemark,
  onRemove
}: {
  friend: Friend
  busy: boolean
  onEditRemark: () => void
  onRemove: () => void
}): React.JSX.Element {
  return (
    <View style={styles.row}>
      <Avatar avatarUrl={friend.avatarUrl} size={44} />

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`设置 ${getFriendDisplayName(friend)} 的备注`}
        onPress={onEditRemark}
        style={styles.rowMain}
      >
        <Text style={styles.rowTitle} numberOfLines={1}>
          {getFriendDisplayName(friend)}
        </Text>
        <Text style={styles.rowSubtitle} numberOfLines={1}>
          {friend.remark
            ? `昵称：${friend.nickname}`
            : `成为好友于 ${formatFriendTime(friend.createdAt)}`}
        </Text>
      </Pressable>

      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: busy }}
        disabled={busy}
        onPress={onRemove}
        style={({ pressed }) => [styles.removeButton, pressed ? styles.removePressed : null]}
      >
        <Text style={styles.removeLabel}>移除</Text>
      </Pressable>
    </View>
  )
}

function RequestRow({
  item,
  busy,
  onAccept,
  onReject
}: {
  item: FriendRequestItem
  busy: boolean
  onAccept: () => void
  onReject: () => void
}): React.JSX.Element {
  const incomingPending = item.direction === 'incoming' && item.status === 'pending'

  return (
    <View style={styles.row}>
      <Avatar avatarUrl={item.user.avatarUrl} size={40} />

      <View style={styles.rowMain}>
        <Text style={styles.rowTitle} numberOfLines={1}>
          {getFriendDisplayName(item.user)}
        </Text>
        <Text style={styles.rowSubtitle} numberOfLines={1}>
          {item.direction === 'incoming' ? '请求添加你为好友' : '你发出的申请'} ·{' '}
          {describeRequestStatus(item.status)} · {formatFriendTime(item.createdAt)}
        </Text>
      </View>

      {incomingPending ? (
        <View style={styles.requestActions}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: busy }}
            disabled={busy}
            onPress={onAccept}
            style={({ pressed }) => [
              styles.chip,
              styles.chipPrimary,
              pressed ? styles.chipPressed : null
            ]}
          >
            <Text style={styles.chipPrimaryLabel}>同意</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: busy }}
            disabled={busy}
            onPress={onReject}
            style={({ pressed }) => [styles.chip, pressed ? styles.chipPressed : null]}
          >
            <Text style={styles.chipLabel}>拒绝</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  )
}

function describeFriendError(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    return error.message
  }
  return fallback
}

const styles = StyleSheet.create({
  title: {
    color: palette.text,
    fontSize: fontSize.title,
    fontWeight: '700',
    marginBottom: spacing.lg
  },
  block: {
    gap: spacing.sm
  },
  toolbar: {
    alignItems: 'flex-end',
    marginBottom: spacing.xs
  },
  refresh: {
    paddingVertical: spacing.xs
  },
  link: {
    color: palette.accent,
    fontSize: fontSize.body,
    fontWeight: '600'
  },
  hint: {
    color: palette.textMuted,
    fontSize: fontSize.body,
    paddingVertical: spacing.sm
  },
  row: {
    alignItems: 'center',
    borderBottomColor: palette.border,
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: spacing.md,
    paddingVertical: spacing.md
  },
  rowMain: {
    flex: 1,
    gap: 2
  },
  rowTitle: {
    color: palette.text,
    fontSize: fontSize.body,
    fontWeight: '600'
  },
  rowSubtitle: {
    color: palette.textMuted,
    fontSize: fontSize.caption
  },
  removeButton: {
    borderColor: palette.border,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs
  },
  removePressed: {
    backgroundColor: palette.surfaceMuted
  },
  removeLabel: {
    color: palette.danger,
    fontSize: fontSize.caption
  },
  requestActions: {
    flexDirection: 'row',
    gap: spacing.sm
  },
  chip: {
    borderColor: palette.border,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs
  },
  chipPrimary: {
    backgroundColor: palette.accent,
    borderColor: palette.accent
  },
  chipPressed: {
    opacity: 0.8
  },
  chipLabel: {
    color: palette.text,
    fontSize: fontSize.caption
  },
  chipPrimaryLabel: {
    color: palette.background,
    fontSize: fontSize.caption,
    fontWeight: '600'
  }
})
