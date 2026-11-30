import type { AuthTokens, PendingRefresh, TokenStorage } from '@polarnight/api-client'
import {
  deleteSecureValue,
  readSecureJson,
  SecureStorageError,
  writeSecureString,
  type SecureStoreLike
} from './secure-storage'
import { createPendingRefreshStore } from './pending-refresh'

/**
 * TokenStorage 的纯逻辑实现（不依赖 React Native / Expo）。
 *
 * 平台适配（Expo SecureStore）在 `token-storage.ts` 里注入，便于在 Node 中测试：
 * - Access Token 只存内存，不落盘；
 * - Refresh Token 仅当 `autoLogin` 为 true 时写入安全存储；
 * - 清理凭证时同步清理 PendingRefresh。
 */

/** SecureStore key：Refresh Token 相关数据 */
export const REFRESH_TOKEN_KEY = 'polarnight.auth.refresh-token'

export type PersistedRefreshToken = {
  refreshToken: string
  refreshExpiresAt: number | null
  autoLogin: boolean
}

export function parsePersistedRefreshToken(value: unknown): PersistedRefreshToken | null {
  if (typeof value !== 'object' || value === null) {
    return null
  }

  const record = value as Record<string, unknown>
  const { refreshToken, refreshExpiresAt, autoLogin } = record

  if (typeof refreshToken !== 'string' || refreshToken.length === 0) {
    return null
  }

  if (refreshExpiresAt !== null && typeof refreshExpiresAt !== 'number') {
    return null
  }

  if (typeof autoLogin !== 'boolean') {
    return null
  }

  return { refreshToken, refreshExpiresAt, autoLogin }
}

export type TokenStorageDeps = {
  store: SecureStoreLike
  /** 时钟注入（测试用），默认 Date.now */
  now?: () => number
}

export type MobileTokenStorage = TokenStorage &
  Required<
    Pick<TokenStorage, 'getPendingRefresh' | 'savePendingRefresh' | 'clearPendingRefresh'>
  > & {
    /** 仅供测试 / 调试：清空内存缓存（不影响安全存储） */
    resetMemory(): void
  }

export function createTokenStorage(deps: TokenStorageDeps): MobileTokenStorage {
  const now = deps.now ?? (() => Date.now())
  const pendingStore = createPendingRefreshStore(deps.store)

  /** 进程内的凭证缓存（Access Token 不落盘） */
  let memoryTokens: AuthTokens | null = null

  /**
   * 读取持久化的 Refresh Token。
   *
   * - 没有记录 → null；
   * - 记录损坏 → 已被删除，按未登录处理；
   * - 存储读取失败 → 抛错（不能假装没有登录，否则会误清凭证）。
   */
  async function readPersisted(): Promise<PersistedRefreshToken | null> {
    try {
      return await readSecureJson(deps.store, REFRESH_TOKEN_KEY, parsePersistedRefreshToken)
    } catch (caught) {
      if (caught instanceof SecureStorageError && caught.failure === 'corrupt') {
        return null
      }

      throw caught
    }
  }

  return {
    getAccessToken(): string | null {
      return memoryTokens?.accessToken ?? null
    },

    async getRefreshToken(): Promise<string | null> {
      if (memoryTokens?.refreshToken) {
        const expiresAt = memoryTokens.refreshExpiresAt

        if (expiresAt === null || expiresAt > now()) {
          return memoryTokens.refreshToken
        }
      }

      const persisted = await readPersisted()

      if (!persisted) {
        return null
      }

      if (persisted.refreshExpiresAt !== null && persisted.refreshExpiresAt <= now()) {
        await deleteSecureValue(deps.store, REFRESH_TOKEN_KEY)
        return null
      }

      return persisted.refreshToken
    },

    async saveTokens(tokens: AuthTokens): Promise<void> {
      memoryTokens = tokens

      if (!tokens.autoLogin) {
        // 非自动登录：只保留在内存中，退出应用后即失效
        await deleteSecureValue(deps.store, REFRESH_TOKEN_KEY)
        return
      }

      const persisted: PersistedRefreshToken = {
        refreshToken: tokens.refreshToken,
        refreshExpiresAt: tokens.refreshExpiresAt,
        autoLogin: tokens.autoLogin
      }

      await writeSecureString(deps.store, REFRESH_TOKEN_KEY, JSON.stringify(persisted))
    },

    async clearTokens(): Promise<void> {
      memoryTokens = null

      // 先清 Refresh Token，再清待重试记录：即使第二步失败，
      // 也不会留下“指向已删除 Token 的待重试记录”。
      await deleteSecureValue(deps.store, REFRESH_TOKEN_KEY)
      await pendingStore.clearPendingRefresh()
    },

    getPendingRefresh(): Promise<PendingRefresh | null> {
      return pendingStore.getPendingRefresh()
    },

    savePendingRefresh(pending: PendingRefresh): Promise<void> {
      return pendingStore.savePendingRefresh(pending)
    },

    clearPendingRefresh(): Promise<void> {
      return pendingStore.clearPendingRefresh()
    },

    resetMemory(): void {
      memoryTokens = null
    }
  }
}
