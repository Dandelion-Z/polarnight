import { graphemeLength } from '@polarnight/shared-utils'

/**
 * 好友相关的纯逻辑（不依赖 Expo / React Native，便于单元测试）。
 *
 * 规则与服务端保持一致：
 * - UID：5～19 位数字，且不能以 0 开头（apps/server/src/controllers/friendController.ts）；
 * - 好友备注：trim 后最多 50 个字符（按字素簇计算），空串表示清空
 *   （apps/server/src/services/profileValidation.ts 的 parseRemark）。
 */
export const UID_PATTERN = /^[1-9][0-9]{4,18}$/
export const MAX_FRIEND_REMARK_LENGTH = 50

export type UidValidation = { ok: true; value: string } | { ok: false; message: string }

/** 客户端预校验，避免明显不合法的 UID 发起请求 */
export function validateUidInput(raw: string): UidValidation {
  const value = raw.trim()

  if (value === '') {
    return { ok: false, message: '请输入对方的 UID' }
  }

  if (!/^\d+$/.test(value)) {
    return { ok: false, message: 'UID 只能是数字' }
  }

  if (!UID_PATTERN.test(value)) {
    return { ok: false, message: 'UID 应为 5 至 19 位数字，且不能以 0 开头' }
  }

  return { ok: true, value }
}

export type RemarkValidation = { ok: true; value: string | null } | { ok: false; message: string }

/** 备注：trim 后为空等价于清空；超长时给出与服务端一致的上限提示 */
export function validateFriendRemark(raw: string): RemarkValidation {
  const trimmed = raw.trim()

  if (trimmed === '') {
    return { ok: true, value: null }
  }

  if (graphemeLength(trimmed) > MAX_FRIEND_REMARK_LENGTH) {
    return { ok: false, message: `备注最多 ${MAX_FRIEND_REMARK_LENGTH} 个字符` }
  }

  return { ok: true, value: trimmed }
}

/** 好友申请状态的中文描述，用于列表展示 */
export function describeRequestStatus(
  status: 'pending' | 'accepted' | 'rejected' | 'expired'
): string {
  switch (status) {
    case 'pending':
      return '等待处理'
    case 'accepted':
      return '已同意'
    case 'rejected':
      return '已拒绝'
    default:
      return '已过期'
  }
}

/** 把 ISO 时间截成 `YYYY-MM-DD HH:mm`，列表里够用且不依赖 Intl */
export function formatFriendTime(iso: string | null | undefined): string {
  if (!iso) {
    return ''
  }

  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(iso)
  return match ? `${match[1]}-${match[2]}-${match[3]} ${match[4]}:${match[5]}` : ''
}
