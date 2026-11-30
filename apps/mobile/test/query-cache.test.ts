import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { resetAccountCaches } from '../src/lib/query-cache'

describe('resetAccountCaches', () => {
  it('清空全部 Query 与 Mutation 缓存', () => {
    const calls: string[] = []
    const client = {
      clear(): void {
        calls.push('clear')
      }
    }

    resetAccountCaches(client)

    assert.deepEqual(calls, ['clear'])
  })

  it('可重复调用（重复登出不会抛错）', () => {
    let count = 0
    const client = {
      clear(): void {
        count += 1
      }
    }

    resetAccountCaches(client)
    resetAccountCaches(client)

    assert.equal(count, 2)
  })
})
