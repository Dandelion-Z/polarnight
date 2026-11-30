import * as Crypto from 'expo-crypto'
import * as Device from 'expo-device'
import * as SecureStore from 'expo-secure-store'
import { Platform } from 'react-native'
import {
  createDeviceIdentity,
  DeviceIdentityError,
  type DeviceInfo,
  type MobilePlatform
} from './device-identity'

/**
 * 移动端设备身份入口（React Native / Expo 接线层）。
 *
 * 下一批的登录流程应当直接调用 {@link getDeviceInfo}，不要自己拼装设备信息。
 */

/** 设备型号名称：优先 `modelName`（如 iPhone 15 / Pixel 7），拿不到就省略 */
function readDeviceName(): string | null {
  const modelName = Device.modelName

  if (typeof modelName === 'string' && modelName.trim().length > 0) {
    return modelName
  }

  return null
}

/** Expo SecureStore 适配（iOS Keychain / Android Keystore） */
const identity = createDeviceIdentity({
  store: SecureStore,
  randomUUID: () => Crypto.randomUUID(),
  platform: Platform.OS,
  readDeviceName
})

/** 读取（或首次生成并持久化）稳定的 deviceId */
export function getDeviceId(): Promise<string> {
  return identity.getDeviceId()
}

/** 认证接口需要的设备信息：`{ deviceId, platform, deviceName? }` */
export function getDeviceInfo(): Promise<DeviceInfo> {
  return identity.getDeviceInfo()
}

/** 当前平台的移动端标识；非 iOS/Android 会抛错 */
export function getMobilePlatform(): MobilePlatform {
  if (Platform.OS === 'ios' || Platform.OS === 'android') {
    return Platform.OS
  }

  throw new DeviceIdentityError(`当前平台不支持移动端认证：${Platform.OS}`)
}

export { DeviceIdentityError }
export type { DeviceInfo, MobilePlatform }
