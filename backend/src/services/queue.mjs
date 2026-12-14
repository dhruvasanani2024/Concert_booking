import { requireThat } from '../errors.mjs'

// Map preserves insertion order. Each turn runs one transaction.
export class BookingQueue {
  jobs = new Map()
  enqueue(run) {
    requireThat(this.jobs.size < 1000, 503, 'Queue full. Retry shortly.')
    return new Promise((resolve, reject) => {
      this.jobs.set(Symbol(), { run, resolve, reject })
      if (!this.running) {
        this.running = true
        setImmediate(() => this.next())
      }
    })
  }

  async next() {
    const [key, job] = this.jobs.entries().next().value
    this.jobs.delete(key)
    try {
      job.resolve(await job.run())
    } catch (error) {
      job.reject(error)
    }
    if (this.jobs.size) setImmediate(() => this.next())
    else this.running = false
  }
}
