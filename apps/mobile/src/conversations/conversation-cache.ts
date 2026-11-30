import type {
  Conversation,
  ConversationItem,
  ConversationReadState,
  MessageItem
} from '@polarnight/shared-types'

/**
 * 会话缓存的纯函数改写（不依赖 React / TanStack，便于单元测试）。
 *
 * 排序规则必须与服务端保持一致（apps/server/src/services/conversationService.ts:164）：
 * 置顶优先 → 最近活动时间倒序 → peerId 升序。
 */
export function compareConversations(left: Conversation, right: Conversation): number {
  if (left.isPinned !== right.isPinned) {
    return left.isPinned ? -1 : 1
  }

  if (left.lastActivityAt !== right.lastActivityAt) {
    return left.lastActivityAt < right.lastActivityAt ? 1 : -1
  }

  return left.peerId === right.peerId ? 0 : left.peerId < right.peerId ? -1 : 1
}

function sortConversations(list: Conversation[]): Conversation[] {
  return list.slice().sort(compareConversations)
}

/** 已读位置推进：用服务端返回的权威状态覆盖，并重算总数 */
export function applyConversationRead(
  list: Conversation[] | undefined,
  peerId: string,
  state: ConversationReadState
): Conversation[] | undefined {
  if (!list) {
    return list
  }

  return list.map((conversation) =>
    conversation.peerId === peerId
      ? {
          ...conversation,
          lastReadAt: state.lastReadAt,
          lastReadMessageId: state.lastReadMessageId,
          unreadCount: state.unreadCount
        }
      : conversation
  )
}

/**
 * 会话状态（置顶 / 静音 / 隐藏 / 版本）被服务端更新后整体替换。
 * `conversation:updated` 推送的是 ConversationItem（不含 unreadCount），
 * 未读数量沿用本地已有值，避免把角标刷成 0。
 */
export function replaceConversation(
  list: Conversation[] | undefined,
  conversation: ConversationItem
): Conversation[] | undefined {
  if (!list) {
    return list
  }

  const existing = list.find((item) => item.peerId === conversation.peerId)
  const merged: Conversation = {
    ...conversation,
    unreadCount: readUnreadCount(conversation) ?? existing?.unreadCount ?? 0
  }
  const next = existing
    ? list.map((item) => (item.peerId === conversation.peerId ? merged : item))
    : [...list, merged]

  return sortConversations(next)
}

function readUnreadCount(item: ConversationItem): number | undefined {
  if (!('unreadCount' in item)) {
    return undefined
  }
  const value = (item as Conversation).unreadCount
  return typeof value === 'number' ? value : undefined
}

/**
 * 收到新消息后本地推演会话状态：更新最后消息与活动时间，
 * 收到对方消息且非静音时未读数 +1（静音仍计数，但由调用方决定是否隐藏角标）。
 * 最终以服务端返回的列表为准，这里只是避免等待网络时的空窗。
 */
export function touchConversationFromMessage(
  list: Conversation[] | undefined,
  message: MessageItem,
  selfUserId: string | null
): Conversation[] | undefined {
  if (!list || list.length === 0) {
    return list
  }

  const peerId = message.senderId === selfUserId ? message.receiverId : message.senderId
  const isIncoming = message.senderId !== selfUserId

  const exists = list.some((item) => item.peerId === peerId)
  if (!exists) {
    return list
  }

  const next = list.map((conversation) =>
    conversation.peerId === peerId
      ? {
          ...conversation,
          lastMessageAt: message.createdAt,
          lastMessageId: message.id,
          lastActivityAt: message.createdAt,
          unreadCount:
            isIncoming && conversation.peerId !== selfUserId
              ? conversation.unreadCount + 1
              : conversation.unreadCount
        }
      : conversation
  )

  return sortConversations(next)
}

/** 所有可见会话的未读总数（自我聊天恒为 0，服务端已保证） */
export function totalUnread(list: Conversation[] | undefined): number {
  return (list ?? []).reduce((sum, conversation) => sum + conversation.unreadCount, 0)
}
