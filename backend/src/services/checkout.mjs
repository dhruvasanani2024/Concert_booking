import { createHash } from 'node:crypto'
import { BookingQueue } from './queue.mjs'
import { requireThat, seatConflict } from '../errors.mjs'

// Every section has its own FIFO. Remember successful claims only for
// requests that were already waiting when the reservation was confirmed.
export class SectionCheckout {
  queue = new BookingQueue()
  claims = new Map()
  version = 0

  reserve(store, owner, key, selection) {
    const fingerprint = createHash('sha256').update(owner).digest('hex')
    const arrival = this.version
    return this.queue.enqueue(async () => {
      const conflicts = []
      for (const seat of selection.seats) {
        const claim = this.claims.get(seat)
        if (
          claim &&
          claim.version > arrival &&
          claim.until > performance.now() &&
          claim.fingerprint !== fingerprint
        ) {
          conflicts.push({ seat, status: 'HELD' })
        }
      }
      if (conflicts.length) throw seatConflict(conflicts)
      const started = performance.now()
      const booking = await store.hold(owner, key, selection)
      if (booking.status === 'HELD') {
        const claim = {
          id: booking.id,
          fingerprint,
          version: ++this.version,
          until: started + booking.expiresAt - booking.serverTime,
        }
        for (const seat of booking.seats) this.claims.set(seat, claim)
      }
      return booking
    })
  }

  forget(booking) {
    for (const seat of booking.seats) {
      if (this.claims.get(seat)?.id === booking.id) this.claims.delete(seat)
    }
  }
}

// Only public seat maps are shared. The database decides every new hold.
export function inventoryCache(store) {
  const entries = new Map()
  return {
    invalidate: (section) => entries.delete(section),
    read(section) {
      requireThat(
        Number.isInteger(section) && section >= 1 && section <= 500,
        400,
        'Invalid section',
      )
      const existing = entries.get(section)
      if (existing && existing.until > performance.now())
        return existing.promise
      const entry = { until: Infinity }
      entry.promise = store
        .map(section)
        .then((result) => {
          entry.until = performance.now() + 1000
          return result
        })
        .catch((error) => {
          if (entries.get(section) === entry) entries.delete(section)
          throw error
        })
      entries.set(section, entry)
      return entry.promise
    },
  }
}
