import { Link, router } from 'expo-router'
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View
} from 'react-native'
import type { Conversation } from '@polarnight/shared-types'
import { formatBadgeCount, getFriendDisplayName } from '@polarnight/shared-utils'

import { Avatar } from '@/components/avatar'
import { Screen } from '@/components/screen'
import { fontSize, palette, radius, spacing } from '@/config/theme'
import { useFriendsQuery } from '@/friends/friends-query'
import { formatConversationTime, formatMessagePreview } from '@/conversations/conversation-format'
import { useConversationsQuery, useLastMessages } from '@/conversations/conversations-query'
import { useAuthStore } from '@/auth/auth-store'

/**
 * 会话列表。
 *
 * 数据来源：
 * - 会话本体（peerId / 未读数 / 置顶 / 静音 / 活动时间）来自 `['conversations','list']`；
 * - 昵称、头像、备注来自好友列表缓存（服务端会话 DTO 不含这些字段）；
 * - 最后一条消息内容单独按会话取 `?limit=1`。
 * Socket 事件通过 `ConversationCacheSync` 增量更新会话缓存，这里只负责渲染。
 */
export default function ConversationsScreen(): React.JSX.Element {
  const conversationsQuery = useConversationsQuery()
  const friendsQuery = useFriendsQuery()
  const selfUserId = useAuthStore((state) => state.user?.id ?? null)

  const conversations = conversationsQuery.data?.conversations ?? []
  const peerIds = conversations.map((conversation) => conversation.peerId)
  const lastMessages = useLastMessages(peerIds)

  const friendsById = new Map((friendsQuery.data ?? []).map((friend) => [friend.id, friend]))
  const unreadTotal = conversations.reduce((sum, conversation) => sum + conversation.unreadCount, 0)

  if (conversationsQuery.isPending) {
    return (
      <Screen>
        <View style={styles.center}>
          <ActivityIndicator color={palette.accent} />
          <Text style={styles.hint}>正在加载会话…</Text>
        </View>
      </Screen>
    )
  }

  if (conversationsQuery.isError) {
    return (
      <Screen>
        <View style={styles.center}>
          <Text style={styles.hint}>会话加载失败</Text>
          <Pressable
            style={styles.retry}
            onPress={() => void conversationsQuery.refetch()}
            accessibilityRole="button"
          >
            <Text style={styles.retryText}>重试</Text>
          </Pressable>
        </View>
      </Screen>
    )
  }

  return (
    <Screen>
      <View style={styles.header}>
        <View>
          <Text style={styles.title}>消息</Text>
          <Text style={styles.subtitle}>
            {unreadTotal > 0 ? `${unreadTotal} 条未读` : '暂无未读消息'}
          </Text>
        </View>
        <Link href="/friends" style={styles.headerLink}>
          好友
        </Link>
      </View>

      <FlatList
        data={conversations}
        keyExtractor={(item) => item.peerId}
        contentContainerStyle={conversations.length === 0 ? styles.emptyContainer : undefined}
        refreshControl={
          <RefreshControl
            refreshing={conversationsQuery.isRefetching}
            onRefresh={() => void conversationsQuery.refetch()}
            tintColor={palette.accent}
          />
        }
        ListEmptyComponent={
          <View style={styles.center}>
            <Text style={styles.hint}>还没有会话</Text>
            <Text style={styles.hintSmall}>去好友页发起一段对话吧</Text>
          </View>
        }
        renderItem={({ item }) => {
          const friend = friendsById.get(item.peerId)
          const lastMessage = lastMessages.get(item.peerId) ?? null
          const preview = formatMessagePreview(lastMessage?.content)
          const isMine = lastMessage !== null && lastMessage.senderId === selfUserId

          return (
            <ConversationRow
              conversation={item}
              name={friend ? getFriendDisplayName(friend) : '未知用户'}
              avatarUrl={friend?.avatarUrl ?? null}
              preview={preview === '' ? '暂无消息' : `${isMine ? '我：' : ''}${preview}`}
              onPress={() => {
                router.push({ pathname: '/chat/[peerId]', params: { peerId: item.peerId } })
              }}
            />
          )
        }}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
      />
    </Screen>
  )
}

type ConversationRowProps = {
  conversation: Conversation
  name: string
  avatarUrl: string | null
  preview: string
  onPress: () => void
}

function ConversationRow({
  conversation,
  name,
  avatarUrl,
  preview,
  onPress
}: ConversationRowProps): React.JSX.Element {
  const hasUnread = conversation.unreadCount > 0

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
    >
      <View>
        <Avatar avatarUrl={avatarUrl} size={48} />
        {hasUnread ? (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{formatBadgeCount(conversation.unreadCount)}</Text>
          </View>
        ) : null}
      </View>

      <View style={styles.rowBody}>
        <View style={styles.rowTop}>
          <Text style={styles.name} numberOfLines={1}>
            {name}
          </Text>
          <Text style={styles.time}>{formatConversationTime(conversation.lastActivityAt)}</Text>
        </View>
        <View style={styles.rowBottom}>
          <Text style={[styles.preview, hasUnread && styles.previewUnread]} numberOfLines={1}>
            {preview}
          </Text>
          <View style={styles.flags}>
            {conversation.isPinned ? <Text style={styles.flag}>置顶</Text> : null}
            {conversation.isMuted ? <Text style={styles.flag}>静音</Text> : null}
          </View>
        </View>
      </View>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: spacing.md
  },
  title: {
    color: palette.text,
    fontSize: fontSize.title,
    fontWeight: '700'
  },
  subtitle: {
    color: palette.textMuted,
    fontSize: fontSize.caption,
    marginTop: spacing.xs
  },
  headerLink: {
    color: palette.accent,
    fontSize: fontSize.body,
    fontWeight: '600',
    paddingVertical: spacing.xs
  },
  row: {
    flexDirection: 'row',
    gap: spacing.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
    backgroundColor: palette.surface,
    borderRadius: radius.md
  },
  rowPressed: {
    backgroundColor: palette.surfaceMuted
  },
  rowBody: {
    flex: 1,
    justifyContent: 'center',
    gap: spacing.xs
  },
  rowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm
  },
  rowBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm
  },
  name: {
    flex: 1,
    color: palette.text,
    fontSize: fontSize.subtitle,
    fontWeight: '600'
  },
  time: {
    color: palette.textMuted,
    fontSize: fontSize.caption
  },
  preview: {
    flex: 1,
    color: palette.textMuted,
    fontSize: fontSize.body
  },
  previewUnread: {
    color: palette.text
  },
  flags: {
    flexDirection: 'row',
    gap: spacing.xs
  },
  flag: {
    color: palette.textMuted,
    fontSize: fontSize.caption,
    backgroundColor: palette.surfaceMuted,
    paddingHorizontal: spacing.sm,
    paddingVertical: 1,
    borderRadius: radius.pill,
    overflow: 'hidden'
  },
  badge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 20,
    height: 20,
    paddingHorizontal: 5,
    borderRadius: radius.pill,
    backgroundColor: palette.danger,
    alignItems: 'center',
    justifyContent: 'center'
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: fontSize.caption,
    fontWeight: '700'
  },
  separator: {
    height: spacing.sm
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm
  },
  emptyContainer: {
    flexGrow: 1
  },
  hint: {
    color: palette.textMuted,
    fontSize: fontSize.body
  },
  hintSmall: {
    color: palette.textMuted,
    fontSize: fontSize.caption
  },
  retry: {
    marginTop: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: palette.accentSoft
  },
  retryText: {
    color: palette.accent,
    fontSize: fontSize.body,
    fontWeight: '600'
  }
})
