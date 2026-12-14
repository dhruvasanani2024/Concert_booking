import express from 'express'
import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'
import { SectionCheckout, inventoryCache } from './services/checkout.mjs'
import { validateHold } from './db/store.mjs'
import { mountAuth } from './services/auth.mjs'
import { startWorkers } from './services/workers.mjs'

export function app(store, { serveUI = false } = {}) {
  const api = express()
  const sections = Array.from({ length: 500 }, () => new SectionCheckout())
  const inventory = inventoryCache(store)
  api.disable('x-powered-by')
  if (serveUI) {
    const dist = fileURLToPath(new URL('../../frontend/dist/', import.meta.url))
    api.use(express.static(dist))
    api.get(
      ['/login', '/tickets', '/details', '/payment/:id', '/booking/:id'],
      (req, res) => res.sendFile('index.html', { root: dist }),
    )
  } else {
    api.get('/', (req, res) =>
      res.json({
        service: 'Afterglow booking API',
        frontend: 'http://127.0.0.1:5173',
      }),
    )
  }
  api.use(express.json({ limit: '4kb' }))
  api.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'no-store')
    next()
  })
  api.get('/api/seats', async (req, res) => {
    res.json(await inventory.read(Number(req.query.section ?? 1)))
  })
  mountAuth(api, store)
  api.get('/api/bookings', async (req, res) =>
    res.json(await store.history(req.owner)),
  )
  api.post('/api/holds', async (req, res) => {
    const key = req.get('Idempotency-Key')
    const selection = req.body ?? {}
    validateHold(key, selection)
    const { section } = selection
    const result = await sections[section - 1].reserve(
      store,
      req.owner,
      key,
      selection,
    )
    inventory.invalidate(section)
    res.json(result)
  })
  api.get('/api/bookings/:id', async (req, res) => {
    res.json(await store.booking(req.owner, req.params.id))
  })
  api.post('/api/bookings/:id/:action', async (req, res) => {
    const result = await store.booking(
      req.owner,
      req.params.id,
      req.params.action,
    )
    if (result.status === 'RELEASED')
      sections[result.section - 1].forget(result)
    inventory.invalidate(result.section)
    res.json(result)
  })
  api.use((req, res) => res.status(404).json({ error: 'Unknown route' }))
  api.use((err, req, res, next) => {
    if (!err.status) console.error(err.code || err.message)
    res.status(err.status || 500).json({
      conflicts: err.conflicts,
      error: err.type
        ? 'Invalid request body'
        : err.status
          ? err.message
          : 'Internal error',
    })
  })
  const stopWorkers = startWorkers(store)
  const server = createServer(api)
  server.on('close', () => {
    stopWorkers()
    store.close()
  })
  return server
}
