import type {
  ChangePasswordRequest,
  CountryOption,
  FriendProfile,
  FriendProfileResponse,
  FriendRemarkResponse,
  Gender,
  ProfileOptions,
  ProfileOptionsResponse,
  ProfilePatch,
  ProfileResponse,
  ProvinceOption,
  RegionOption,
  UserProfile
} from '@polarnight/shared-types'
import type { AuthedRequest } from './friends'

/**
 * 个人资料 API 的 DTO 由 @polarnight/shared-types 统一维护，这里只负责发起请求。
 * 桌面端历史命名 `MyProfile` 保留为别名，避免大面积改动调用点。
 */
export type {
  ChangePasswordRequest,
  CountryOption,
  FriendProfile,
  FriendProfileResponse,
  FriendRemarkResponse,
  Gender,
  ProfileOptions,
  ProfileOptionsResponse,
  ProfilePatch,
  ProfileResponse,
  ProvinceOption,
  RegionOption
}

/** 当前登录用户自己的资料（= shared-types 的 UserProfile） */
export type MyProfile = UserProfile

/** 上传头像（multipart/form-data），服务端会统一压缩为 512×512 WebP 并返回完整资料 */
export async function uploadMyAvatar(
  requestWithAuth: AuthedRequest,
  file: File
): Promise<MyProfile> {
  const formData = new FormData()
  formData.append('avatar', file)
  const response = await requestWithAuth<ProfileResponse>('/api/profile/me/avatar', {
    method: 'POST',
    rawBody: formData
  })
  return response.data
}

/** 恢复默认头像，返回更新后的完整资料 */
export async function deleteMyAvatar(requestWithAuth: AuthedRequest): Promise<MyProfile> {
  const response = await requestWithAuth<ProfileResponse>('/api/profile/me/avatar', {
    method: 'DELETE'
  })
  return response.data
}

export async function getMyProfile(
  requestWithAuth: AuthedRequest,
  signal?: AbortSignal
): Promise<MyProfile> {
  const response = await requestWithAuth<ProfileResponse>(
    '/api/profile/me',
    signal ? { signal } : undefined
  )

  return response.data
}

export async function updateMyProfile(
  requestWithAuth: AuthedRequest,
  patch: ProfilePatch
): Promise<MyProfile> {
  const response = await requestWithAuth<ProfileResponse>('/api/profile/me', {
    method: 'PATCH',
    body: patch
  })

  return response.data
}

export async function getProfileOptions(
  requestWithAuth: AuthedRequest,
  signal?: AbortSignal
): Promise<ProfileOptions> {
  const response = await requestWithAuth<ProfileOptionsResponse>(
    '/api/profile/options',
    signal ? { signal } : undefined
  )

  return response.data
}

export async function getFriendProfile(
  requestWithAuth: AuthedRequest,
  userId: string,
  signal?: AbortSignal
): Promise<FriendProfile> {
  const response = await requestWithAuth<FriendProfileResponse>(
    `/api/profile/${encodeURIComponent(userId)}`,
    signal ? { signal } : undefined
  )

  return response.data
}

/** 修改当前用户对该好友的备注；null 表示清空 */
export async function setFriendRemark(
  requestWithAuth: AuthedRequest,
  friendId: string,
  remark: string | null
): Promise<string | null> {
  const response = await requestWithAuth<FriendRemarkResponse>(
    `/api/friends/${encodeURIComponent(friendId)}/remark`,
    { method: 'PATCH', body: { remark } }
  )

  return response.data.remark
}

/** 修改密码：身份由 Access Token 决定；currentRefreshToken 仅用于保留当前设备的登录状态 */
export async function changeMyPassword(
  requestWithAuth: AuthedRequest,
  currentPassword: string,
  newPassword: string,
  currentRefreshToken: string | null
): Promise<void> {
  await requestWithAuth<ChangePasswordResponse>('/api/profile/me/password', {
    method: 'PATCH',
    body: { currentPassword, newPassword, currentRefreshToken } satisfies ChangePasswordRequest
  })
}

/** 修改密码成功时服务端只返回 `{ success: true }` */
type ChangePasswordResponse = { success: true }
