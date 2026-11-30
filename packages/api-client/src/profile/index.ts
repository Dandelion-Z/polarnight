import type { AxiosInstance } from 'axios'
import type {
  ChangePasswordRequest,
  FriendProfile,
  FriendProfileResponse,
  FriendRemarkResponse,
  ProfileOptions,
  ProfileOptionsResponse,
  ProfilePatch,
  ProfileResponse,
  SetFriendRemarkRequest,
  UserProfile
} from '@polarnight/shared-types'
import type { RequestOptions } from '../client/types.js'

/**
 * 个人资料相关接口。
 *
 * 头像上传走 multipart/form-data：api-client 只负责传输，
 * 表单对象由调用方按平台（浏览器 / React Native）自行构造。
 */
export function createProfileApi(http: AxiosInstance): ProfileApi {
  return {
    /** GET /api/profile/me */
    async getMyProfile(options: RequestOptions = {}): Promise<UserProfile> {
      const { data } = await http.get<ProfileResponse>('/api/profile/me', {
        signal: options.signal
      })
      return data.data
    },

    /** PATCH /api/profile/me；未提交的字段由服务端保持原值 */
    async updateMyProfile(patch: ProfilePatch, options: RequestOptions = {}): Promise<UserProfile> {
      const { data } = await http.patch<ProfileResponse>('/api/profile/me', patch, {
        signal: options.signal
      })
      return data.data
    },

    /**
     * PATCH /api/profile/me/password。
     * 传入 `currentRefreshToken` 可以让服务端保留当前设备的登录状态，
     * 其他设备的 Refresh Token 会被撤销。
     */
    async changePassword(
      input: ChangePasswordRequest,
      options: RequestOptions = {}
    ): Promise<void> {
      await http.patch<{ success: true }>('/api/profile/me/password', input, {
        signal: options.signal
      })
    },

    /**
     * POST /api/profile/me/avatar（multipart）。
     * `form` 必须已经包含名为 `avatar` 的文件字段；服务端限制 5MB、单文件。
     */
    async uploadAvatar(form: FormData, options: RequestOptions = {}): Promise<UserProfile> {
      const { data } = await http.post<ProfileResponse>('/api/profile/me/avatar', form, {
        signal: options.signal
      })
      return data.data
    },

    /** DELETE /api/profile/me/avatar：恢复默认头像 */
    async deleteAvatar(options: RequestOptions = {}): Promise<UserProfile> {
      const { data } = await http.delete<ProfileResponse>('/api/profile/me/avatar', {
        signal: options.signal
      })
      return data.data
    },

    /** GET /api/profile/options：国家 / 行政区划只读数据（服务端缓存 1 小时） */
    async getProfileOptions(options: RequestOptions = {}): Promise<ProfileOptions> {
      const { data } = await http.get<ProfileOptionsResponse>('/api/profile/options', {
        signal: options.signal
      })
      return data.data
    },

    /** GET /api/profile/:userId：好友资料，额外包含当前用户自己设置的备注 */
    async getFriendProfile(userId: string, options: RequestOptions = {}): Promise<FriendProfile> {
      const { data } = await http.get<FriendProfileResponse>(
        `/api/profile/${encodeURIComponent(userId)}`,
        { signal: options.signal }
      )
      return data.data
    },

    /** PATCH /api/friends/:friendId/remark；remark 传 null 表示清空备注 */
    async setFriendRemark(
      friendId: string,
      remark: string | null,
      options: RequestOptions = {}
    ): Promise<string | null> {
      const body: SetFriendRemarkRequest = { remark }
      const { data } = await http.patch<FriendRemarkResponse>(
        `/api/friends/${encodeURIComponent(friendId)}/remark`,
        body,
        { signal: options.signal }
      )
      return data.data.remark
    }
  }
}

export interface ProfileApi {
  getMyProfile(options?: RequestOptions): Promise<UserProfile>
  updateMyProfile(patch: ProfilePatch, options?: RequestOptions): Promise<UserProfile>
  changePassword(input: ChangePasswordRequest, options?: RequestOptions): Promise<void>
  uploadAvatar(form: FormData, options?: RequestOptions): Promise<UserProfile>
  deleteAvatar(options?: RequestOptions): Promise<UserProfile>
  getProfileOptions(options?: RequestOptions): Promise<ProfileOptions>
  getFriendProfile(userId: string, options?: RequestOptions): Promise<FriendProfile>
  setFriendRemark(
    friendId: string,
    remark: string | null,
    options?: RequestOptions
  ): Promise<string | null>
}
