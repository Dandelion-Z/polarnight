import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { Friend, FriendRequestItem } from '@polarnight/shared-types'

import { getApiClient } from '@/lib/api-client'

/**
 * 好友相关的 TanStack Query 缓存。
 *
 * 缓存键刻意分成「列表」和「申请」两组：
 * - 任何会改变好友关系或关系的操作（同意申请、删除好友）都让两组失效，
 *   因为申请状态变化也会影响待处理数量；
 * - 单纯修改备注只就地更新列表缓存，避免整表重新拉取。
 */
export const friendQueryKeys = {
  list: ['friends', 'list'] as const,
  requests: ['friends', 'requests'] as const
}

/** 好友列表（服务端已按成为好友时间返回） */
export function useFriendsQuery() {
  return useQuery({
    queryKey: friendQueryKeys.list,
    queryFn: () => getApiClient().friends.list()
  })
}

/** 好友申请：收到 + 发出，含待处理数量 */
export function useFriendRequestsQuery() {
  return useQuery({
    queryKey: friendQueryKeys.requests,
    queryFn: () => getApiClient().friends.listRequests()
  })
}

function useInvalidateRelations() {
  const queryClient = useQueryClient()

  return async (): Promise<void> => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: friendQueryKeys.list }),
      queryClient.invalidateQueries({ queryKey: friendQueryKeys.requests })
    ])
  }
}

/** 按 UID 发送好友申请 */
export function useSendFriendRequestMutation() {
  const invalidate = useInvalidateRelations()

  return useMutation({
    mutationFn: (uid: string) => getApiClient().friends.sendRequest(uid),
    onSuccess: async () => {
      await invalidate()
    }
  })
}

/** 同意好友申请：服务端建立好友关系并返回处理后的申请 */
export function useAcceptFriendRequestMutation() {
  const invalidate = useInvalidateRelations()

  return useMutation({
    mutationFn: (requestId: string) => getApiClient().friends.acceptRequest(requestId),
    onSuccess: async (item: FriendRequestItem) => {
      await invalidate()
      return item
    }
  })
}

/** 拒绝好友申请 */
export function useRejectFriendRequestMutation() {
  const invalidate = useInvalidateRelations()

  return useMutation({
    mutationFn: (requestId: string) => getApiClient().friends.rejectRequest(requestId),
    onSuccess: async (item: FriendRequestItem) => {
      await invalidate()
      return item
    }
  })
}

/** 删除好友：服务端同时清理会话与消息，客户端只需刷新好友相关缓存 */
export function useRemoveFriendMutation() {
  const invalidate = useInvalidateRelations()

  return useMutation({
    mutationFn: (friendId: string) => getApiClient().friends.remove(friendId),
    onSuccess: async () => {
      await invalidate()
    }
  })
}

/** 设置/清空好友备注：就地更新列表缓存，无需重新拉取 */
export function useSetFriendRemarkMutation() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ friendId, remark }: { friendId: string; remark: string | null }) =>
      getApiClient().profile.setFriendRemark(friendId, remark),
    onSuccess: (remark: string | null, variables) => {
      queryClient.setQueryData<Friend[]>(friendQueryKeys.list, (current) =>
        current?.map((friend) =>
          friend.id === variables.friendId ? { ...friend, remark } : friend
        )
      )
    }
  })
}
