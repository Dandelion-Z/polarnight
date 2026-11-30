import type {
  AddFriendResponse,
  Friend,
  FriendRequestDirection,
  FriendRequestItem,
  FriendRequestResponse,
  FriendRequestsResponse,
  FriendRequestStatus,
  FriendsResponse,
  FriendStarState,
  FriendUser,
  RemoveFriendResponse,
  SetFriendStarResponse
} from '@polarnight/shared-types'
import type { RequestOptions } from './client'

/**
 * 好友与好友申请 API 的 DTO 由 @polarnight/shared-types 统一维护，这里只负责发起请求。
 * re-export 让调用方继续使用原来的 `from '../api/friends'` 路径，导入方式不变。
 */
export type {
  Friend,
  FriendRequestDirection,
  FriendRequestItem,
  FriendRequestResponse,
  FriendRequestsResponse,
  FriendRequestStatus,
  FriendsResponse,
  FriendStarState,
  SetFriendStarResponse
}

/** 好友、好友申请中出现的对方最小资料；沿用桌面端历史命名 */
export type AddedFriend = FriendUser

/** 与 AuthContext.requestWithAuth 相同的签名，避免 API 模块直接依赖 React Context */
export type AuthedRequest = <T>(path: string, options?: RequestOptions) => Promise<T>

export async function getFriends(
  requestWithAuth: AuthedRequest,
  signal?: AbortSignal
): Promise<Friend[]> {
  const response = await requestWithAuth<FriendsResponse>(
    '/api/friends',
    signal ? { signal } : undefined
  )

  return response.friends
}

/** 直接建立好友关系（旧接口，仍按 UID 查找；正常添加流程走 sendFriendRequest） */
export async function addFriend(requestWithAuth: AuthedRequest, uid: string): Promise<AddedFriend> {
  const response = await requestWithAuth<AddFriendResponse>('/api/friends', {
    method: 'POST',
    body: { uid }
  })

  return response.data
}

export async function removeFriend(
  requestWithAuth: AuthedRequest,
  friendId: string
): Promise<void> {
  await requestWithAuth<RemoveFriendResponse>(`/api/friends/${encodeURIComponent(friendId)}`, {
    method: 'DELETE'
  })
}

/** 标记 / 取消星标；服务端只改当前登录用户自己的关系记录，返回最新状态 */
export async function setFriendStar(
  requestWithAuth: AuthedRequest,
  friendId: string,
  starred: boolean
): Promise<FriendStarState> {
  const response = await requestWithAuth<SetFriendStarResponse>(
    `/api/friends/${encodeURIComponent(friendId)}/star`,
    {
      method: 'PUT',
      body: { starred }
    }
  )

  return response.data
}

/**
 * 当前用户收到 + 发出的好友申请，服务端已按申请时间倒序。
 * 同时返回收到的待处理数量，用于红点提醒。
 */
export async function getFriendRequests(
  requestWithAuth: AuthedRequest,
  signal?: AbortSignal
): Promise<FriendRequestsResponse> {
  const response = await requestWithAuth<FriendRequestsResponse>(
    '/api/friends/requests',
    signal ? { signal } : undefined
  )

  return response
}

/** 发送好友申请（不直接建立好友关系）；按对方公开 UID 查找 */
export async function sendFriendRequest(
  requestWithAuth: AuthedRequest,
  uid: string
): Promise<FriendRequestItem> {
  const response = await requestWithAuth<FriendRequestResponse>('/api/friends/requests', {
    method: 'POST',
    body: { uid }
  })

  return response.data
}

export async function acceptFriendRequest(
  requestWithAuth: AuthedRequest,
  requestId: string
): Promise<FriendRequestItem> {
  const response = await requestWithAuth<FriendRequestResponse>(
    `/api/friends/requests/${encodeURIComponent(requestId)}/accept`,
    { method: 'POST' }
  )

  return response.data
}

export async function rejectFriendRequest(
  requestWithAuth: AuthedRequest,
  requestId: string
): Promise<FriendRequestItem> {
  const response = await requestWithAuth<FriendRequestResponse>(
    `/api/friends/requests/${encodeURIComponent(requestId)}/reject`,
    { method: 'POST' }
  )

  return response.data
}
