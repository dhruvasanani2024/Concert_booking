import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { JSDOM } from 'jsdom'
import { setTimeout as delay } from 'node:timers/promises'

test('local selection and valid details precede the first hold, losers can retry', async (t) => {
  const dom = new JSDOM(readFileSync('dist/index.html', 'utf8'), {
    url: 'http://localhost/',
    runScripts: 'outside-only',
    pretendToBeVisual: true,
  })
  const w = dom.window
  w.sessionStorage.token = 'test-session'
  t.after(() => w.close())
  const get = (selector) => w.document.querySelector(selector)
  async function until(predicate) {
    for (let i = 0; i < 100; i++) {
      if (predicate()) return
      await delay(20)
    }
    assert.fail(
      w.document.querySelector('aside')?.textContent || 'Missing checkout',
    )
  }
  const posts = []
  let refresh
  const schedule = w.setTimeout.bind(w)
  w.setTimeout = (fn,ms,...args) => {
    if(ms===5000) {refresh=fn; return}
    return schedule(fn,ms,...args)
  }
  let taken=false
  w.fetch = async (path, opts) => {
    if (opts.method === 'GET')
      return {
        ok: true,
        json: async () => ({
          section: 1,
          price: 2500,
          states: Array(100).fill('AVAILABLE').fill(taken?'SOLD':'AVAILABLE',2,3),
        }),
      }
    posts.push({ path, body: JSON.parse(opts.body) })
    if (posts.length === 1)
      return {
        ok: false,
        status: 409,
        json: async () => ({
          error: 'Seat taken.',
          conflicts: [{ seat: 1, status: 'HELD' }],
        }),
      }
    return {
      ok: true,
      json: async () => ({
        section: 1,
        id: 'abc',
        status: 'HELD',
        seats: [2],
        total: 2500,
        serverTime: 0,
        expiresAt: 300000,
      }),
    }
  }
  const entry = w.document
    .querySelector('script[type=module]')
    .getAttribute('src')
  w.eval(readFileSync('dist' + entry, 'utf8'))
  async function review(seat) {
    await until(() => get('#grid button'))
    get('#grid button:nth-child(' + seat + ')').click()
    await until(() => !get('#primary').disabled)
    get('#primary').click()
    await until(() => get('#details'))
  }
  await until(()=>get('#grid button') && refresh)
  get('#grid button:nth-child(3)').click()
  await until(()=>!get('#primary').disabled)
  taken=true
  await refresh()
  await until(()=>get('#error')?.textContent.includes('No longer available: 3'))
  assert.equal(get('#primary').disabled,true)
  assert.equal(get('#grid button:nth-child(3)').disabled,true)
  await review(1)
  assert.equal(get('[role=timer]'), null)
  get('#primary').click()
  assert.equal(posts.length, 0)
  for (const [index, value] of ['Test Guest', 'guest@example.com'].entries()) {
    const input = w.document.querySelectorAll('input')[index]
    Object.getOwnPropertyDescriptor(
      w.HTMLInputElement.prototype,
      'value',
    ).set.call(input, value)
    input.dispatchEvent(new w.Event('input', { bubbles: true }))
    await delay(10)
  }
  assert.equal(posts.length, 0)
  get('#primary').click()
  await until(() =>
    get('#error')?.textContent.includes('Seat 1 is temporarily held'),
  )
  assert.match(get('#error').textContent, /No seats were reserved for you/)
  assert.equal(posts[0].path, '/api/holds')
  assert.deepEqual(posts[0].body.seats, [1])
  assert.ok(!JSON.stringify(posts).includes('guest@example.com'))
  assert.equal(get('[role=timer]'), null)
  await review(2)
  get('#primary').click()
  await until(() => get('[role=timer]'))
  assert.equal(posts.length, 2)
  assert.deepEqual(posts[1].body.seats, [2])
  assert.equal(get('aside h2').textContent, 'Seats reserved')
})
