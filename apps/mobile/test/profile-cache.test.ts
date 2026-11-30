import assert from 'node:assert/strict'
import test from 'node:test'
import type { UserProfile } from '@polarnight/shared-types'

import {
  clearProfileCache,
  profileQueryKey,
  writeProfileCache,
  type ProfileCacheClient
} from '../src/profile/profile-cache'

const PROFILE: UserProfile = {
  id: '7',
  uid: '100001',
  nickname: 'Alice',
  avatarUrl: null,
  signature: null,
  countryCode: 'CN',
  provinceCode: null,
  cityCode: null,
  gender: 'female',
  birthDate: '2000-03-15',
  age: 26,
  level: 1,
  activityPoints: 0
}

function createFakeCache() {
  const calls: { type: 'set' | 'remove'; key: readonly unknown[]; data?: unknown }[] = []
  let stored: unknown = undefined

  const cache = {
    setQueryData: (key: readonly unknown[], data: UserProfile) => {
      calls.push({ type: 'set', key, data })
      stored = data
      return data
    },
    removeQueries: (filters: { queryKey: readonly unknown[] }) => {
      calls.push({ type: 'remove', key: filters.queryKey })
      stored = undefined
    }
  } as unknown as ProfileCacheClient

  return {
    cache,
    calls,
    getStored: () => stored
  }
}

test('修改成功后写入查询缓存，页面无需重新拉取', () => {
  const { cache, calls, getStored } = createFakeCache()

  writeProfileCache(cache, PROFILE)

  assert.deepEqual(calls, [{ type: 'set', key: profileQueryKey, data: PROFILE }])
  assert.deepEqual(getStored(), PROFILE)
})

test('登出时清除资料缓存，避免残留上一个账号的数据', () => {
  const { cache, calls, getStored } = createFakeCache()
  writeProfileCache(cache, PROFILE)

  clearProfileCache(cache)

  assert.deepEqual(calls.at(-1), { type: 'remove', key: profileQueryKey })
  assert.equal(getStored(), undefined)
})
