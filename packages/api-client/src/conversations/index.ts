import type { AxiosInstance } from 'axios'
import type {
  Conversation,
  ConversationListResult,
  ConversationReadState,
  ConversationResponse,
  ConversationStateChanges,
  ConversationsResponse,
  MarkConversationReadRequest,
  MarkConversationReadResponse,
  UpdateConversationRequest
} from '@polarnight/shared-types'
import type { RequestOptions } from '../client/types.js'

/** GET /api/conversations 的可选过滤条件 */
export type ListConversationsOptions = RequestOptions & {
  /** 是否连同已隐藏会话一起返回；服务端默认为 false */
  includeHidden?: boolean
}

/** PATCH /api/conversations/:peerId 的入参：至少包含一个状态开关，并携带版本号 */
export type UpdateConversationInput = ConversationStateChanges & {
  /** 上次读到的会话版本（十进制字符串），用于乐观并发控制 */
  version: string
}

/**
 * 会话接口。
 *
 * 会话以 (当前用户, 对方) 为键；自我聊天的 peerId 等于自己的用户 id。
 */
export function createConversationsApi(http: AxiosInstance): ConversationsApi {
  return {
    /** GET /api/conversations */
    async list(options: ListConversationsOptions = {}): Promise<ConversationListResult> {
      const { data } = await http.get<ConversationsResponse>('/api/conversations', {
        params:
          options.includeHidden === undefined
            ? undefined
            : { includeHidden: options.includeHidden },
        signal: options.signal
      })
      return { conversations: data.conversations, unreadTotal: data.unreadTotal }
    },

    /** POST /api/conversations/:peerId/open：记录最近打开时间，返回最新会话状态 */
    async open(peerId: string, options: RequestOptions = {}): Promise<Conversation> {
      const { data } = await http.post<ConversationResponse>(
        `/api/conversations/${encodeURIComponent(peerId)}/open`,
        {},
        { signal: options.signal }
      )
      return data.conversation
    },

    /**
     * POST /api/conversations/:peerId/read：把已读位置推进到指定消息。
     * 必须传入服务端消息主键（messages.id）。
     */
    async markRead(
      peerId: string,
      lastReadMessageId: string,
      options: RequestOptions = {}
    ): Promise<ConversationReadState> {
      const body: MarkConversationReadRequest = { lastReadMessageId }
      const { data } = await http.post<MarkConversationReadResponse>(
        `/api/conversations/${encodeURIComponent(peerId)}/read`,
        body,
        { signal: options.signal }
      )
      return data.data
    },

    /**
     * PATCH /api/conversations/:peerId：置顶 / 静音 / 隐藏。
     * 服务端按 version 做乐观并发控制，版本过期会返回 409。
     */
    async update(
      peerId: string,
      changes: UpdateConversationInput,
      options: RequestOptions = {}
    ): Promise<Conversation> {
      const body: UpdateConversationRequest = changes
      const { data } = await http.patch<ConversationResponse>(
        `/api/conversations/${encodeURIComponent(peerId)}`,
        body,
        { signal: options.signal }
      )
      return data.conversation
    }
  }
}

export interface ConversationsApi {
  list(options?: ListConversationsOptions): Promise<ConversationListResult>
  open(peerId: string, options?: RequestOptions): Promise<Conversation>
  markRead(
    peerId: string,
    lastReadMessageId: string,
    options?: RequestOptions
  ): Promise<ConversationReadState>
  update(
    peerId: string,
    changes: UpdateConversationInput,
    options?: RequestOptions
  ): Promise<Conversation>
}
