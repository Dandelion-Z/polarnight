import assert from 'node:assert/strict'
import test from 'node:test'
import { createDeviceIdentity, DeviceIdentityError } from '../src/lib/device-identity'
import { createFakeSecureStore } from './helpers'

const DEVICE_ID_KEY = 'polarnight.device.id'
const FIXED_UUID = '9f8e7d6c-5b4a-4321-8765-0f1e2d3c4b5a'

function createIdentity(
  store = createFakeSecureStore(),
  options: { platform?: string; deviceName?: string | null; uuid?: string } = {}
) {
  let generated = 0

  const identity = createDeviceIdentity({
    store,
    randomUUID: () => {
      generated += 1
      return options.uuid ?? FIXED_UUID
    },
    platform: options.platform ?? 'ios',
    readDeviceName: () => (options.deviceName === undefined ? 'iPhone 15 Pro' : options.deviceName)
  })

  return { identity, store, generatedCount: () => generated }
}

test('首次调用生成 UUID 并写入安全存储', async () => {
  const { identity, store } = createIdentity()

  const deviceId = await identity.getDeviceId()

  assert.equal(deviceId, FIXED_UUID)
  assert.equal(store.data.get(DEVICE_ID_KEY), FIXED_UUID)
  assert.match(deviceId, /^[A-Za-z0-9_-]{16,64}$/)
})

test('第二次调用返回同一个 deviceId，且不重新生成', async () => {
  const { identity, generatedCount } = createIdentity()

  const first = await identity.getDeviceId()
  const second = await identity.getDeviceId()

  assert.equal(first, second)
  assert.equal(generatedCount(), 1)
})

test('相同实例的 getDeviceInfo 复用同一个 deviceId', async () => {
  const { identity } = createIdentity()

  const a = await identity.getDeviceInfo()
  const b = await identity.getDeviceInfo()

  assert.equal(a.deviceId, b.deviceId)
  assert.deepEqual(a, b)
})

test('应用实例重建后仍返回同一个 deviceId', async () => {
  const data = new Map<string, string>()
  const {
    identity: first,
    store: firstStore,
    generatedCount
  } = createIdentity(createFakeSecureStore(data))

  const deviceId = await first.getDeviceId()

  // 模拟进程重启：新的 identity 实例，读取同一份底层存储
  const { identity: second } = createIdentity(createFakeSecureStore(data))

  assert.equal(await second.getDeviceId(), deviceId)
  assert.equal(generatedCount(), 1)
  assert.equal(firstStore.data.get(DEVICE_ID_KEY), deviceId)
})

test('返回的 deviceId 满足服务端格式要求', async () => {
  const { identity } = createIdentity(undefined, {
    uuid: 'AbC-1234_5678-XYZ-9012-abcdefgh'
  })

  assert.match(await identity.getDeviceId(), /^[A-Za-z0-9_-]{16,64}$/)
})

test('iOS 上报 ios', async () => {
  const { identity } = createIdentity(undefined, { platform: 'ios' })

  assert.equal((await identity.getDeviceInfo()).platform, 'ios')
})

test('Android 上报 android', async () => {
  const { identity } = createIdentity(undefined, { platform: 'android' })

  assert.equal((await identity.getDeviceInfo()).platform, 'android')
})

test('其它平台直接拒绝', () => {
  for (const platform of ['web', 'windows', 'macos', 'linux']) {
    assert.throws(
      () => createDeviceIdentity({ store: createFakeSecureStore(), randomUUID: () => FIXED_UUID, platform }),
      DeviceIdentityError
    )
  }
})

test('设备名称缺失时省略 deviceName', async () => {
  const { identity, store } = createIdentity(undefined, { deviceName: null })
  const info = await identity.getDeviceInfo()

  assert.equal(info.deviceName, undefined)
  assert.equal('deviceName' in info, false)
  assert.equal(store.data.get(DEVICE_ID_KEY), FIXED_UUID)
})

test('设备名称去空白并被截断到 64 个字符', async () => {
  const { identity } = createIdentity(undefined, { deviceName: `  ${'x'.repeat(80)}  ` })

  assert.equal((await identity.getDeviceInfo()).deviceName, 'x'.repeat(64))
})

test('存储读取失败时抛错，不生成临时身份', async () => {
  const fake = createFakeSecureStore()
  fake.failNextRead = true

  let generated = 0
  const identity = createDeviceIdentity({
    store: fake,
    randomUUID: () => {
      generated += 1
      return FIXED_UUID
    },
    platform: 'ios'
  })

  await assert.rejects(() => identity.getDeviceId(), DeviceIdentityError)
  assert.equal(generated, 0)
})

test('存储写入失败时抛错，不返回未持久化的 deviceId', async () => {
  const fake = createFakeSecureStore()
  fake.failNextWrite = true

  const identity = createDeviceIdentity({
    store: fake,
    randomUUID: () => FIXED_UUID,
    platform: 'ios'
  })

  await assert.rejects(() => identity.getDeviceId(), DeviceIdentityError)
  assert.equal(fake.data.has(DEVICE_ID_KEY), false)
})

test('存储内容损坏时重新生成并覆盖', async () => {
  const fake = createFakeSecureStore()
  fake.data.set(DEVICE_ID_KEY, 'bad id')

  const identity = createDeviceIdentity({
    store: fake,
    randomUUID: () => FIXED_UUID,
    platform: 'android'
  })

  assert.equal(await identity.getDeviceId(), FIXED_UUID)
  assert.equal(fake.data.get(DEVICE_ID_KEY), FIXED_UUID)
})
