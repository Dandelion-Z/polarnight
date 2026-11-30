import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { router, useLocalSearchParams } from 'expo-router'
import {
  ActivityIndicator,
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View
} from 'react-native'
import * as Crypto from 'expo-crypto'
import { useQueryClient } from '@tanstack/react-query'
import type { MessageItem } from '@polarnight/shared-types'
import { getFriendDisplayName } from '@polarnight/shared-utils'

import { Avatar } from '@/components/avatar'
import { Screen } from '@/components/screen'
import { fontSize, palette, radius, spacing } from '@/config/theme'
import { useAuthStore } from '@/auth/auth-store'
import { getApiClient } from '@/lib/api-client'
import { useFriendsQuery } from '@/friends/friends-query'
import { conversationQueryKeys, type ConversationsData } from '@/conversations/conversations-query'
import { applyConversationRead } from '@/conversations/conversation-cache'
import { formatClockTime } from '@/conversations/conversation-format'
import { subscribeAppSocketEvents } from '@/socket/socket-event-bus'
import { socketManager } from '@/socket/socket-instance'
import type { SocketStatus } from '@/socket/socket-events'
import { buildChatList, type ChatListItem } from '@/messages/message-groups'
import { EMOJI_OPTIONS, insertEmoji } from '@/messages/emoji'
import { createReadReporter } from '@/messages/read-reporter'
import {
  sendTextMessage,
  useLoadOlderMessagesMutation,
  useMessageCacheWriter,
  useMessageHistoryQuery
} from '@/messages/messages-query'

/** 客户端待发/失败消息（服务端尚未落库，因此不进 Query 缓存） */
type PendingMessage = {
  messageId: string
  content: string
  createdAt: string
  status: 'sending' | 'failed'
  error?: string
}

type PendingItem = { type: 'pending'; key: string; message: PendingMessage }
type ListItem = ChatListItem | PendingItem

const MAX_MESSAGE_LENGTH = 2000
/** inverted 列表里 offset 0 即底部；留一点容差避免误判 */
const BOTTOM_THRESHOLD = 60

