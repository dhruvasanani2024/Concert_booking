import { sectionInfo, totalFor } from '../../../shared/venue.mjs'
import pg from 'pg'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

import { requireThat, seatConflict } from '../errors.mjs'

export async function openStore(schema = 'concert_demo', ttl = 300000) {
  const url = new URL(process.env.DATABASE_URL)
  url.searchParams.set('sslmode', 'verify-full')
  const pool = new pg.Pool({
    connectionString: url.href,
    enableChannelBinding: true,
    connectionTimeoutMillis: 10000,
    statement_timeout: 15000,
  })
  pool.on('error', (error) => console.error('Idle PostgreSQL connection failed', error.code))
  requireThat(
    /^concert_(demo|test_[a-f0-9]+)$/.test(schema),
    500,
    'Invalid schema',
  )
  await pool.query(
    readFileSync(new URL('./schema.sql', import.meta.url), 'utf8').replaceAll(
      'concert_demo',
      schema,
    ),
  )
  const hash = (owner) => createHash('sha256').update(owner).digest('hex')
  const validSection = (n) => Number.isInteger(n) && n >= 1 && n <= 500

  async function call(fn, args) {
    const params = args.map((_, i) => '$' + (i + 1)).join(',')
    // Expected reservation conflicts leave the connection usable.
    const client = await pool.connect()
    let discard = false
    try {
      const {
        rows: [b],
      } = await client.query(
        `SELECT id,section,seats,total,status,receipt,expires_at,clock_timestamp() AS instant
         FROM ${schema}.${fn}(${params})`,
        args,
      )
      requireThat(b?.id, 404, 'Booking not found')
      const { expires_at, instant, ...result } = b
      if (b.status === 'HELD' && expires_at <= instant)
        result.status = 'EXPIRED'
      return { ...result, expiresAt: +expires_at, serverTime: +instant }
    } catch (error) {
      if (error.code === 'P4100') throw seatConflict(JSON.parse(error.detail))
      if (error.code === 'P0001') requireThat(false, 409, error.message)
      discard = !error.status
      throw error
    } finally {
      client.release(discard)
    }
  }
  return {
    async register(email, salt, digest) {
      const result = await pool.query(
        `INSERT INTO ${schema}.accounts (email,salt,digest) VALUES ($1,$2,$3) ON CONFLICT(email) DO NOTHING RETURNING id`,
        [email, salt, digest],
      )
      return result.rows[0]
    },
    async account(email) {
      const result = await pool.query(
        `SELECT id,salt,digest FROM ${schema}.accounts WHERE email=$1`,
        [email],
      )
      return result.rows[0]
    },
    async history(owner) {
      const result = await pool.query(
        `SELECT id,section,seats,total,receipt,
       CASE WHEN status='HELD' AND expires_at<=statement_timestamp() THEN 'EXPIRED' ELSE status END AS status
       FROM ${schema}.bookings
       WHERE owner_hash=$1 AND status IN ('SOLD','PAYMENT_PENDING','HELD','EXPIRED','DECLINED')
       ORDER BY expires_at DESC LIMIT 50`,
        [hash(owner)],
      )
      return result.rows
    },
    close: async () => {
      if (schema.startsWith('concert_test_'))
        await pool.query('DROP SCHEMA ' + schema + ' CASCADE')
      await pool.end()
    },
    settle: () =>
      pool.query(`UPDATE ${schema}.bookings
      SET status=payment_result, receipt=CASE WHEN payment_result='SOLD' THEN gen_random_uuid() END
      WHERE status='PAYMENT_PENDING' AND resolve_at <= statement_timestamp()
      RETURNING id, status`),
    sweep: () =>
      pool.query(`UPDATE ${schema}.bookings SET status='EXPIRED'
      WHERE status='HELD' AND expires_at<=statement_timestamp()`),
    async map(section) {
      requireThat(validSection(section), 400, 'Choose section 1-500')
      const { rows } = await pool.query(
        `SELECT seats,status FROM ${schema}.bookings
        WHERE section=$1 AND (status IN ('SOLD','PAYMENT_PENDING') OR (status='HELD' AND expires_at>statement_timestamp()))`,
        [section],
      )
      const states = Array(100).fill('AVAILABLE')
      for (const row of rows)
        for (const seat of row.seats) states[seat - 1] = row.status
      return { ...sectionInfo(section), states }
    },
    async hold(owner, key, { section, seats }) {
      validateHold(key, { section, seats })
      return call('reserve', [
        hash(owner),
        key,
        section,
        [...seats].sort((a, b) => a - b),
        totalFor(section, seats),
        ttl,
      ])
    },
    async booking(owner, id, action) {
      const target = { pay: 'SOLD', release: 'RELEASED', decline: 'DECLINED' }[
        action
      ]
      requireThat(!action || typeof target === 'string', 400, 'Invalid action')
      requireThat(
        /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id),
        400,
        'Invalid id',
      )
      return call('finish', [hash(owner), id, target])
    },
  }
}

export function validateHold(key, { section, seats }) {
  requireThat(
    typeof key === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(key),
    400,
    'Provide an Idempotency-Key',
  )
  requireThat(
    Number.isInteger(section) &&
      section >= 1 &&
      section <= 500 &&
      Array.isArray(seats) &&
      seats.length >= 1 &&
      seats.length <= 6 &&
      seats.every((n) => Number.isInteger(n) && n >= 1 && n <= 100) &&
      new Set(seats).size === seats.length,
    400,
    'Choose 1-6 distinct seats in one valid section',
  )
}
