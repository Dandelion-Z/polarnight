import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import type { Conversation, ConversationItem, MessageItem } from '@polarnight/shared-types'

import { getApiClient } from '@/lib/api-client'
import {
  applyConversationRead,
  replaceConversation,
  touchConversationFromMessage
} from './conversation-cache'

/**
 * 会话列表缓存。
 *
 * 会话 DTO 只有 peerId，没有昵称/头像/最后一条消息内容：
 * - 昵称、头像、备注来自好友列表缓存（`['friends','list']`）；
 * - 最后一条消息通过 `GET /api/messages/:friendId?limit=1` 单独取（服务端默认返回最新页，倒序）。
 */
export const conversationQueryKeys = {
  list: ['conversations', 'list'] as const,
  lastMessage: (peerId: string) => ['messages', 'last', peerId] as const
}

export type ConversationsData = {
  conversations: Conversation[]
  unreadTotal: number
}

export function useConversationsQuery() {
  return useQuery({
    queryKey: conversationQueryKeys.list,
    queryFn: () => getApiClient().conversations.list()
  })
}

/** 每个会话取最近 1 条消息作为预览；用 useQueries 并行，失败不影响列表其他部分 */
export function useLastMessages(peerIds: string[]) {
  return useQueries({
    queries: peerIds.map((peerId) => ({
      queryKey: conversationQueryKeys.lastMessage(peerId),
      queryFn: async (): Promise<MessageItem | null> => {
        const page = await getApiClient().messages.history(peerId, { limit: 1 })
        return page.messages[0] ?? null
      },
      staleTime: 60_000,
      retry: 1
    })),
    combine: (results) => {
      const map = new Map<string, MessageItem | null>()
      results.forEach((result, index) => {
        const peerId = peerIds[index]
        if (peerId) {
          map.set(peerId, result.data ?? null)
        }
      })
      return map
    }
  })
}

/**
 * Socket 事件 → 会话缓存。
 * 只有列表已经加载过才就地改写，否则不主动发起额外请求。
 */
export function useConversationCacheUpdater() {
  const queryClient = useQueryClient()

  return {
    onMessageReceived(message: MessageItem, selfUserId: string | null): void {
      queryClient.setQueryData<ConversationsData>(conversationQueryKeys.list, (current) => {
        if (!current) {
          return current
        }
        const conversations =
          touchConversationFromMessage(current.conversations, message, selfUserId) ??
          current.conversations
        return { conversations, unreadTotal: totalOf(conversations) }
      })

      void queryClient.invalidateQueries({
        queryKey: conversationQueryKeys.lastMessage(
          message.senderId === selfUserId ? message.receiverId : message.senderId
        )
      })
    },

    onConversationRead(peerId: string, state: Parameters<typeof applyConversationRead>[2]): void {
      queryClient.setQueryData<ConversationsData>(conversationQueryKeys.list, (current) => {
        if (!current) {
          return current
        }
        const conversations = applyConversationRead(current.conversations, peerId, state) ?? []
        return { conversations, unreadTotal: totalOf(conversations) }
      })
    },

    onConversationUpdated(conversation: ConversationItem): void {
      queryClient.setQueryData<ConversationsData>(conversationQueryKeys.list, (current) => {
        if (!current) {
          return current
        }
        const conversations =
          replaceConversation(current.conversations, conversation) ?? current.conversations
        return { conversations, unreadTotal: totalOf(conversations) }
      })
    }
  }
}

function totalOf(list: Conversation[]): number {
  return list.reduce((sum, conversation) => sum + conversation.unreadCount, 0)
}
