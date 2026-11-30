import type { MessageSendAck, SendMessageInput } from '@polarnight/shared-types'

/** 发送所需的最小 Socket 形态，便于在单元测试里注入假实现 */
export type MessageSendSocket = {
  readonly connected: boolean
  emit: (event: string, payload: unknown, ack: (response: unknown) => void) => void
  once: (event: string, handler: () => void) => void
  off: (event: string, handler: () => void) => void
}

export type SendMessageDeps = {
  getSocket: () => MessageSendSocket | null
  timeoutMs?: number
}

const DEFAULT_ACK_TIMEOUT_MS = 10_000

export const DISCONNECTED_ACK: MessageSendAck = {
  ok: false,
  code: 'DISCONNECTED',
  message: '当前未连接到服务器，请稍后重试'
}

function isSendMessageAck(value: unknown): value is MessageSendAck {
  if (typeof value !== 'object' || value === null) {
    return false
  }

  const candidate = value as { ok?: unknown; code?: unknown; message?: unknown }
  if (candidate.ok === true) {
    return typeof candidate.message === 'object' && candidate.message !== null
  }

  return typeof candidate.code === 'string' && typeof candidate.message === 'string'
}

/**
 * 通过 Socket.IO 发送一条文本消息并等待服务端 ACK。
 *
 * 规则与服务端 `message:send` 一致：
 * - 断线时立刻返回 DISCONNECTED，不排队、不假装成功；
 * - 超时返回 TIMEOUT，调用方重试必须复用同一个 messageId（服务端按 messageId 幂等）；
 * - ACK 结构无法识别时返回 INVALID_ACK，避免把异常响应当成功。
 */
export function sendChatMessage(
  input: SendMessageInput,
  deps: SendMessageDeps
): Promise<MessageSendAck> {
  const socket = deps.getSocket()

  if (!socket || !socket.connected) {
    return Promise.resolve(DISCONNECTED_ACK)
  }

  const timeoutMs = deps.timeoutMs ?? DEFAULT_ACK_TIMEOUT_MS

  return new Promise<MessageSendAck>((resolve) => {
    let settled = false
    let timer: ReturnType<typeof setTimeout> | null = null

    const finish = (result: MessageSendAck): void => {
      if (settled) {
        return
      }
      settled = true
      if (timer !== null) {
        clearTimeout(timer)
      }
      socket.off('disconnect', onDisconnect)
      resolve(result)
    }

    const onDisconnect = (): void => {
      finish({
        ok: false,
        code: 'DISCONNECTED',
        message: '连接已断开，请重试（请复用同一条消息）'
      })
    }

    socket.once('disconnect', onDisconnect)
    timer = setTimeout(() => {
      finish({
        ok: false,
        code: 'TIMEOUT',
        message: '发送确认超时，请重试（请复用同一条消息）'
      })
    }, timeoutMs)

    socket.emit('message:send', input, (response: unknown) => {
      if (!isSendMessageAck(response)) {
        finish({
          ok: false,
          code: 'INVALID_ACK',
          message: '服务器返回了无法识别的发送结果'
        })
        return
      }
      finish(response)
    })
  })
}
