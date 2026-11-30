import type { PendingRefresh } from '@polarnight/api-client'
import {
  deleteSecureValue,
  readSecureJson,
  writeSecureString,
  type SecureStoreLike
} from './secure-storage'

/**
 * PendingRefresh 的安全持久化。
 *
 * 记录结构（与 `@polarnight/api-client` 的 {@link PendingRefresh} 完全一致）：
 *
 * ```json
 * { "refreshToken": "...", "refreshRequestId": "<uuid>", "startedAt": 1730000000000 }
 * ```
 *
 * 写入时机由 api-client 的刷新控制器保证：**先写这条记录，再发刷新请求**。
 * 因此应用在任意时刻被杀掉，重启后都能读到“上次刷新到底用了哪个 requestId”。
 */

/** SecureStore key：待确认的刷新（与 refresh token 分开存放） */
export const PENDING_REFRESH_KEY = 'polarnight.auth.pending-refresh'

const REFRESH_REQUEST_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

/** 校验一条记录是否是完整的 PendingRefresh；任何字段不合法都返回 null */
export function parsePendingRefresh(value: unknown): PendingRefresh | null {
  if (typeof value !== 'object' || value === null) {
    return null
  }

  const record = value as Record<string, unknown>
  const { refreshToken, refreshRequestId, startedAt } = record

  if (typeof refreshToken !== 'string' || refreshToken.length === 0) {
    return null
  }

  if (typeof refreshRequestId !== 'string' || !REFRESH_REQUEST_ID_PATTERN.test(refreshRequestId)) {
    return null
  }

  if (typeof startedAt !== 'number' || !Number.isFinite(startedAt) || startedAt <= 0) {
    return null
  }

  return { refreshToken, refreshRequestId, startedAt }
}

export type PendingRefreshStore = {
  getPendingRefresh(): Promise<PendingRefresh | null>
  savePendingRefresh(pending: PendingRefresh): Promise<void>
  clearPendingRefresh(): Promise<void>
}

/**
 * 基于安全存储的 PendingRefresh 仓库。
 *
 * 读写失败都会抛错，而不是返回 null：刷新控制器在这种情况下会中止本轮刷新，
 * 不会带着“可能已经轮换过的旧 Token”发请求（那会被服务端当成重放）。
 */
export function createPendingRefreshStore(store: SecureStoreLike): PendingRefreshStore {
  return {
    getPendingRefresh(): Promise<PendingRefresh | null> {
      return readSecureJson(store, PENDING_REFRESH_KEY, parsePendingRefresh)
    },

    async savePendingRefresh(pending: PendingRefresh): Promise<void> {
      const validated = parsePendingRefresh(pending)

      if (!validated) {
        throw new TypeError('PendingRefresh 记录不完整，拒绝写入安全存储')
      }

      await writeSecureString(store, PENDING_REFRESH_KEY, JSON.stringify(validated))
    },

    clearPendingRefresh(): Promise<void> {
      return deleteSecureValue(store, PENDING_REFRESH_KEY)
    }
  }
}