export default function ChatScreen(): React.JSX.Element {
  const { peerId } = useLocalSearchParams<{ peerId: string }>()
  const queryClient = useQueryClient()
  const selfUserId = useAuthStore((state) => state.user?.id ?? null)
  const friendsQuery = useFriendsQuery()
  const historyQuery = useMessageHistoryQuery(peerId)
  const loadOlder = useLoadOlderMessagesMutation(peerId)
  const appendToCache = useMessageCacheWriter(peerId)

  const [input, setInput] = useState('')
  const [selection, setSelection] = useState({ start: 0, end: 0 })
  const [emojiOpen, setEmojiOpen] = useState(false)
  const [pending, setPending] = useState<PendingMessage[]>([])
  const [status, setStatus] = useState<SocketStatus>(socketManager.status)
  const [atBottom, setAtBottom] = useState(true)
  const [unseenCount, setUnseenCount] = useState(0)

  const listRef = useRef<FlatList<ListItem>>(null)
  const inputRef = useRef<React.ComponentRef<typeof TextInput>>(null)
  const atBottomRef = useRef(true)

  const friend = (friendsQuery.data ?? []).find((item) => item.id === peerId)
  const messages = useMemo(() => historyQuery.data?.messages ?? [], [historyQuery.data])

  // 已读上报合并器：连续消息只上报最新一条（惰性创建，整个页面生命周期内唯一）
  const [reporter] = useState(() =>
    createReadReporter({
      markRead: (targetPeerId, messageId) =>
        getApiClient().conversations.markRead(targetPeerId, messageId),
      // 已读结果直接写回会话缓存：未读数立即归零，无需重新拉取列表
      onState: (targetPeerId, state) => {
        queryClient.setQueryData<ConversationsData>(conversationQueryKeys.list, (current) => {
          if (!current) {
            return current
          }
          const conversations =
            applyConversationRead(current.conversations, targetPeerId, state) ??
            current.conversations
          return {
            conversations,
            unreadTotal: conversations.reduce((sum, item) => sum + item.unreadCount, 0)
          }
        })
      }
    })
  )

  // 进入会话：告知服务端会话已打开（更新 last_opened_at），并刷新会话列表顺序
  useEffect(() => {
    let cancelled = false

    void (async () => {
      try {
        await getApiClient().conversations.open(peerId)
      } catch {
        // 打开会话失败不阻塞聊天；下次刷新会话列表会自动纠正
      }
      if (!cancelled) {
        void queryClient.invalidateQueries({ queryKey: conversationQueryKeys.list })
      }
    })()

    return () => {
      cancelled = true
    }
  }, [peerId, queryClient])

  // 卸载：冲掉待上报的已读、刷新会话列表（返回列表时最后消息与未读数正确）
  useEffect(
    () => () => {
      void reporter.flush()
      void queryClient.invalidateQueries({ queryKey: conversationQueryKeys.list })
      void queryClient.invalidateQueries({ queryKey: conversationQueryKeys.lastMessage(peerId) })
    },
    [peerId, queryClient, reporter]
  )

  useEffect(() => socketManager.subscribe(setStatus), [])

  // 新消息：写入缓存；不在底部时累计“新消息”提示
  useEffect(
    () =>
      subscribeAppSocketEvents((event) => {
        if (event.type !== 'message:new') {
          return
        }

        const message = event.message
        const belongsHere =
          message.senderId === peerId ||
          (message.senderId === selfUserId && message.receiverId === peerId)

        if (!belongsHere) {
          return
        }

        appendToCache(message)

        if (!atBottomRef.current) {
          setUnseenCount((count) => count + 1)
        }
      }),
    [appendToCache, peerId, selfUserId]
  )

  // 已读上报：最后一条消息变化即排队（合并窗口内只发一次）
  const latestMessageId = messages.length > 0 ? messages[messages.length - 1]?.id : undefined

  useEffect(() => {
    if (!latestMessageId || status !== 'connected') {
      return
    }
    reporter.report(peerId, latestMessageId)
  }, [latestMessageId, peerId, reporter, status])

  function scrollToBottom(animated = true): void {
    listRef.current?.scrollToOffset({ offset: 0, animated })
  }

  function handleScroll(event: { nativeEvent: { contentOffset: { y: number } } }): void {
    const next = event.nativeEvent.contentOffset.y <= BOTTOM_THRESHOLD
    atBottomRef.current = next
    setAtBottom(next)
    if (next && unseenCount !== 0) {
      setUnseenCount(0)
    }
  }

  function updatePending(messageId: string, patch: Partial<PendingMessage>): void {
    setPending((current) =>
      current.map((item) => (item.messageId === messageId ? { ...item, ...patch } : item))
    )
  }

  async function deliver(message: PendingMessage): Promise<void> {
    const ack = await sendTextMessage(peerId, message.messageId, message.content)

    if (ack.ok) {
      setPending((current) => current.filter((item) => item.messageId !== message.messageId))
      appendToCache(ack.message)
      if (atBottomRef.current) {
        scrollToBottom()
      }
      return
    }

    updatePending(message.messageId, { status: 'failed', error: ack.message })
  }

  const handleSend = useCallback((): void => {
    const content = input.trim()

    if (content === '' || content.length > MAX_MESSAGE_LENGTH) {
      return
    }

    const message: PendingMessage = {
      messageId: Crypto.randomUUID(),
      content,
      createdAt: new Date().toISOString(),
      status: 'sending'
    }

    setInput('')
    setSelection({ start: 0, end: 0 })
    setPending((current) => [...current, message])
    void deliver(message)
    scrollToBottom()
    // deliver/appendToCache 每次渲染都是新引用，但发送动作只依赖 peerId 与输入
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [input, peerId])

  function handleRetry(message: PendingMessage): void {
    updatePending(message.messageId, { status: 'sending', error: undefined })
    void deliver({ ...message, status: 'sending' })
  }

  const handleLoadOlder = useCallback((): void => {
    const cursor = historyQuery.data?.nextCursor
    if (!cursor || !historyQuery.data?.hasMore || loadOlder.isPending || historyQuery.isPending) {
      return
    }
    loadOlder.mutate(cursor)
  }, [historyQuery.data, loadOlder, historyQuery.isPending])

  function handleEmojiPress(emoji: string): void {
    const result = insertEmoji(input, emoji, selection, MAX_MESSAGE_LENGTH)
    if (!result.ok) {
      return
    }

    setInput(result.value.text)
    const caret = result.value.caret
    setSelection({ start: caret, end: caret })
    // 保持输入框焦点：连续点选多个表情时不需要重新点输入框
    inputRef.current?.focus()
  }

  function toggleEmoji(): void {
    if (!emojiOpen) {
      Keyboard.dismiss()
    }
    setEmojiOpen((open) => !open)
  }

  const listData: ListItem[] = useMemo(
    () => [
      ...pending
        .slice()
        .reverse()
        .map((message) => ({
          type: 'pending' as const,
          key: `pending-${message.messageId}`,
          message
        })),
      ...buildChatList(messages, selfUserId)
    ],
    [messages, pending, selfUserId]
  )

  const disconnected = status !== 'connected'

  return (
    <Screen scrollable={false}>
      <View style={styles.header}>
        <Pressable
          onPress={() => {
            router.back()
          }}
          accessibilityRole="button"
          style={styles.back}
        >
          <Text style={styles.backText}>返回</Text>
        </Pressable>
        <Avatar avatarUrl={friend?.avatarUrl ?? null} size={36} />
        <Text style={styles.headerName} numberOfLines={1}>
          {friend ? getFriendDisplayName(friend) : '未知用户'}
        </Text>
      </View>

      {disconnected ? (
        <Text style={styles.banner}>
          {status === 'replaced'
            ? '当前设备连接已被新连接替换'
            : status === 'revoked'
              ? '登录状态已失效，请重新登录'
              : '连接已断开，正在尝试恢复…'}
        </Text>
      ) : null}

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 8 : 0}
      >
        {historyQuery.isPending ? (
          <View style={styles.center}>
            <ActivityIndicator color={palette.accent} />
            <Text style={styles.hint}>正在加载消息…</Text>
          </View>
        ) : historyQuery.isError ? (
          <View style={styles.center}>
            <Text style={styles.hint}>消息加载失败</Text>
            <Pressable
              style={styles.retry}
              accessibilityRole="button"
              onPress={() => void historyQuery.refetch()}
            >
              <Text style={styles.retryText}>重试</Text>
            </Pressable>
          </View>
        ) : (
          <View style={styles.flex}>
            <FlatList
              ref={listRef}
              data={listData}
              inverted
              keyExtractor={(item) => item.key}
              contentContainerStyle={styles.listContent}
              onScroll={handleScroll}
              scrollEventThrottle={16}
              onEndReached={handleLoadOlder}
              onEndReachedThreshold={0.4}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
              ListFooterComponent={
                loadOlder.isPending ? (
                  <ActivityIndicator color={palette.accent} style={styles.listLoading} />
                ) : !historyQuery.data?.hasMore && messages.length > 0 ? (
                  <Text style={styles.listEnd}>没有更早的消息了</Text>
                ) : undefined
              }
              renderItem={({ item }) => {
                if (item.type === 'day') {
                  return <DaySeparator label={item.label} />
                }
                if (item.type === 'pending') {
                  return (
                    <PendingBubble
                      message={item.message}
                      onRetry={() => handleRetry(item.message)}
                    />
                  )
                }
                return <MessageBubble message={item.message} mine={item.mine} />
              }}
            />

            {!atBottom && unseenCount > 0 ? (
              <Pressable
                style={styles.newMessages}
                onPress={() => {
                  scrollToBottom()
                  setUnseenCount(0)
                }}
                accessibilityRole="button"
              >
                <Text style={styles.newMessagesText}>{unseenCount} 条新消息</Text>
              </Pressable>
            ) : null}
          </View>
        )}

        {emojiOpen ? (
          <View style={styles.emojiPanel}>
            <FlatList
              data={EMOJI_OPTIONS}
              keyExtractor={(emoji) => emoji}
              numColumns={8}
              keyboardShouldPersistTaps="always"
              contentContainerStyle={styles.emojiList}
              renderItem={({ item }) => (
                <Pressable
                  style={styles.emojiItem}
                  onPress={() => handleEmojiPress(item)}
                  accessibilityRole="button"
                  accessibilityLabel={`插入表情 ${item}`}
                >
                  <Text style={styles.emojiText}>{item}</Text>
                </Pressable>
              )}
            />
          </View>
        ) : null}

        <View style={styles.inputBar}>
          <Pressable
            style={styles.emojiToggle}
            onPress={toggleEmoji}
            accessibilityRole="button"
            accessibilityLabel="表情"
            accessibilityState={{ expanded: emojiOpen }}
          >
            <Text style={styles.emojiToggleText}>🙂</Text>
          </Pressable>
          <TextInput
            ref={inputRef}
            style={styles.input}
            value={input}
            onChangeText={setInput}
            onSelectionChange={(event) => setSelection(event.nativeEvent.selection)}
            selection={selection}
            placeholder={disconnected ? '连接断开中，消息暂不可发送' : '输入消息…'}
            placeholderTextColor={palette.textMuted}
            maxLength={MAX_MESSAGE_LENGTH}
            multiline
          />
          <Pressable
            accessibilityRole="button"
            onPress={handleSend}
            disabled={input.trim() === '' || input.length > MAX_MESSAGE_LENGTH}
            style={({ pressed }) => [
              styles.send,
              (input.trim() === '' || input.length > MAX_MESSAGE_LENGTH) && styles.sendDisabled,
              pressed && styles.sendPressed
            ]}
          >
            <Text style={styles.sendText}>发送</Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </Screen>
  )
}

