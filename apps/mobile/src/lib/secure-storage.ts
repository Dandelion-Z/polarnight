/**
 * 安全存储的最小接口与 JSON 读写助手。
 *
 * 只依赖这一个接口，平台实现（expo-secure-store）在 `token-storage.ts` /
 * `device.ts` / `pending-refresh.ts` 的调用点注入。这样这些模块的纯逻辑
 * 可以在 Node 里直接测试，而不需要加载原生模块。
 */

/** expo-secure-store 中我们用到的三个方法 */
export type SecureStoreLike = {
  getItemAsync(key: string): Promise<string | null>
  setItemAsync(key: string, value: string): Promise<void>
  deleteItemAsync(key: string): Promise<void>
}

/**
 * 存储错误的原因：
 * - `unreadable`：Keychain/Keystore 本身读取失败，数据可能完好但暂时读不到；
 * - `corrupt`：内容存在但无法解析，已经被删除。
 */
export type SecureStorageFailure = 'unreadable' | 'corrupt'

/**
 * 安全存储读写失败。
 *
 * 调用方必须区分两种情况：
 * - `unreadable`：无法确定当前状态，必须中止操作（不要降级成“没有数据”）；
 * - `corrupt`：坏数据已删除，可以按“没有记录”处理。
 */
export class SecureStorageError extends Error {
  constructor(
    readonly operation: 'read' | 'write' | 'delete',
    readonly key: string,
    readonly failure: SecureStorageFailure = 'unreadable',
    options?: { cause?: unknown }
  ) {
    super(`安全存储${describe(operation)}失败：${key}`, options)
    this.name = 'SecureStorageError'
  }
}

function describe(operation: 'read' | 'write' | 'delete'): string {
  return operation === 'read' ? '读取' : operation === 'write' ? '写入' : '删除'
}

/** 读取原始字符串；失败时抛 {@link SecureStorageError}（failure = unreadable） */
export async function readSecureString(
  store: SecureStoreLike,
  key: string
): Promise<string | null> {
  try {
    return await store.getItemAsync(key)
  } catch (cause) {
    throw new SecureStorageError('read', key, 'unreadable', { cause })
  }
}

/** 写入原始字符串；失败时抛 {@link SecureStorageError} */
export async function writeSecureString(
  store: SecureStoreLike,
  key: string,
  value: string
): Promise<void> {
  try {
    await store.setItemAsync(key, value)
  } catch (cause) {
    throw new SecureStorageError('write', key, 'unreadable', { cause })
  }
}

/**
 * 删除某个 key。
 *
 * 删除失败同样抛错：调用方需要知道“清理没有生效”，
 * 否则会以为已经登出、实际凭证仍然留在设备上。
 */
export async function deleteSecureValue(store: SecureStoreLike, key: string): Promise<void> {
  try {
    await store.deleteItemAsync(key)
  } catch (cause) {
    throw new SecureStorageError('delete', key, 'unreadable', { cause })
  }
}

/**
 * 读取并解析 JSON。
 *
 * - 返回 null：key 不存在。
 * - 内容损坏（JSON 解析失败或 `parse` 拒绝）：删除该 key 后抛
 *   {@link SecureStorageError}，`failure = 'corrupt'`。
 * - 存储读取失败：抛 {@link SecureStorageError}，`failure = 'unreadable'`。
 */
export async function readSecureJson<T>(
  store: SecureStoreLike,
  key: string,
  parse: (value: unknown) => T | null
): Promise<T | null> {
  const raw = await readSecureString(store, key)

  if (raw === null) {
    return null
  }

  let parsedJson: unknown

  try {
    parsedJson = JSON.parse(raw)
  } catch (cause) {
    await deleteSecureValue(store, key)
    throw new SecureStorageError('read', key, 'corrupt', { cause })
  }

  const value = parse(parsedJson)

  if (value === null) {
    await deleteSecureValue(store, key)
    throw new SecureStorageError('read', key, 'corrupt')
  }

  return value
}
