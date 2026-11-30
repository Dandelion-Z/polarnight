import type {
  Conversation,
  ConversationReadState,
  ConversationsResponse,
  ConversationResponse,
  ConversationStateChanges,
  MarkConversationReadResponse
} from '@polarnight/shared-types'
import type { AuthedRequest } from './friends'

/**
 * 会话 API 的 DTO 由 @polarnight/shared-types 统一维护，这里只负责发起请求。
 * 桌面端历史命名 `ServerConversation` 保留为别名，避免大面积改动调用点。
 */
export type {
  ConversationReadState,
  ConversationsResponse,
  ConversationResponse,
  ConversationStateChanges,
  MarkConversationReadResponse
}

/** 服务端 user_conversations 的一行 + 未读数量（= shared-types 的 Conversation） */
export type ServerConversation = Conversation

/**
 * 拉取服务端会话状态与未读统计。
 * 未读以 PostgreSQL 的已读位置为准，本地 SQLite 只作为离线兜底。
 */
export async function getConversations(
  requestWithAuth: AuthedRequest,
  options: { includeHidden?: boolean; signal?: AbortSignal } = {}
): Promise<ConversationsResponse> {
  const includeHidden = options.includeHidden === true ? 'true' : 'false'
  const query = `?includeHidden=${includeHidden}`

  return requestWithAuth<ConversationsResponse>(
    `/api/conversations${query}`,
    options.signal ? { signal: options.signal } : undefined
  )
}

/**
 * 上报“已读到哪条消息”。
 * 服务端会用消息的真实 (created_at, id) 校验归属并只允许向前推进；
 * 这里传入的是服务端消息主键（本地 ChatMessage.serverId）。
 */
export async function markConversationReadOnServer(
  requestWithAuth: AuthedRequest,
  peerId: string,
  lastReadMessageId: string
): Promise<ConversationReadState> {
  const response = await requestWithAuth<MarkConversationReadResponse>(
    `/api/conversations/${encodeURIComponent(peerId)}/read`,
    {
      method: 'POST',
      body: { lastReadMessageId }
    }
  )

  return response.data
}

/**
 * 打开/创建与某个好友（或自己）的会话。
 * 服务端会更新 last_opened_at 并清除本侧隐藏位，返回最新的会话状态。
 */
export async function openConversationOnServer(
  requestWithAuth: AuthedRequest,
  peerId: string
): Promise<ServerConversation> {
  const response = await requestWithAuth<ConversationResponse>(
    `/api/conversations/${encodeURIComponent(peerId)}/open`,
    { method: 'POST' }
  )

  return response.conversation
}

/**
 * 修改会话的置顶 / 免打扰 / 隐藏状态。
 * 必须携带上次读到的 version 做乐观并发控制；冲突时服务端返回 409。
 */
export async function updateConversationOnServer(
  requestWithAuth: AuthedRequest,
  peerId: string,
  changes: ConversationStateChanges,
  version: string
): Promise<ServerConversation> {
  const response = await requestWithAuth<ConversationResponse>(
    `/api/conversations/${encodeURIComponent(peerId)}`,
    {
      method: 'PATCH',
      body: { ...changes, version }
    }
  )

  return response.conversation
}
