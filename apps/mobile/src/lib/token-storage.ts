import * as SecureStore from 'expo-secure-store'
import { createTokenStorage, type MobileTokenStorage } from './token-storage-core'

/**
 * 移动端 Token 存储（Expo SecureStore 适配层）。
 *
 * 逻辑实现见 `token-storage-core.ts`：Access Token 只在内存，
 * Refresh Token 与 PendingRefresh 写入 iOS Keychain / Android Keystore。
 */

export const mobileTokenStorage: MobileTokenStorage = createTokenStorage({ store: SecureStore })

/** 仅供测试 / 调试：清空内存缓存（不影响 SecureStore） */
export function resetMobileTokenMemory(): void {
  mobileTokenStorage.resetMemory()
}
