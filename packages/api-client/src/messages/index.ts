import type { AxiosInstance } from 'axios'
import type { MessageHistoryPage, MessageHistoryResponse } from '@polarnight/shared-types'
import type { RequestOptions } from '../client/types.js'

/**
 * GET /api/messages/:friendId 的分页参数。
 *
 * - 不传游标：返回最近一页（默认 30 条，limit 上限 100）。
 * - `before`：向前翻页（更早的消息）；`after`：增量同步（更新的消息）。
 * - `before` 与 `after` 互斥；`order: 'asc'` 表示按时间正序返回，
 *   服务端与 `before` 同时使用时返回 400。
 */
export type MessageHistoryQuery = RequestOptions & {
  /** 1～100，默认 30 */
  limit?: number
  /** 更早消息的游标（消息主键，十进制字符串） */
  before?: string
  /** 增量同步游标：只返回该游标之后的消息 */
  after?: string
  /** 明确按时间正序返回（增量同步场景） */
  order?: 'asc'
}

/** 消息接口：历史查询（发送消息走 Socket.IO，本阶段不实现） */
export function createMessagesApi(http: AxiosInstance): MessagesApi {
  return {
    /** GET /api/messages/:friendId */
    async history(friendId: string, query: MessageHistoryQuery = {}): Promise<MessageHistoryPage> {
      const params: Record<string, string | number> = {}

      if (query.limit !== undefined) {
        params.limit = query.limit
      }

      if (query.before !== undefined) {
        params.before = query.before
      }

      if (query.after !== undefined) {
        params.after = query.after
      }

      if (query.order !== undefined) {
        params.order = query.order
      }

      const { data } = await http.get<MessageHistoryResponse>(
        `/api/messages/${encodeURIComponent(friendId)}`,
        { params, signal: query.signal }
      )

      return data.data
    }
  }
}

export interface MessagesApi {
  history(friendId: string, query?: MessageHistoryQuery): Promise<MessageHistoryPage>
}
