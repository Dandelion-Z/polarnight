import type { AxiosInstance } from 'axios'
import type {
  Friend,
  FriendRequestItem,
  FriendRequestListResult,
  FriendRequestResponse,
  FriendRequestsResponse,
  FriendStarState,
  FriendsResponse,
  RemoveFriendResponse,
  SendFriendRequest,
  SetFriendStarRequest,
  SetFriendStarResponse
} from '@polarnight/shared-types'
import type { RequestOptions } from '../client/types.js'

/**
 * 好友与好友申请接口。
 *
 * 注意：服务端没有“按 UID 直接添加好友”的接口，
 * 新增好友必须走 `POST /api/friends/requests` 并等待对方同意。
 */
export function createFriendsApi(http: AxiosInstance): FriendsApi {
  return {
    /** GET /api/friends */
    async list(options: RequestOptions = {}): Promise<Friend[]> {
      const { data } = await http.get<FriendsResponse>('/api/friends', { signal: options.signal })
      return data.friends
    },

    /** DELETE /api/friends/:friendId → 服务端返回的提示文案 */
    async remove(friendId: string, options: RequestOptions = {}): Promise<string> {
      const { data } = await http.delete<RemoveFriendResponse>(
        `/api/friends/${encodeURIComponent(friendId)}`,
        { signal: options.signal }
      )
      return data.message
    },

    /** PUT /api/friends/:friendId/star：整体设置（幂等） */
    async setStar(
      friendId: string,
      isStarred: boolean,
      options: RequestOptions = {}
    ): Promise<FriendStarState> {
      const body: SetFriendStarRequest = { starred: isStarred }
      const { data } = await http.put<SetFriendStarResponse>(
        `/api/friends/${encodeURIComponent(friendId)}/star`,
        body,
        { signal: options.signal }
      )
      return data.data
    },

    /** GET /api/friends/requests：收到与发出的申请，按时间倒序 */
    async listRequests(options: RequestOptions = {}): Promise<FriendRequestListResult> {
      const { data } = await http.get<FriendRequestsResponse>('/api/friends/requests', {
        signal: options.signal
      })
      return { requests: data.requests, pendingIncomingCount: data.pendingIncomingCount }
    },

    /** POST /api/friends/requests：按对方公开 UID 发送好友申请 */
    async sendRequest(uid: string, options: RequestOptions = {}): Promise<FriendRequestItem> {
      const body: SendFriendRequest = { uid }
      const { data } = await http.post<FriendRequestResponse>('/api/friends/requests', body, {
        signal: options.signal
      })
      return data.data
    },

    /** POST /api/friends/requests/:requestId/accept */
    async acceptRequest(
      requestId: string,
      options: RequestOptions = {}
    ): Promise<FriendRequestItem> {
      const { data } = await http.post<FriendRequestResponse>(
        `/api/friends/requests/${encodeURIComponent(requestId)}/accept`,
        {},
        { signal: options.signal }
      )
      return data.data
    },

    /** POST /api/friends/requests/:requestId/reject */
    async rejectRequest(
      requestId: string,
      options: RequestOptions = {}
    ): Promise<FriendRequestItem> {
      const { data } = await http.post<FriendRequestResponse>(
        `/api/friends/requests/${encodeURIComponent(requestId)}/reject`,
        {},
        { signal: options.signal }
      )
      return data.data
    }
  }
}

export interface FriendsApi {
  list(options?: RequestOptions): Promise<Friend[]>
  remove(friendId: string, options?: RequestOptions): Promise<string>
  setStar(friendId: string, isStarred: boolean, options?: RequestOptions): Promise<FriendStarState>
  listRequests(options?: RequestOptions): Promise<FriendRequestListResult>
  sendRequest(uid: string, options?: RequestOptions): Promise<FriendRequestItem>
  acceptRequest(requestId: string, options?: RequestOptions): Promise<FriendRequestItem>
  rejectRequest(requestId: string, options?: RequestOptions): Promise<FriendRequestItem>
}
