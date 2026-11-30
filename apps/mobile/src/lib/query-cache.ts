import type { QueryClient } from '@tanstack/react-query'

/**
 * 账号缓存清理。
 *
 * 登出 / 切换账号时必须把上一个账号的所有 Query 数据清空：
 * 会话列表、消息历史、好友列表、资料缓存都不带 userId 前缀，
 * 只清资料会让下一个账号短暂看到上一个人的数据。
 *
 * `QueryClient.clear()` 同时清空 queries 与 mutations，适合整体切换账号的场景；
 * 短暂的网络不可用（unavailable）不能调用它，否则用户会丢失已加载数据。
 */
export type AccountCacheClient = Pick<QueryClient, 'clear'>

export function resetAccountCaches(client: AccountCacheClient): void {
  client.clear()
}
