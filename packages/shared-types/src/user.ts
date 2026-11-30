/**
 * 用户资料相关的 API 契约。
 *
 * 字段以服务端 `apps/server/src/services/profileService.ts`、
 * `apps/server/src/services/profileValidation.ts` 与 `apps/server/src/data/*` 为准。
 */

export type Gender = 'male' | 'female' | 'other'

/**
 * 用户资料（GET /api/profile/me 与好友资料的公共部分）。
 *
 * `uid` 是面向用户展示的公开 UID（5~19 位纯数字，永久不变），
 * `id` 是数据库内部主键；客户端在“按 UID 添加好友”等场景使用 `uid`。
 */
export type UserProfile = {
  id: string
  uid: string
  nickname: string
  /** 头像访问路径（/uploads/avatars/<uuid>.webp）；null 表示默认头像 */
  avatarUrl: string | null
  signature: string | null
  countryCode: string | null
  provinceCode: string | null
  cityCode: string | null
  gender: Gender | null
  /** 生日，格式 YYYY-MM-DD；服务端按中国时区校验并拒绝未来日期 */
  birthDate: string | null
  /** 由服务端根据 birthDate 计算，客户端只读 */
  age: number | null
  /** 等级 LV.1–LV.9，服务端维护，客户端只读 */
  level: number
  /** 累计活跃积分：每日首次成功登录（UTC 自然日）加 1 */
  activityPoints: number
}

/** 好友资料：在公共资料之外附带当前用户自己设置的备注 */
export type FriendProfile = UserProfile & {
  remark: string | null
}

/** 只包含允许修改的字段；未提交的字段由服务端保持原值 */
export type ProfilePatch = {
  nickname?: string
  signature?: string | null
  countryCode?: string | null
  provinceCode?: string | null
  cityCode?: string | null
  gender?: Gender | null
  birthDate?: string | null
}

export type ProfileResponse = {
  success: true
  data: UserProfile
}

export type FriendProfileResponse = {
  success: true
  data: FriendProfile
}

/** PATCH /api/friends/:friendId/remark：remark 为 null 表示清空 */
export type SetFriendRemarkRequest = {
  remark: string | null
}

export type FriendRemarkResponse = {
  success: true
  data: { remark: string | null }
}

/** PATCH /api/profile/me/password */
export type ChangePasswordRequest = {
  currentPassword: string
  newPassword: string
  /** 当前设备的 Refresh Token，仅用于保留本设备登录状态；可为 null */
  currentRefreshToken: string | null
}

/** 个人资料编辑所需的国家 / 行政区划只读数据 */
export type CountryOption = {
  code: string
  name: string
  /** 英文显示名；服务端由 Intl.DisplayNames 生成 */
  nameEn: string
}

export type RegionOption = {
  code: string
  name: string
}

export type ProvinceOption = RegionOption & {
  cities: RegionOption[]
}

/** 数据版本与更新时间，便于客户端判断是否需要刷新缓存 */
export type ProfileDataVersion = {
  version: string
  updatedAt: string
}

export type ProfileOptions = {
  countries: CountryOption[]
  provinces: ProvinceOption[]
  versions: {
    country: ProfileDataVersion
    region: ProfileDataVersion
  }
}

export type ProfileOptionsResponse = {
  success: true
  data: ProfileOptions
}
