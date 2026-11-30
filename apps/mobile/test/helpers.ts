import type { SecureStoreLike } from '../src/lib/secure-storage'

export type FakeSecureStore = SecureStoreLike & {
  /** 底层数据，用于模拟“应用重启后重新读取同一份存储” */
  data: Map<string, string>
  failNextRead: boolean
  failNextWrite: boolean
  failNextDelete: boolean
  reads: number
  writes: number
  deletes: number
  resetFailures(): void
}

/**
 * 内存版 SecureStore，用于单元测试。
 *
 * 支持注入读 / 写 / 删失败，模拟 Keychain 异常；
 * 传入同一个 Map 可以模拟“应用重启后重新读取同一份存储”。
 */
export function createFakeSecureStore(
  data: Map<string, string> = new Map()
): FakeSecureStore {
  const store: FakeSecureStore = {
    data,
    failNextRead: false,
    failNextWrite: false,
    failNextDelete: false,
    reads: 0,
    writes: 0,
    deletes: 0,

    resetFailures(): void {
      store.failNextRead = false
      store.failNextWrite = false
      store.failNextDelete = false
    },

    async getItemAsync(key: string): Promise<string | null> {
      store.reads += 1

      if (store.failNextRead) {
        store.failNextRead = false
        throw new Error('keychain unavailable')
      }

      return data.get(key) ?? null
    },

    async setItemAsync(key: string, value: string): Promise<void> {
      store.writes += 1

      if (store.failNextWrite) {
        store.failNextWrite = false
        throw new Error('keychain write failed')
      }

      data.set(key, value)
    },

    async deleteItemAsync(key: string): Promise<void> {
      store.deletes += 1

      if (store.failNextDelete) {
        store.failNextDelete = false
        throw new Error('keychain delete failed')
      }

      data.delete(key)
    }
  }

  return store
}
