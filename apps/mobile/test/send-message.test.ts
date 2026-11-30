import assert from 'node:assert/strict'
import test from 'node:test'
import type { MessageSendAck } from '@polarnight/shared-types'

import { sendChatMessage, type MessageSendSocket } from '../src/messages/send-message.ts'

type AckHandler = (response: unknown) => void

class FakeSocket implements MessageSendSocket {
  connected = true
  readonly emitted: Array<{ event: string; payload: unknown }> = []
  private ack: AckHandler | null = null
  private readonly disconnectHandlers: Array<() => void> = []

  emit(event: string, payload: unknown, ack: AckHandler): void {
    this.emitted.push({ event, payload })
    this.ack = ack
  }

  once(event: string, handler: () => void): void {
    if (event === 'disconnect') {
      this.disconnectHandlers.push(handler)
    }
  }

  off(event: string, handler: () => void): void {
    if (event !== 'disconnect') {
      return
    }
    const index = this.disconnectHandlers.indexOf(handler)
    if (index >= 0) {
      this.disconnectHandlers.splice(index, 1)
    }
  }

  respond(ack: MessageSendAck): void {
    this.ack?.(ack)
  }

  dropNetwork(): void {
    this.connected = false
    for (const handler of [...this.disconnectHandlers]) {
      handler()
    }
  }

  get disconnectListeners(): number {
    return this.disconnectHandlers.length
  }
}

const input = {
  toUserId: '2',
  messageId: '11111111-1111-4111-8111-111111111111',
  content: '你好'
}

const okAck: MessageSendAck = {
  ok: true,
  message: {
    id: '10',
    messageId: input.messageId,
    senderId: '1',
    receiverId: '2',
    content: '你好',
    createdAt: '2026-12-01T00:00:00.000000Z'
  }
}

test('未连接时立即返回 DISCONNECTED，不伪造成功', async () => {
  const socket = new FakeSocket()
  socket.connected = false

  const ack = await sendChatMessage(input, { getSocket: () => socket })

  assert.equal(ack.ok, false)
  assert.equal(ack.ok ? '' : ack.code, 'DISCONNECTED')
  assert.equal(socket.emitted.length, 0)
})

test('没有 Socket 实例时返回 DISCONNECTED', async () => {
  const ack = await sendChatMessage(input, { getSocket: () => null })

  assert.equal(ack.ok, false)
  assert.equal(ack.ok ? '' : ack.code, 'DISCONNECTED')
})

test('发送成功透传服务端消息并清理断线监听', async () => {
  const socket = new FakeSocket()
  const promise = sendChatMessage(input, { getSocket: () => socket })

  assert.deepEqual(socket.emitted[0], { event: 'message:send', payload: input })
  socket.respond(okAck)

  const ack = await promise
  assert.equal(ack.ok, true)
  assert.equal(ack.ok ? ack.message.id : '', '10')
  assert.equal(socket.disconnectListeners, 0)
})

test('发送过程中断线立即失败', async () => {
  const socket = new FakeSocket()
  const promise = sendChatMessage(input, { getSocket: () => socket })

  socket.dropNetwork()

  const ack = await promise
  assert.equal(ack.ok, false)
  assert.equal(ack.ok ? '' : ack.code, 'DISCONNECTED')
})

test('ACK 超时返回 TIMEOUT', async () => {
  const socket = new FakeSocket()
  const ack = await sendChatMessage(input, {
    getSocket: () => socket,
    timeoutMs: 5
  })

  assert.equal(ack.ok, false)
  assert.equal(ack.ok ? '' : ack.code, 'TIMEOUT')
  assert.equal(socket.disconnectListeners, 0)
})

test('ACK 结构异常返回 INVALID_ACK', async () => {
  const socket = new FakeSocket()
  const promise = sendChatMessage(input, { getSocket: () => socket })

  socket.respond({ unexpected: true } as unknown as MessageSendAck)

  const ack = await promise
  assert.equal(ack.ok, false)
  assert.equal(ack.ok ? '' : ack.code, 'INVALID_ACK')
})

test('服务端业务失败（非好友等）原样透传错误码', async () => {
  const socket = new FakeSocket()
  const promise = sendChatMessage(input, { getSocket: () => socket })

  socket.respond({ ok: false, code: 'NOT_FRIEND', message: '对方不是你的好友' })

  const ack = await promise
  assert.equal(ack.ok, false)
  assert.equal(ack.ok ? '' : ack.code, 'NOT_FRIEND')
})
