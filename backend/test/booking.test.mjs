import { signToken } from '../src/services/auth.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { openStore } from '../src/db/store.mjs'
import { BookingQueue } from '../src/services/queue.mjs'
import { app } from '../src/app.mjs'
import { randomUUID } from 'node:crypto'

test('100 concurrent HTTP requests produce exactly one hold', async (t) => {
  const store = await fresh()
  const hold = store.hold
  let calls = 0
  store.hold = (...args) => {
    calls++
    return hold(...args)
  }
  const server = app(store)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const url = 'http://127.0.0.1:' + server.address().port + '/api/holds'
  const results = await Promise.all(
    Array.from({ length: 100 }, async () => {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + signToken(randomUUID()),
          'Idempotency-Key': 'one',
        },
        body: JSON.stringify({ section: 1, seats: [1] }),
      })
      await response.json()
      return response.status
    }),
  )
  console.log('PostgreSQL hold calls for 100 requests:', calls)
  assert.equal(results.filter((s) => s === 200).length, 1)
  assert.equal(results.filter((s) => s === 409).length, 99)
})

test('FIFO continues after rejection', async () => {
  const q = new BookingQueue(),
    turns = []
  await Promise.allSettled(
    [1, 2, 3].map((n) =>
      q.enqueue(() => {
        turns.push(n)
        if (n === 2) throw Error()
      }),
    ),
  )
  assert.deepEqual(turns, [1, 2, 3])
})

test('simultaneous retries keep one deadline and payment cannot race a release into a second sale', async t => {
  const db = await fresh()
  t.after(db.close)
  const [first, retry] = await Promise.all([[1,2],[2,1]].map(seats =>
    db.hold('owner', 'same-order', {section: 99, seats})))
  assert.equal(first.id, retry.id)
  assert.equal(first.expiresAt, retry.expiresAt)
  const outcomes = await Promise.allSettled(['release','pay'].map(action =>
    db.booking('owner',first.id,action)))
  assert.equal(outcomes.filter(result=>result.status==='fulfilled').length,1)
  assert.equal(outcomes.find(result=>result.status==='rejected').reason.status,409)
  const current=await db.booking('owner',first.id)
  const next=()=>db.hold('other','new-order',{section:99,seats:[2]})
  if(current.status==='RELEASED') assert.equal((await next()).status,'HELD')
  else {
    assert.equal(current.status,'PAYMENT_PENDING')
    await assert.rejects(next(),{status:409})
  }
})

function fresh(ttl) {
  return openStore('concert_test_' + randomUUID().replaceAll('-', ''), ttl)
}

test('A and C reserve their pairs, B sees only seat 12 blocked and 13 stays free', async (t) => {
  const server = app(await fresh())
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const base = 'http://127.0.0.1:' + server.address().port + '/api/'
  const reserve = (seats) =>
    fetch(base + 'holds', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + signToken(randomUUID()),
        'Idempotency-Key': 'first',
      },
      body: JSON.stringify({ section: 1, seats }),
    })
  const a = await reserve([11, 12])
  assert.equal((await a.json()).status, 'HELD')
  const [b, c] = await Promise.all([reserve([12, 13]), reserve([14, 15])])
  assert.equal(b.status, 409)
  assert.deepEqual((await b.json()).conflicts, [{ seat: 12, status: 'HELD' }])
  assert.equal((await c.json()).status, 'HELD')
  const map = await (await fetch(base + 'seats')).json()
  assert.deepEqual(map.states.slice(10, 15), [
    'HELD',
    'HELD',
    'AVAILABLE',
    'HELD',
    'HELD',
  ])
})

test('pending payment survives the original deadline and delayed cleanup', async (t) => {
  const db = await fresh(5000)
  t.after(db.close)
  const selection = { section: 17, seats: [11, 12] }
  const hold = await db.hold('alice', 'order', selection)
  const payment = await db.booking('alice', hold.id, 'pay')
  assert.equal(payment.status, 'PAYMENT_PENDING')
  // Simulate a stopped worker. No settlement until after the original deadline.
  await new Promise((resolve) => setTimeout(resolve, 5100))
  await db.sweep()
  assert.equal((await db.map(17)).states[10], 'PAYMENT_PENDING')
  await assert.rejects(db.hold('bob', 'order', selection), /unavailable/)
  await db.settle()
  const sale = await db.booking('alice', hold.id)
  assert.equal(sale.status, 'SOLD')
  assert.ok(sale.receipt)
})

test('parallel database calls, group conflicts, ownership and payment retries', async (t) => {
  const db = await fresh()
  t.after(db.close)
  const hold = (user, seats) => db.hold(user, 'key', { section: 1, seats })
  const results = await Promise.allSettled([hold('a', [2]), hold('b', [2])])
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1)
  const winner = results[0].value ? 'a' : 'b'
  const b = await hold(winner, [2])
  assert.equal(b.id, results.find((r) => r.value).value.id)
  await assert.rejects(hold(winner, [1]), /Key/)
  await assert.rejects(hold('c', [1, 2]), /unavailable/)
  assert.equal((await db.map(1)).states[0], 'AVAILABLE')
  await assert.rejects(db.booking('c', b.id, 'pay'), /not found/)
  const pending = await db.booking(winner, b.id, 'pay')
  assert.equal(pending.status, 'PAYMENT_PENDING')
  assert.equal(pending.receipt, null)
  await assert.rejects(db.booking(winner, b.id, 'release'), /PAYMENT_PENDING/)
  await assert.rejects(hold('other', [2]), /unavailable/)
  await new Promise((resolve) => setTimeout(resolve, 3100))
  await Promise.all([db.settle(), db.settle()])
  const sale = await db.booking(winner, b.id)
  assert.equal(sale.status, 'SOLD')
  assert.ok(sale.receipt)
  assert.equal((await db.booking(winner, b.id, 'pay')).receipt, sale.receipt)
  assert.equal((await db.map(1)).states[1], 'SOLD')
  await assert.rejects(hold('d', [2]), {
    status: 409,
    conflicts: [{ seat: 2, status: 'SOLD' }],
  })
})

test('expired checkout cannot affect the next owner', async (t) => {
  const db = await fresh(50)
  t.after(db.close)
  const book = (key) => db.hold('a', key, { section: 500, seats: [100] })
  const first = await book('one')
  await new Promise((resolve) => setTimeout(resolve, 70))
  await assert.rejects(db.booking('a', first.id, 'pay'), /EXPIRED/)
  await book('two')
  await db.sweep()
  await assert.rejects(db.booking('a', first.id, 'release'), /EXPIRED/)
})

test('release and decline free seats', async (t) => {
  const db = await fresh()
  t.after(db.close)
  for (const action of ['release', 'decline']) {
    const b = await db.hold('a', action, { section: 2, seats: [1] })
    await db.booking('a', b.id, action)
    if (action === 'decline') {
      await new Promise((resolve) => setTimeout(resolve, 3100))
      await db.settle()
      assert.equal((await db.booking('a', b.id)).status, 'DECLINED')
    }
    assert.equal((await db.map(2)).states[0], 'AVAILABLE')
    const history = await db.history('a')
    assert.deepEqual(
      history.map((item) => item.status),
      action === 'release' ? [] : ['DECLINED'],
    )
  }
})
