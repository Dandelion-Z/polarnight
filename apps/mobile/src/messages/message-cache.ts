import type { MessageHistoryPage, MessageItem } from '@polarnight/shared-types'

/**
 * 消息列表的纯函数合并逻辑（不依赖 React / Query / Socket）。
 *
 * 服务端保证：
 * - 历史接口返回按时间升序的消息；
 * - `nextCursor` 指向本页最早一条，用于继续向前翻页；
 * - `messageId` 由客户端生成、服务端唯一，可作幂等去重键。
 */
export type MessageHistory = {
  /** 时间升序，直接交给聊天列表渲染 */
  messages: MessageItem[]
  hasMore: boolean
  nextCursor: string | null
}

export const emptyHistory: MessageHistory = { messages: [], hasMore: false, nextCursor: null }

/** 比较两条消息的先后：先比服务端时间，再比自增主键 */
export function compareMessages(left: MessageItem, right: MessageItem): number {
  if (left.createdAt !== right.createdAt) {
    return left.createdAt < right.createdAt ? -1 : 1
  }

  return compareIds(left.id, right.id)
}

function compareIds(left: string, right: string): number {
  if (left.length !== right.length) {
    return left.length - right.length
  }
  return left === right ? 0 : left < right ? -1 : 1
}

/**
 * 合并消息：按 `id` 与 `messageId` 双键去重后按时间升序。
 *
 * 一次性合并整批（历史页 / Socket 推送 / 发送 ACK）都走这里，
 * 因此重复推送、断线重连补齐都不会出现重复气泡。
 */
export function mergeMessages(
  existing: readonly MessageItem[],
  incoming: readonly MessageItem[]
): MessageItem[] {
  const byId = new Map<string, MessageItem>()
  const seenMessageIds = new Set<string>()

  for (const message of [...existing, ...incoming]) {
    if (byId.has(message.id) || seenMessageIds.has(message.messageId)) {
      continue
    }
    byId.set(message.id, message)
    seenMessageIds.add(message.messageId)
  }

  return [...byId.values()].sort(compareMessages)
}

/** 首页加载：整段替换（用于首次进入 / 重试） */
export function createHistory(page: MessageHistoryPage): MessageHistory {
  return {
    messages: mergeMessages([], page.messages),
    hasMore: page.hasMore,
    nextCursor: page.nextCursor
  }
}

/** 向上翻页：把更早的一页并到头部，保留去重与游标推进 */
export function prependPage(history: MessageHistory, page: MessageHistoryPage): MessageHistory {
  return {
    messages: mergeMessages(page.messages, history.messages),
    hasMore: page.hasMore,
    nextCursor: page.nextCursor
  }
}

/** 单条追加（Socket 推送 / 发送成功）；不改变分页游标 */
export function appendMessage(history: MessageHistory, message: MessageItem): MessageHistory {
  return { ...history, messages: mergeMessages(history.messages, [message]) }
}
