import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { JSDOM } from 'jsdom'
import { setTimeout as delay } from 'node:timers/promises'

test('reload restores server time, skipped ticks expire the hold and disable payment', async (t) => {
  const dom = new JSDOM(readFileSync('dist/index.html', 'utf8'), {
    url: 'http://localhost/',
    runScripts: 'outside-only',
    pretendToBeVisual: true,
  })
  const w = dom.window
  w.sessionStorage.token = 'test-session'
  t.after(() => w.close())
  let elapsed = 0
  w.performance.now = () => elapsed
  w.sessionStorage.booking = 'current'
  w.fetch = async (path) => ({
    ok: true,
    json: async () =>
      path.startsWith('/api/seats')
        ? { section: 1, price: 2500, states: Array(100).fill('AVAILABLE') }
        : {
            id: 'current',
            section: 1,
            seats: [3],
            total: 2500,
            status: elapsed >= 8000 ? 'EXPIRED' : 'HELD',
            expiresAt: 300000,
            serverTime: 292000 + elapsed,
          },
  })
  const entry = w.document
    .querySelector('script[type=module]')
    .getAttribute('src')
  w.eval(readFileSync('dist' + entry, 'utf8'))
  async function until(check) {
    for (let i = 0; i < 100; i++) {
      if (check()) return
      await delay(20)
    }
    assert.fail(
      'Unexpected checkout state: ' +
        w.document.querySelector('aside')?.textContent,
    )
  }
  const timer = () => w.document.querySelector('[role=timer]')?.textContent
  await until(() => timer() === '00:08')
  assert.equal(w.document.querySelector('#primary').disabled, false)
  elapsed = 9000
  w.document.dispatchEvent(new w.Event('visibilitychange'))
  await until(() => timer() === '00:00')
  assert.equal(w.document.querySelector('#primary').disabled, true)
  await until(
    () => w.document.querySelector('aside h2')?.textContent === 'Hold expired',
  )
  assert.equal(timer(), undefined)
})
