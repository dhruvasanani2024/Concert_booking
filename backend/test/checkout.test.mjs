import test from 'node:test'
import assert from 'node:assert/strict'
import { SectionCheckout, inventoryCache } from '../src/services/checkout.mjs'

test('100 overlapping attempts share one successful hold decision, independent groups still run', async () => {
  const checkout = new SectionCheckout()
  const calls = []
  const store = {
    async hold(owner, key, { seats }) {
      calls.push(owner)
      if (owner === 'blocked') throw Error('unavailable')
      return {
        id: key,
        status: 'HELD',
        seats,
        serverTime: 0,
        expiresAt: 300000,
      }
    },
  }
  const request = (owner, seats) =>
    checkout.reserve(store, owner, owner, { section: 1, seats })
  const results = await Promise.allSettled([
    request('blocked', [1, 2]),
    ...Array.from({ length: 100 }, (_, i) => request('buyer' + i, [2, 3])),
    request('other', [4]),
  ])
  assert.deepEqual(calls, ['blocked', 'buyer0', 'other'])
  assert.equal(results[1].status, 'fulfilled')
  assert.equal(results.filter((r) => r.reason?.status === 409).length, 99)
  // A later request always checks PostgreSQL again.
  await request('later', [2])
  assert.equal(calls.at(-1), 'later')
})

test('simultaneous viewers share one read and mutations invalidate the map', async () => {
  let reads = 0
  const cache = inventoryCache({ map: async () => ++reads })
  const results = await Promise.all(
    Array.from({ length: 1000 }, () => cache.read(1)),
  )
  assert.deepEqual([...new Set(results)], [1])
  cache.invalidate(1)
  assert.equal(await cache.read(1), 2)
})
