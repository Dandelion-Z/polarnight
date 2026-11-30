import assert from 'node:assert/strict'
import test from 'node:test'
import type { PendingRefresh } from '@polarnight/api-client'
import { PENDING_REFRESH_KEY, createPendingRefreshStore } from '../src/lib/pending-refresh'
import { SecureStorageError } from '../src/lib/secure-storage'
import { createFakeSecureStore } from './helpers'

const pending: PendingRefresh = {
  refreshToken: 'A'.repeat(43),
  refreshRequestId: '0f0f0f0f-1111-4222-8333-444455556666',
  startedAt: 1_730_000_000_000
}

test('首次写入后可以读取到完全相同的记录', async () => {
  const store = createPendingRefreshStore(createFakeSecureStore())

  await store.savePendingRefresh(pending)

  assert.deepEqual(await store.getPendingRefresh(), pending)
})

test('没有记录时返回 null', async () => {
  const store = createPendingRefreshStore(createFakeSecureStore())

  assert.equal(await store.getPendingRefresh(), null)
})

test('清理后返回 null', async () => {
  const fake = createFakeSecureStore()
  const store = createPendingRefreshStore(fake)

  await store.savePendingRefresh(pending)
  await store.clearPendingRefresh()

  assert.equal(await store.getPendingRefresh(), null)
  assert.equal(fake.data.has(PENDING_REFRESH_KEY), false)
})

test('应用实例重建后仍能读到原来的记录', async () => {
  const data = new Map<string, string>()
  const before = createPendingRefreshStore(createFakeSecureStore(data))
  await before.savePendingRefresh(pending)

  // 模拟进程重启：新的 store 实例，读取同一份底层存储
  const after = createPendingRefreshStore(createFakeSecureStore(data))

  assert.deepEqual(await after.getPendingRefresh(), pending)
})

test('requestId 与对应的旧 Refresh Token 绑定存储', async () => {
  const store = createPendingRefreshStore(createFakeSecureStore())
  const other: PendingRefresh = {
    refreshToken: 'B'.repeat(43),
    refreshRequestId: '11112222-3333-4444-8555-666677778888',
    startedAt: 1_730_000_100_000
  }

  await store.savePendingRefresh(pending)
  const read = await store.getPendingRefresh()
  assert.equal(read?.refreshToken, pending.refreshToken)
  assert.equal(read?.refreshRequestId, pending.refreshRequestId)

  // 覆盖写入时绑定关系跟着变
  await store.savePendingRefresh(other)
  const replaced = await store.getPendingRefresh()
  assert.deepEqual(replaced, other)
})

test('JSON 损坏时抛错并删除坏数据，不返回不完整记录', async () => {
  const fake = createFakeSecureStore()
  fake.data.set(PENDING_REFRESH_KEY, '{"refreshToken": "abc", ')
  const store = createPendingRefreshStore(fake)

  await assert.rejects(
    () => store.getPendingRefresh(),
    (error: unknown) =>
      error instanceof SecureStorageError && error.failure === 'corrupt'
  )

  assert.equal(fake.data.has(PENDING_REFRESH_KEY), false)
  assert.equal(await store.getPendingRefresh(), null)
})

test('字段缺失或非法时同样视为损坏', async () => {
  const cases: unknown[] = [
    { refreshToken: 'x', refreshRequestId: 'not-a-uuid', startedAt: 1 },
    { refreshToken: '', refreshRequestId: pending.refreshRequestId, startedAt: 1 },
    { refreshToken: 'x'.repeat(43), refreshRequestId: pending.refreshRequestId, startedAt: 0 },
    { refreshToken: 'x'.repeat(43), refreshRequestId: pending.refreshRequestId },
    { refreshToken: 123, refreshRequestId: pending.refreshRequestId, startedAt: 1 },
    []
  ]

  for (const value of cases) {
    const fake = createFakeSecureStore()
    fake.data.set(PENDING_REFRESH_KEY, JSON.stringify(value))
    const store = createPendingRefreshStore(fake)

    await assert.rejects(
      () => store.getPendingRefresh(),
      (error: unknown) =>
        error instanceof SecureStorageError && error.failure === 'corrupt'
    )
    assert.equal(fake.data.has(PENDING_REFRESH_KEY), false)
  }
})

test('存储读取失败时抛错，不当作“没有待重试记录”', async () => {
  const fake = createFakeSecureStore()
  await createPendingRefreshStore(fake).savePendingRefresh(pending)

  fake.failNextRead = true

  await assert.rejects(
    () => createPendingRefreshStore(fake).getPendingRefresh(),
    (error: unknown) =>
      error instanceof SecureStorageError && error.failure === 'unreadable'
  )
})

test('存储写入失败时抛错（刷新控制器会在发请求前中止）', async () => {
  const fake = createFakeSecureStore()
  fake.failNextWrite = true

  await assert.rejects(() => createPendingRefreshStore(fake).savePendingRefresh(pending))
  assert.equal(fake.data.has(PENDING_REFRESH_KEY), false)
})

test('拒绝写入不完整的记录', async () => {
  const store = createPendingRefreshStore(createFakeSecureStore())

  await assert.rejects(() =>
    store.savePendingRefresh({
      refreshToken: '',
      refreshRequestId: pending.refreshRequestId,
      startedAt: pending.startedAt
    })
  )
})
