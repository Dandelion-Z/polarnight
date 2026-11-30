/**
 * 生成 Refresh 幂等请求 ID（UUID v4 形式）。
 *
 * 服务端要求 `refreshRequestId` 是 UUID；网络超时重试必须复用同一个 ID，
 * 因此调用方应在“一次逻辑刷新”开始前生成一次，并在重试时传入同一个值。
 */
export function createRefreshRequestId(): string {
  const cryptoApi = globalThis.crypto as Crypto | undefined

  if (cryptoApi && typeof cryptoApi.randomUUID === 'function') {
    return cryptoApi.randomUUID()
  }

  // 极少数运行时没有 crypto.randomUUID（老版本 Hermes 等）：
  // 这里只需要唯一性，不用于安全用途，用 Math.random 填充 RFC 4122 v4 结构。
  const bytes = new Uint8Array(16)

  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Math.floor(Math.random() * 256)
  }

  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80

  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')

  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}
