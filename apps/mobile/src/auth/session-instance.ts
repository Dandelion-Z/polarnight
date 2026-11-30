import { getApiClient } from '@/lib/api-client'
import { getDeviceInfo } from '@/lib/device'
import { mobileTokenStorage } from '@/lib/token-storage'

import { createAuthSession } from './session'

/**
 * 真实环境下的认证编排实例。
 *
 * 单独放一层是为了让 `session.ts` 保持纯逻辑（可被 node 测试直接 import），
 * 而 Expo 相关模块（SecureStore / Device / Crypto）只在这里出现。
 */
export const authSession = createAuthSession({
  getClient: () => getApiClient(),
  getDeviceInfo,
  getRefreshToken: async () => mobileTokenStorage.getRefreshToken()
})
