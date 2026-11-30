import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { ProfilePatch, UserProfile } from '@polarnight/shared-types'

import { getApiClient } from '@/lib/api-client'
import { profileQueryKey, writeProfileCache } from './profile-cache'

export { clearProfileCache, profileQueryKey, writeProfileCache } from './profile-cache'
export type { ProfileCacheClient } from './profile-cache'

/**
 * 个人资料查询与修改。
 *
 * 资料的唯一来源是 TanStack Query 缓存（服务端 `/api/profile/me`），
 * Auth Store 只保存“当前是谁”（id / username / nickname），不重复保存资料。
 * 修改成功后直接写入缓存，页面立即看到新数据，不做重复拉取。
 */

export function useProfileQuery() {
  return useQuery<UserProfile>({
    queryKey: profileQueryKey,
    queryFn: () => getApiClient().profile.getMyProfile()
  })
}

export function useUpdateProfileMutation() {
  const queryClient = useQueryClient()

  return useMutation<UserProfile, unknown, ProfilePatch>({
    mutationFn: (patch) => getApiClient().profile.updateMyProfile(patch),
    onSuccess: (profile) => {
      writeProfileCache(queryClient, profile)
    }
  })
}
