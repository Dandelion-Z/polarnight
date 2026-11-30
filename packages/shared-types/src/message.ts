/**
 * 消息相关的 API 契约与 Socket.IO 事件负载。
 *
 * 字段以服务端 `apps/server/src/services/messageService.ts` 与
 * `apps/server/src/socket/messageHandler.ts` 为准。
 */

/** 一条服务端消息 */
export type MessageItem = {
  /** 服务端自增主键（十进制字符串），跨会话排序 / 已读定位使用 */
  id: string
  /** 客户端生成的 UUID，用于幂等去重 */
  messageId: string
  senderId: string
  receiverId: string
  content: string
  /** 服务端创建的微秒精度时间（ISO 字符串） */
  createdAt: string
}

/** 历史消息分页结果 */
export type MessageHistoryPage = {
  /** 按接口约定的方向排序后的消息 */
  messages: MessageItem[]
  hasMore: boolean
  nextCursor: string | null
}

export type MessageHistoryResponse = {
  success: true
  data: MessageHistoryPage
}

/** message:send 事件负载，ack 由客户端回调接收 */
export type SendMessageInput = {
  toUserId: string
  messageId: string
  content: string
}

/** message:send 的 ACK：成功时带落库后的消息，失败时带错误码与提示文案 */
export type MessageSendAck =
  { ok: true; message: MessageItem } | { ok: false; code: string; message: string }
