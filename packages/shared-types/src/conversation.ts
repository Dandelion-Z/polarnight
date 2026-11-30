/**
 * 会话状态相关的 API 契约。
 *
 * 会话以 (user_id, peer_id) 为键：普通聊天双方各一行，自我聊天 peer_id = user_id。
 * 字段以服务端 `apps/server/src/services/conversationService.ts` 为准；
 * 未读数不落库，由服务端的最后已读位置与消息表实时聚合得出。
 */

export type ConversationItem = {
  peerId: string
  isPinned: boolean
  isMuted: boolean
  isHidden: boolean
  /** 最近一条消息时间；没有消息时为 null */
  lastMessageAt: string | null
  /** 最近一条消息主键；没有消息时为 null */
  lastMessageId: string | null
  /** 最近一次活动时间（发送/接收消息或打开会话），服务端保证非 null */
  lastActivityAt: string
  lastOpenedAt: string | null
  lastReadAt: string | null
  lastReadMessageId: string | null
  createdAt: string
  updatedAt: string
  /** 乐观并发控制版本号（十进制字符串） */
  version: string
}

/** 会话列表项：会话状态 + 由消息聚合出的未读数量 */
export type Conversation = ConversationItem & {
  /** 对方发给我的、位于最后已读位置之后的未读条数；自我聊天恒为 0 */
  unreadCount: number
}

/** GET /api/conversations 的数据部分 */
export type ConversationListResult = {
  conversations: Conversation[]
  /** 当前用户所有可见会话的未读总数 */
  unreadTotal: number
}

export type ConversationsResponse = {
  success: true
  conversations: Conversation[]
  unreadTotal: number
}

export type ConversationResponse = {
  success: true
  conversation: Conversation
}

/** 服务端会话状态中允许客户端修改的三个开关 */
export type ConversationStateChanges = {
  isPinned?: boolean
  isMuted?: boolean
  isHidden?: boolean
}

/** PATCH /api/conversations/:peerId：必须携带上次读到的 version */
export type UpdateConversationRequest = ConversationStateChanges & {
  version: string
}

/** POST /api/conversations/:peerId/read */
export type MarkConversationReadRequest = {
  /** 服务端消息主键（messages.id，十进制字符串） */
  lastReadMessageId: string
}

/** 标记已读后的权威位置与该会话当前未读数量 */
export type ConversationReadState = {
  lastReadAt: string | null
  lastReadMessageId: string | null
  unreadCount: number
}

export type MarkConversationReadResponse = {
  success: true
  data: ConversationReadState
}
