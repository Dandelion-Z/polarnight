import type { QueryClient } from '@tanstack/react-query'
import type { UserProfile } from '@polarnight/shared-types'

/**
 * 个人资料的查询缓存工具（不依赖网络 / Expo，便于单元测试）。
 *
 * 资料的唯一来源是 `/api/profile/me`，只保存在 TanStack Query 缓存中；
 * Auth Store 仅保存认证身份，不重复保存资料。
 */
export const profileQueryKey = ['profile', 'me'] as const

export type ProfileCacheClient = Pick<QueryClient, 'setQueryData' | 'removeQueries'>

/** 修改成功后直接把服务端返回的最新资料写入缓存 */
export function writeProfileCache(cache: ProfileCacheClient, profile: UserProfile): void {
  cache.setQueryData(profileQueryKey, profile)
}

/** 登出 / 切换账号时清掉资料缓存，避免把上一个账号的资料留在内存里 */
export function clearProfileCache(cache: ProfileCacheClient): void {
  cache.removeQueries({ queryKey: profileQueryKey })
}
