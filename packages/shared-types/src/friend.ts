/**
 * 好友关系与好友申请相关的 API 契约。
 *
 * 字段以服务端 `apps/server/src/services/friendService.ts`、
 * `apps/server/src/services/friendRequestService.ts` 与
 * `apps/server/src/socket/friendEvents.ts` 为准。
 */

/** 好友、好友申请中出现的对方最小资料 */
export type FriendUser = {
  id: string
  nickname: string
  avatarUrl: string | null
}

/** GET /api/friends 的列表项：好友资料 + 当前用户自己这一侧的关系状态 */
export type Friend = {
  id: string
  nickname: string
  /** 成为好友的时间（ISO 字符串） */
  createdAt: string
  /** 当前用户是否星标了该好友（只影响自己这一侧的关系记录） */
  isStarred: boolean
  /** 星标标记时间；未星标时为 null */
  starredAt: string | null
  /** 当前用户自己给该好友设置的备注；未设置为 null */
  remark: string | null
  /** 好友自定义头像地址；未设置时为 null */
  avatarUrl: string | null
}

export type FriendsResponse = {
  success: true
  friends: Friend[]
}

/** POST /api/friends（旧接口）：按对方公开 UID 直接建立好友关系 */
export type AddFriendRequest = {
  uid: string
}

export type AddFriendResponse = {
  success: true
  data: FriendUser
}

export type RemoveFriendResponse = {
  success: true
  message: string
}

/** PUT /api/friends/:friendId/star */
export type SetFriendStarRequest = {
  starred: boolean
}

export type FriendStarState = {
  friendId: string
  isStarred: boolean
  starredAt: string | null
}

export type SetFriendStarResponse = {
  success: true
  data: FriendStarState
}

export type FriendRequestStatus = 'pending' | 'accepted' | 'rejected' | 'expired'

export type FriendRequestDirection = 'incoming' | 'outgoing'

/** 一条好友申请：对方信息 + 方向 + 状态 */
export type FriendRequestItem = {
  id: string
  direction: FriendRequestDirection
  status: FriendRequestStatus
  /** 申请的另一方：收到的申请是发送者，发出的申请是接收者 */
  user: FriendUser
  createdAt: string
  /** 接收方处理时间；pending 时为 null */
  handledAt: string | null
}

/** 好友申请列表（服务端已按申请时间倒序排列） */
export type FriendRequestListResult = {
  requests: FriendRequestItem[]
  /** 当前用户收到的待处理申请数，用于「新的朋友」红点 */
  pendingIncomingCount: number
}

export type FriendRequestsResponse = {
  success: true
  requests: FriendRequestItem[]
  pendingIncomingCount: number
}

export type FriendRequestResponse = {
  success: true
  data: FriendRequestItem
}

/** POST /api/friends/requests：按对方公开 UID 发送申请 */
export type SendFriendRequest = {
  uid: string
}

/** friend:accepted 事件负载 */
export type FriendAcceptedPayload = {
  /** 被同意的好友申请 ID */
  requestId: string
  /** 收到事件的一方是申请者还是同意者 */
  role: 'requester' | 'accepter'
  /** 事件中的对方资料：申请者收到同意者资料，同意者收到申请者资料 */
  friend: FriendUser
}
