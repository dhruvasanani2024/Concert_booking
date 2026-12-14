import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { JSDOM } from 'jsdom'
import { setTimeout as delay } from 'node:timers/promises'
import { randomUUID } from 'node:crypto'
import { app } from '../../backend/src/app.mjs'
import { openStore } from '../../backend/src/db/store.mjs'

test('stadium selection through sign up, timed hold, sale and ticket history', async (t) => {
  const store = await openStore(
    'concert_test_' + randomUUID().replaceAll('-', ''),
  )
  const server = app(store)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const url = 'http://127.0.0.1:' + server.address().port
  const dom = new JSDOM(readFileSync('dist/index.html', 'utf8'), {
    url,
    runScripts: 'outside-only',
    pretendToBeVisual: true,
  })
  const w = dom.window
  // Node fetch requires the signal constructor from its own runtime.
  w.AbortSignal = AbortSignal
  t.after(() => w.close())
  w.HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  let payments = 0
  let failNextRead = false
  w.fetch = async (path, opts) => {
    if (failNextRead && path.startsWith('/api/bookings/')) {
      failNextRead = false
      throw Error('offline during first status check')
    }
    const response = await fetch(url + path, opts)
    if (path.endsWith('/pay')) {
      payments++
      assert.equal(response.status,200)
      await response.text()
      failNextRead = true
      throw Error('response lost after server commit')
    }
    return response
  }
  const get = (selector) => w.document.querySelector(selector)
  function type(selector, value) {
    const input = get(selector)
    Object.getOwnPropertyDescriptor(
      w.HTMLInputElement.prototype,
      'value',
    ).set.call(input, value)
    input.dispatchEvent(new w.Event('input', { bubbles: true }))
  }
  async function until(fn) {
    for (let i = 0; i < 600; i++) {
      if (fn()) return
      await delay(50)
    }
    assert.fail(
      'Unexpected page: ' +
        get('aside')?.textContent +
        ' ' +
        get('dialog')?.textContent,
    )
  }
  w.eval(
    readFileSync(
      'dist' + get('script[type=module]').getAttribute('src'),
      'utf8',
    ),
  )
  await until(() => get('#grid button'))
  assert.equal(get('.blocks button:last-child').disabled, true)
  assert.equal(get('.bowl button'), null)
  get('.zone[aria-label="M1 Lower"]').dispatchEvent(new w.MouseEvent('click',{bubbles:true}))
  await until(() => get('.seatPanel h2').textContent.includes('M1-01'))
  get('.zone[aria-label="M2 Upper"]').dispatchEvent(new w.MouseEvent('click',{bubbles:true}))
  await until(
    () =>
      get('.seatPanel h2').textContent.includes('M2-01') && get('#grid button'),
  )
  get('#grid button').click()
  await until(() => !get('#primary').disabled)
  get('#grid button:nth-child(2)').click()
  await until(() => get('aside strong').textContent.includes('3,600'))
  get('#primary').click()
  await until(() => get('#details'))
  assert.equal(w.location.pathname, '/details')
  type('#details input[autocomplete=name]', 'Demo')
  type('#details input[type=email]', 'guest@example.com')
  await delay(50)
  get('#primary').click()
  await until(() => get('dialog form'))
  assert.equal(w.location.pathname, '/login')
  get('dialog form button[type=button]').click()
  await until(() => get('dialog input[autocomplete=new-password]'))
  type('dialog input[name=email]', 'guest@example.com')
  type('dialog input[name=password]', randomUUID())
  get('dialog .submit').click()
  await until(() => get('[role=timer]'))
  await until(() => w.location.pathname.startsWith('/payment/'))
  assert.ok(get('aside strong').textContent.includes('3,600'))
  assert.deepEqual(Array.from(w.document.querySelectorAll('aside button'), b => b.textContent), ['Pay now'])
  for (const action of ['release', 'decline']) {
    const response = await fetch(url+'/api/bookings/'+w.sessionStorage.booking+'/'+action, {
      method: 'POST', headers: {Authorization: 'Bearer '+w.sessionStorage.token}
    })
    assert.equal(response.status, 404)
  }
  get('#primary').click()
  await until(()=>get('#error')?.textContent.includes('Checking your booking'))
  assert.equal(get('#primary').disabled,true)
  await until(() => get('aside h2')?.textContent === 'Booking confirmed')
  assert.equal(payments,1)
  await until(() => w.location.pathname.startsWith('/booking/'))
  get('.account').click()
  await until(() => get('.bookingRow'))
  assert.equal(w.location.pathname, '/tickets')
  assert.match(get('.bookingRow').textContent, /M2-01/)
  assert.match(get('.bookingRow').textContent, /Confirmed/)
})