function DaySeparator({ label }: { label: string }): React.JSX.Element {
  return (
    <View style={styles.dayRow}>
      <Text style={styles.dayText}>{label}</Text>
    </View>
  )
}

function MessageBubble({
  message,
  mine
}: {
  message: MessageItem
  mine: boolean
}): React.JSX.Element {
  return (
    <View style={[styles.bubbleRow, mine ? styles.bubbleRowMine : null]}>
      <View style={[styles.bubble, mine ? styles.bubbleMine : styles.bubbleTheirs]}>
        <Text style={styles.bubbleText}>{message.content}</Text>
        <Text style={styles.bubbleTime}>{formatClockTime(message.createdAt)}</Text>
      </View>
    </View>
  )
}

function PendingBubble({
  message,
  onRetry
}: {
  message: PendingMessage
  onRetry: () => void
}): React.JSX.Element {
  const failed = message.status === 'failed'

  return (
    <View style={[styles.bubbleRow, styles.bubbleRowMine]}>
      <View style={[styles.bubble, styles.bubbleMine, failed && styles.bubbleFailed]}>
        <Text style={styles.bubbleText}>{message.content}</Text>
        {failed ? (
          <Pressable onPress={onRetry} accessibilityRole="button" style={styles.retryRow}>
            <Text style={styles.failedText}>{message.error ?? '发送失败'}</Text>
            <Text style={styles.retryLink}>点击重试</Text>
          </Pressable>
        ) : (
          <View style={styles.retryRow}>
            <ActivityIndicator size="small" color={palette.textMuted} />
            <Text style={styles.pendingText}>发送中…</Text>
          </View>
        )}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.sm
  },
  back: {
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: palette.surfaceMuted
  },
  backText: {
    color: palette.accent,
    fontSize: fontSize.body,
    fontWeight: '600'
  },
  headerName: {
    flex: 1,
    color: palette.text,
    fontSize: fontSize.subtitle,
    fontWeight: '700'
  },
  banner: {
    color: palette.warning,
    fontSize: fontSize.caption,
    marginBottom: spacing.sm
  },
  listContent: {
    paddingVertical: spacing.sm,
    gap: spacing.sm
  },
  listLoading: {
    marginVertical: spacing.md
  },
  listEnd: {
    color: palette.textMuted,
    fontSize: fontSize.caption,
    textAlign: 'center',
    marginVertical: spacing.md
  },
  dayRow: {
    alignItems: 'center',
    marginVertical: spacing.xs
  },
  dayText: {
    color: palette.textMuted,
    fontSize: fontSize.caption,
    backgroundColor: palette.surfaceMuted,
    paddingHorizontal: spacing.md,
    paddingVertical: 2,
    borderRadius: radius.pill,
    overflow: 'hidden'
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm
  },
  hint: {
    color: palette.textMuted,
    fontSize: fontSize.body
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
  },
  newMessages: {
    position: 'absolute',
    bottom: spacing.md,
    alignSelf: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xs,
    borderRadius: radius.pill,
    backgroundColor: palette.accent
  },
  newMessagesText: {
    color: '#FFFFFF',
    fontSize: fontSize.caption,
    fontWeight: '700'
  },
  emojiPanel: {
    height: 220,
    marginTop: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: palette.surface
  },
  emojiList: {
    padding: spacing.sm
  },
  emojiItem: {
    flex: 1,
    aspectRatio: 1,
    alignItems: 'center',
    justifyContent: 'center'
  },
  emojiText: {
    fontSize: 24
  },
  bubbleRow: {
    flexDirection: 'row',
    justifyContent: 'flex-start'
  },
  bubbleRowMine: {
    justifyContent: 'flex-end'
  },
  bubble: {
    maxWidth: '78%',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.lg,
    gap: 2
  },
  bubbleMine: {
    backgroundColor: palette.accentSoft
  },
  bubbleTheirs: {
    backgroundColor: palette.surface
  },
  bubbleFailed: {
    borderWidth: 1,
    borderColor: palette.danger
  },
  bubbleText: {
    color: palette.text,
    fontSize: fontSize.body,
    lineHeight: 21
  },
  bubbleTime: {
    color: palette.textMuted,
    fontSize: 10,
    alignSelf: 'flex-end'
  },
  retryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    alignSelf: 'flex-end'
  },
  pendingText: {
    color: palette.textMuted,
    fontSize: 10
  },
  failedText: {
    color: palette.danger,
    fontSize: 10
  },
  retryLink: {
    color: palette.accent,
    fontSize: 10,
    fontWeight: '600'
  },
  inputBar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: spacing.sm,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: palette.border
  },
  emojiToggle: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    backgroundColor: palette.surface,
    alignItems: 'center',
    justifyContent: 'center'
  },
  emojiToggleText: {
    fontSize: 20
  },
  input: {
    flex: 1,
    maxHeight: 120,
    minHeight: 40,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: palette.surface,
    color: palette.text,
    fontSize: fontSize.body
  },
  send: {
    paddingHorizontal: spacing.lg,
    height: 40,
    borderRadius: radius.md,
    backgroundColor: palette.accent,
    alignItems: 'center',
    justifyContent: 'center'
  },
  sendPressed: {
    opacity: 0.8
  },
  sendDisabled: {
    backgroundColor: palette.surfaceMuted
  },
  sendText: {
    color: '#FFFFFF',
    fontSize: fontSize.body,
    fontWeight: '700'
  }
})
