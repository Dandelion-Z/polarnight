/**
 * Socket.IO 连接状态与实时事件负载：桌面端与移动端共用同一套语义。
 */

import type { SessionRevokeReason } from './auth.js'
import type { ConversationItem } from './conversation.js'

export type SocketStatus =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'disconnected'
  /** 握手认证失败（Token 无效/过期且 Session 已失效），客户端应停止自动重连、等待重新登录 */
  | 'unauthorized'
  /** 同一 Session 的旧网络连接被新连接替换（例如重复打开窗口），不是被踢下线 */
  | 'replaced'
  /** 该 Session 已被服务端撤销（登出、被移除、改密、重放等），客户端必须清理登录态 */
  | 'revoked'

/**
 * `connection:replaced` 负载：同一 Session 已建立新的连接，当前连接即将断开。
 */
export type ConnectionReplacedPayload = {
  sessionId: string
}

/**
 * `session:revoked` 负载：该设备 Session 已被撤销（数据库事务已提交）。
 */
export type SessionRevokedPayload = {
  sessionId: string
  reason: SessionRevokeReason
  revokedAt: string
}

/**
 * `session:token-expired` 负载：Access Token 到期，服务端即将断开连接；
 * Session 本身仍然有效，客户端刷新 Access Token 后可以重新连接。
 */
export type SessionTokenExpiredPayload = {
  reason: 'token_expired'
}

/**
 * `conversation:read` 负载：某台设备通过 HTTP 标记已读后，同步给同账号其他在线设备。
 * 已读位置只会单调前进，客户端不应因旧事件回退本地状态。
 */
export type ConversationReadPayload = {
  peerId: string
  lastReadAt: string | null
  lastReadMessageId: string | null
  unreadCount: number
}

/**
 * `conversation:updated` 负载：会话设置（置顶/静音/隐藏）变更后的服务端权威结果。
 */
export type ConversationUpdatedPayload = {
  conversation: ConversationItem
}

/**
 * `presence:update` 负载：好友上线/下线。用户在线 = 至少一个有效 Session 存在 Socket 连接。
 */
export type PresenceUpdatePayload = {
  userId: string
  online: boolean
}
