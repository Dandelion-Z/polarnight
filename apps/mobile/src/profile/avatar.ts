/**
 * 头像相关的纯逻辑（不依赖 Expo / React Native，便于单元测试）。
 *
 * 规则与服务端保持一致（apps/server/src/services/avatarService.ts）：
 * - 只接受 JPEG / PNG / WebP；
 * - 最大 5MB；
 * - 宽高都不小于 128px；
 * - 服务端统一转成 WebP（客户端不做转换）。
 */
export const MAX_AVATAR_BYTES = 5 * 1024 * 1024
export const MIN_AVATAR_EDGE = 128

export const ALLOWED_AVATAR_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const

export type AllowedAvatarMimeType = (typeof ALLOWED_AVATAR_MIME_TYPES)[number]

/** 客户端能拿到的图片信息（来自相册选择结果） */
export type AvatarCandidate = {
  /** 相册返回的本地地址，仅在缺少 mimeType 时用于按后缀推断格式 */
  uri?: string | null
  mimeType: string | null
  /** 字节数，未知时为 null */
  fileSize: number | null
  /** 像素宽高，未知时为 null */
  width: number | null
  height: number | null
}

export type AvatarValidation =
  { ok: true; mimeType: AllowedAvatarMimeType } | { ok: false; message: string }

const EXTENSION_MIME_TYPES: Record<string, AllowedAvatarMimeType> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp'
}

function isAllowedMimeType(value: string): value is AllowedAvatarMimeType {
  return (ALLOWED_AVATAR_MIME_TYPES as readonly string[]).includes(value)
}

/** 部分平台不返回 mimeType，退化为按文件名后缀判断 */
export function inferAvatarMimeType(
  mimeType: string | null | undefined,
  uri: string | null | undefined
): string | null {
  const normalized = mimeType?.trim().toLowerCase()
  if (normalized) {
    return normalized === 'image/jpg' ? 'image/jpeg' : normalized
  }

  const match = /\.([a-z0-9]+)(?:\?.*)?$/i.exec(uri ?? '')
  const extension = match?.[1]?.toLowerCase()
  return extension ? (EXTENSION_MIME_TYPES[extension] ?? null) : null
}

/**
 * 客户端预校验：不合规就不发起上传，避免无谓的网络请求。
 * 最终仍以服务端 sharp 解析结果为准（例如伪造后缀的文件会被服务端拒绝）。
 */
export function validateAvatarCandidate(candidate: AvatarCandidate): AvatarValidation {
  const mimeType = inferAvatarMimeType(candidate.mimeType, candidate.uri)

  if (mimeType === null) {
    return { ok: false, message: '无法识别图片格式，请选择 JPG、PNG 或 WebP 图片' }
  }

  if (!isAllowedMimeType(mimeType)) {
    return { ok: false, message: '仅支持 JPG、PNG、WebP 格式的图片' }
  }

  if (candidate.fileSize !== null && candidate.fileSize > MAX_AVATAR_BYTES) {
    return { ok: false, message: '图片大小不能超过 5MB' }
  }

  const { width, height } = candidate
  if (width !== null && height !== null && (width < MIN_AVATAR_EDGE || height < MIN_AVATAR_EDGE)) {
    return {
      ok: false,
      message: `图片尺寸不能小于 ${MIN_AVATAR_EDGE}×${MIN_AVATAR_EDGE} 像素`
    }
  }

  return { ok: true, mimeType }
}

/** 上传时使用的文件名，仅用于 multipart 的 filename 字段 */
export function avatarUploadFileName(mimeType: AllowedAvatarMimeType): string {
  switch (mimeType) {
    case 'image/png':
      return 'avatar.png'
    case 'image/webp':
      return 'avatar.webp'
    default:
      return 'avatar.jpg'
  }
}

/**
 * 把服务端返回的相对地址（形如 /uploads/avatars/xxx.webp）拼成可加载的绝对地址。
 * 没有头像、地址无法识别或没有 API 基址时返回 null，由调用方展示默认头像。
 */
export function resolveAvatarUrl(
  avatarUrl: string | null | undefined,
  apiBaseUrl: string | null | undefined
): string | null {
  const value = avatarUrl?.trim()
  if (!value) {
    return null
  }

  if (/^https?:\/\//i.test(value)) {
    return value
  }

  if (!value.startsWith('/')) {
    return null
  }

  const base = apiBaseUrl?.trim().replace(/\/+$/, '')
  return base ? `${base}${value}` : null
}
