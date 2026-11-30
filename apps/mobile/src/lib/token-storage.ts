import * as SecureStore from 'expo-secure-store'
import type { AuthTokens, TokenStorage } from '@polarnight/api-client'

/**
 * 移动端的 Token 存储适配器。
 *
 * - Access Token 只存在内存里（生命周期 = 进程），不做持久化。
 * - Refresh Token 写入 Expo SecureStore（iOS Keychain / Android Keystore 加密），
 *   只有 `autoLogin` 为 true 时才持久化；非自动登录的会话在进程退出后即丢弃。
 * - api-client 只依赖 {@link TokenStorage} 接口，不直接引用 expo-secure-store。
 */

/** SecureStore 的 key：只保存 Refresh Token 相关信息 */
const REFRESH_TOKEN_KEY = 'polarnight.auth.refresh-token'

type PersistedRefreshToken = {
  refreshToken: string
  refreshExpiresAt: number | null
  autoLogin: boolean
}

/** 进程内的凭证缓存（Access Token 不落盘） */
let memoryTokens: AuthTokens | null = null

function isPersistedRefreshToken(value: unknown): value is PersistedRefreshToken {
  if (typeof value !== 'object' || value === null) {
    return false
  }

  const record = value as Record<string, unknown>

  return typeof record.refreshToken === 'string' && record.refreshToken.length > 0
}

async function readPersisted(): Promise<PersistedRefreshToken | null> {
  try {
    const raw = await SecureStore.getItemAsync(REFRESH_TOKEN_KEY)

    if (!raw) {
      return null
    }

    const parsed: unknown = JSON.parse(raw)

    if (!isPersistedRefreshToken(parsed)) {
      await SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY)
      return null
    }

    return parsed
  } catch {
    // 读取失败（密钥不可用、数据损坏）时按未登录处理
    return null
  }
}

export const mobileTokenStorage: TokenStorage = {
  getAccessToken: (): string | null => memoryTokens?.accessToken ?? null,

  async getRefreshToken(): Promise<string | null> {
    if (memoryTokens?.refreshToken) {
      const expiresAt = memoryTokens.refreshExpiresAt

      if (expiresAt === null || expiresAt > Date.now()) {
        return memoryTokens.refreshToken
      }
    }

    const persisted = await readPersisted()

    if (!persisted) {
      return null
    }

    if (persisted.refreshExpiresAt !== null && persisted.refreshExpiresAt <= Date.now()) {
      await SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY)
      return null
    }

    return persisted.refreshToken
  },

  async saveTokens(tokens: AuthTokens): Promise<void> {
    memoryTokens = tokens

    if (!tokens.autoLogin) {
      // 非自动登录：只保留在内存中，退出应用后即失效
      await SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY)
      return
    }

    const persisted: PersistedRefreshToken = {
      refreshToken: tokens.refreshToken,
      refreshExpiresAt: tokens.refreshExpiresAt,
      autoLogin: tokens.autoLogin
    }

    await SecureStore.setItemAsync(REFRESH_TOKEN_KEY, JSON.stringify(persisted))
  },

  async clearTokens(): Promise<void> {
    memoryTokens = null
    await SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY)
  }
}

/** 仅供测试 / 调试：清空内存缓存（不影响 SecureStore） */
export function resetMobileTokenMemory(): void {
  memoryTokens = null
}
