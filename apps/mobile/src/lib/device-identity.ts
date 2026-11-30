import {
  deleteSecureValue,
  readSecureString,
  writeSecureString,
  type SecureStoreLike
} from './secure-storage'

/**
 * 稳定的设备标识（deviceId）。
 *
 * deviceId 是系统级身份：同一个应用安装实例必须始终得到同一个值。
 * 因此它只生成一次、立刻写入安全存储，之后每次都从存储里读。
 *
 * 这里的逻辑不依赖 React Native / Expo，便于在 Node 中直接测试；
 * 真正的平台实现见 `device.ts`。
 */

/** SecureStore key：安装实例的设备标识 */
export const DEVICE_ID_KEY = 'polarnight.device.id'

/** 服务端 `DEVICE_ID_PATTERN` 的镜像（apps/server/src/services/sessionService.ts） */
export const DEVICE_ID_PATTERN = /^[A-Za-z0-9_-]{16,64}$/

/** 移动端只允许上报这两个平台 */
export type MobilePlatform = 'ios' | 'android'

export type DeviceInfo = {
  deviceId: string
  platform: MobilePlatform
  /** 设备型号名称；系统拿不到时省略（不猜测、不拼接） */
  deviceName?: string
}

export type DeviceIdentityDeps = {
  store: SecureStoreLike
  /** 生成 UUID（生产环境注入 expo-crypto 的 randomUUID） */
  randomUUID: () => string
  /** `Platform.OS` */
  platform: string
  /** 读取设备型号名称；拿不到返回 null */
  readDeviceName?: () => string | null
}

/** 设备身份不可用（存储失败、平台不支持等）。调用方不得带着临时身份继续登录。 */
export class DeviceIdentityError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options)
    this.name = 'DeviceIdentityError'
  }
}

/** 把 `Platform.OS` 收敛为移动端平台；其它平台一律拒绝 */
export function toMobilePlatform(platform: string): MobilePlatform {
  if (platform === 'ios' || platform === 'android') {
    return platform
  }

  throw new DeviceIdentityError(`当前平台不支持移动端认证：${platform || '未知'}`)
}

/** 设备型号名称最多 64 个字符（服务端 device_name VARCHAR(64)） */
const DEVICE_NAME_MAX_LENGTH = 64

function normalizeDeviceName(value: string | null | undefined): string | undefined {
  if (typeof value !== 'string') {
    return undefined
  }

  const trimmed = value.trim()

  if (trimmed.length === 0) {
    return undefined
  }

  return trimmed.slice(0, DEVICE_NAME_MAX_LENGTH)
}

export type DeviceIdentity = {
  getDeviceId(): Promise<string>
  getDeviceInfo(): Promise<DeviceInfo>
}

/**
 * 创建设备身份提供者。
 *
 * 约束：
 * - 首次调用生成 UUID，并**先写入安全存储再返回**；写入失败直接抛错。
 * - 读取失败抛错：绝不生成一个无法持久化的“临时身份”继续登录。
 * - 同一实例内缓存，避免重复读取 Keychain。
 */
export function createDeviceIdentity(deps: DeviceIdentityDeps): DeviceIdentity {
  const platform = toMobilePlatform(deps.platform)

  let cachedDeviceId: string | null = null
  let cachedDeviceInfo: DeviceInfo | null = null

  async function loadPersisted(): Promise<string | null> {
    let raw: string | null

    try {
      raw = await readSecureString(deps.store, DEVICE_ID_KEY)
    } catch (cause) {
      throw new DeviceIdentityError('无法读取设备标识，已中止登录', { cause })
    }

    if (raw === null) {
      return null
    }

    const trimmed = raw.trim()

    if (DEVICE_ID_PATTERN.test(trimmed)) {
      return trimmed
    }

    // 内容损坏：先删掉，再按“首次启动”重新生成（同一安装实例仍只有一个有效标识）
    try {
      await deleteSecureValue(deps.store, DEVICE_ID_KEY)
    } catch (cause) {
      throw new DeviceIdentityError('设备标识损坏且无法清除', { cause })
    }

    return null
  }

  async function generate(): Promise<string> {
    const candidate = deps.randomUUID()

    if (!DEVICE_ID_PATTERN.test(candidate)) {
      throw new DeviceIdentityError('生成的设备标识不符合服务端格式要求')
    }

    try {
      await writeSecureString(deps.store, DEVICE_ID_KEY, candidate)
    } catch (cause) {
      // 没有持久化成功就不能对外提供该标识：否则每次启动都会换一个新的设备
      throw new DeviceIdentityError('无法保存设备标识，已中止登录', { cause })
    }

    return candidate
  }

  async function getDeviceId(): Promise<string> {
    if (cachedDeviceId) {
      return cachedDeviceId
    }

    cachedDeviceId = (await loadPersisted()) ?? (await generate())
    return cachedDeviceId
  }

  return {
    getDeviceId,

    async getDeviceInfo(): Promise<DeviceInfo> {
      if (cachedDeviceInfo) {
        return cachedDeviceInfo
      }

      const deviceId = await getDeviceId()
      const deviceName = normalizeDeviceName(deps.readDeviceName?.())

      cachedDeviceInfo = deviceName ? { deviceId, platform, deviceName } : { deviceId, platform }
      return cachedDeviceInfo
    }
  }
}
