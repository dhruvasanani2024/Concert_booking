import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { app } from '../src/app.mjs'
import { openStore } from '../src/db/store.mjs'

test('accounts, JWT ownership, closed backstage, server prices and history', async (t) => {
  const db = await openStore('concert_test_' + randomUUID().replaceAll('-', ''))
  const server = app(db)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  async function request(path, data, token) {
    const res = await fetch(
      'http://127.0.0.1:' + server.address().port + '/api/' + path,
      {
        method: data ? 'POST' : 'GET',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + token,
          'Idempotency-Key': 'test',
        },
        body: data ? JSON.stringify(data) : undefined,
      },
    )
    return { status: res.status, ...{ data: await res.json() } }
  }
  const creds = { email: 'demo@example.com', password: randomUUID() }
  const a = (await request('auth/register', creds)).data
  assert.ok(a.token)
  assert.equal((await request('auth/register', creds)).status, 409)
  assert.equal(
    (await request('auth/login', { ...creds, password: randomUUID() })).status,
    401,
  )
  assert.equal((await request('bookings', null, a.token + 'bad')).status, 401)
  assert.equal(
    (await request('holds', { section: 501, seats: [1] }, a.token)).status,
    400,
  )
  const hold = (
    await request('holds', { section: 241, seats: [1, 2], total: 1 }, a.token)
  ).data
  assert.equal(hold.total, 8800)
  assert.equal((await request('seats?section=251')).data.price, 1900)
  assert.equal((await request('seats?section=11')).data.price, 900)
  const b = (
    await request('auth/register', { ...creds, email: 'b@example.com' })
  ).data
  assert.equal(
    (await request('bookings/' + hold.id + '/pay', {}, b.token)).status,
    404,
  )
  const login = (await request('auth/login', creds)).data
  assert.equal(
    (await request('bookings', null, login.token)).data[0].id,
    hold.id,
  )
  assert.equal(
    (await request('bookings/' + hold.id + '/pay', {}, login.token)).data
      .status,
    'PAYMENT_PENDING',
  )
  await new Promise((resolve) => setTimeout(resolve, 5500))
  const sale = (await request('bookings/' + hold.id, null, login.token)).data
  assert.equal(sale.status, 'SOLD')
  assert.ok(sale.receipt)
})
