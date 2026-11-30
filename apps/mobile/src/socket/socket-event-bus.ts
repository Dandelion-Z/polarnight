import type {
  ConversationReadPayload,
  ConversationUpdatedPayload,
  FriendAcceptedPayload,
  MessageItem,
  PresenceUpdatePayload,
  SessionRevokedPayload
} from '@polarnight/shared-types'

/**
 * 应用层 Socket 事件总线。
 *
 * 连接管理（socket-manager）只关心状态；业务事件在这里汇总后分发给
 * TanStack Query 层，避免 UI 组件直接持有 socket 实例。
 */
export type AppSocketEvent =
  | { type: 'message:new'; message: MessageItem }
  | { type: 'conversation:read'; payload: ConversationReadPayload }
  | { type: 'conversation:updated'; payload: ConversationUpdatedPayload }
  | { type: 'friend:accepted'; payload: FriendAcceptedPayload }
  | { type: 'presence:update'; payload: PresenceUpdatePayload }

export type AppSocketEventListener = (event: AppSocketEvent) => void

const listeners = new Set<AppSocketEventListener>()

/** 订阅业务事件；返回取消订阅函数 */
export function subscribeAppSocketEvents(listener: AppSocketEventListener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** 由 socket 实例层收到事件后调用；监听器异常互不影响 */
export function emitAppSocketEvent(event: AppSocketEvent): void {
  for (const listener of [...listeners]) {
    try {
      listener(event)
    } catch {
      // 单个订阅方异常不影响其它订阅方与连接
    }
  }
}

/** 仅测试使用：清空订阅，避免用例之间互相污染 */
export function resetAppSocketListeners(): void {
  listeners.clear()
}

export type { SessionRevokedPayload }
