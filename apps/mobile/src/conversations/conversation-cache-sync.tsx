import { useEffect, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'

import { useAuthStore } from '@/auth/auth-store'
import { friendQueryKeys } from '@/friends/friends-query'
import { subscribeAppSocketEvents } from '@/socket/socket-event-bus'
import { conversationQueryKeys, useConversationCacheUpdater } from './conversations-query'

/**
 * Socket 业务事件 → Query 缓存。
 *
 * 挂在全局 Provider 内，保证无论当前在哪个页面，会话列表缓存都能被增量更新；
 * 不直接渲染任何内容，所以返回 null。
 */
export function ConversationCacheSync(): null {
  const queryClient = useQueryClient()
  const updater = useConversationCacheUpdater()
  const selfUserId = useAuthStore((state) => state.user?.id ?? null)

  // 用 ref 保存最新值：只有 queryClient 变化时才需要重新订阅
  const selfUserIdRef = useRef(selfUserId)
  const updaterRef = useRef(updater)

  useEffect(() => {
    selfUserIdRef.current = selfUserId
    updaterRef.current = updater
  })

  useEffect(
    () =>
      subscribeAppSocketEvents((event) => {
        switch (event.type) {
          case 'message:new':
            updaterRef.current.onMessageReceived(event.message, selfUserIdRef.current)
            break
          case 'conversation:read':
            updaterRef.current.onConversationRead(event.payload.peerId, {
              lastReadAt: event.payload.lastReadAt,
              lastReadMessageId: event.payload.lastReadMessageId,
              unreadCount: event.payload.unreadCount
            })
            break
          case 'conversation:updated':
            updaterRef.current.onConversationUpdated(event.payload.conversation)
            break
          case 'friend:accepted':
            // 新好友需要刷新好友列表与会话列表（可能已创建会话）
            void queryClient.invalidateQueries({ queryKey: friendQueryKeys.list })
            void queryClient.invalidateQueries({ queryKey: conversationQueryKeys.list })
            break
          case 'presence:update':
            // 在线状态暂未在会话列表展示，保留分支以便后续接入
            break
        }
      }),
    [queryClient]
  )

  return null
}
