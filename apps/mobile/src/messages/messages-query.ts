import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { MessageItem } from '@polarnight/shared-types'

import { getApiClient } from '@/lib/api-client'
import { getActiveSocket } from '@/socket/socket-instance'
import {
  appendMessage,
  createHistory,
  emptyHistory,
  prependPage,
  type MessageHistory
} from './message-cache'
import { sendChatMessage, type MessageSendSocket } from './send-message'

/**
 * 单聊消息缓存。
 *
 * 每个会话一份 `MessageHistory`（升序数组 + 分页游标），
 * 历史接口、Socket 推送、发送 ACK 都通过 message-cache 的纯函数合并，天然去重。
 */
export const messageQueryKeys = {
  history: (peerId: string) => ['messages', 'history', peerId] as const
}

const PAGE_SIZE = 30

export function useMessageHistoryQuery(peerId: string) {
  return useQuery({
    queryKey: messageQueryKeys.history(peerId),
    queryFn: async (): Promise<MessageHistory> => {
      const page = await getApiClient().messages.history(peerId, { limit: PAGE_SIZE })
      return createHistory(page)
    }
  })
}

/** 向上滚动加载更早一页；已无更多时由调用方跳过 */
export function useLoadOlderMessagesMutation(peerId: string) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (cursor: string) => {
      const page = await getApiClient().messages.history(peerId, {
        limit: PAGE_SIZE,
        before: cursor
      })
      return page
    },
    onSuccess: (page) => {
      queryClient.setQueryData<MessageHistory>(messageQueryKeys.history(peerId), (current) =>
        prependPage(current ?? emptyHistory, page)
      )
    }
  })
}

/** Socket / ACK 收到的消息写入缓存（重复消息由 mergeMessages 去重） */
export function useMessageCacheWriter(peerId: string) {
  const queryClient = useQueryClient()

  return (message: MessageItem): void => {
    queryClient.setQueryData<MessageHistory>(messageQueryKeys.history(peerId), (current) =>
      appendMessage(current ?? emptyHistory, message)
    )
  }
}

/** 发送文本消息；失败时调用方用同一个 messageId 重试 */
export async function sendTextMessage(
  peerId: string,
  messageId: string,
  content: string
): Promise<ReturnType<typeof sendChatMessage>> {
  return sendChatMessage(
    { toUserId: peerId, messageId, content },
    { getSocket: () => getActiveSocket() as MessageSendSocket | null }
  )
}
