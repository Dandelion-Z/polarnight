import type { DeviceInfo, DevicePlatform } from '@polarnight/shared-types'

/** 设备 ID 持久化键：同一台机器必须复用同一个 ID，否则每次登录都会新建 Session */
const DEVICE_ID_STORAGE_KEY = 'polarnight.device-id'

/** 服务端要求 deviceId 匹配 `[A-Za-z0-9_-]{16,64}` */
const FALLBACK_DEVICE_ID_LENGTH = 24

function isUsableDeviceId(value: string | null): value is string {
  return value !== null && /^[A-Za-z0-9_-]{16,64}$/.test(value)
}

function createDeviceId(): string {
  const cryptoApi = globalThis.crypto

  if (cryptoApi && typeof cryptoApi.randomUUID === 'function') {
    // UUID 形如 8-4-4-4-12，共 36 个字符，符合服务端格式
    return cryptoApi.randomUUID()
  }

  const bytes = new Uint8Array(FALLBACK_DEVICE_ID_LENGTH)
  cryptoApi.getRandomValues(bytes)

  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/** 读取（必要时生成并持久化）稳定的设备 ID */
export function getDeviceId(): string {
  let stored: string | null = null

  try {
    stored = window.localStorage.getItem(DEVICE_ID_STORAGE_KEY)
  } catch {
    // 隐私模式 / 存储被禁用：退化为进程内 ID，不阻断登录
  }

  if (isUsableDeviceId(stored)) {
    return stored
  }

  const generated = createDeviceId()

  try {
    window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, generated)
  } catch {
    // 忽略写入失败，本次运行仍使用生成的 ID
  }

  return generated
}

function detectPlatform(): DevicePlatform {
  const userAgent = navigator.userAgent.toLowerCase()

  if (userAgent.includes('windows')) {
    return 'windows'
  }

  if (userAgent.includes('mac os') || userAgent.includes('macintosh')) {
    return 'macos'
  }

  if (userAgent.includes('linux')) {
    return 'linux'
  }

  return 'web'
}

const PLATFORM_LABELS: Record<DevicePlatform, string> = {
  windows: 'Windows',
  macos: 'macOS',
  linux: 'Linux',
  ios: 'iOS',
  android: 'Android',
  web: 'Web'
}

let cachedDeviceInfo: DeviceInfo | null = null

/** 当前桌面的设备信息（进程内缓存，deviceId 跨启动稳定） */
export function getDeviceInfo(): DeviceInfo {
  if (cachedDeviceInfo) {
    return cachedDeviceInfo
  }

  const platform = detectPlatform()

  cachedDeviceInfo = {
    deviceId: getDeviceId(),
    platform,
    deviceName: `Electron on ${PLATFORM_LABELS[platform]}`
  }

  return cachedDeviceInfo
}

/**
 * 生成 Refresh 幂等请求 ID。
 * 同一次逻辑刷新（含超时重试）必须复用同一个值，服务端据此返回缓存结果。
 */
export function createRefreshRequestId(): string {
  const cryptoApi = globalThis.crypto

  if (cryptoApi && typeof cryptoApi.randomUUID === 'function') {
    return cryptoApi.randomUUID()
  }

  const bytes = new Uint8Array(16)
  cryptoApi.getRandomValues(bytes)
  bytes[6] = ((bytes[6] & 0x0f) | 0x40) & 0xff
  bytes[8] = ((bytes[8] & 0x3f) | 0x80) & 0xff

  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')

  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

/** 仅用于测试：重置模块内缓存 */
export function resetDeviceInfoCache(): void {
  cachedDeviceInfo = null
}
