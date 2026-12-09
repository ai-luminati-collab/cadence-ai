/**
 * Runs post production a few at a time. A job that is already waiting is not added twice; asking for it again
 * with `front` moves it to the head of the line, so the post the owner has open is made next.
 */
export class ProductionQueue {
  private running = 0
  private pending: Array<{ key: string; start: () => void }> = []
  private jobs = new Map<string, Promise<void>>()

  private limit: number

  constructor(limit = 3) { this.limit = limit }

  has(key: string) { return this.jobs.has(key) }

  /** True while the job is waiting for a free slot (not yet started). */
  isWaiting(key: string) { return this.pending.some(item => item.key === key) }

  add(key: string, run: () => Promise<void>, options: { front?: boolean } = {}) {
    const existing = this.jobs.get(key)
    if (existing) {
      if (options.front) {
        const index = this.pending.findIndex(item => item.key === key)
        if (index > 0) this.pending.unshift(...this.pending.splice(index, 1))
      }
      return existing
    }
    const job = new Promise<void>((resolve, reject) => {
      const start = () => {
        this.running++
        Promise.resolve().then(run).then(resolve, reject).finally(() => {
          this.running--
          this.jobs.delete(key)
          this.drain()
        })
      }
      if (options.front) this.pending.unshift({ key, start })
      else this.pending.push({ key, start })
    })
    this.jobs.set(key, job)
    this.drain()
    return job
  }

  private drain() {
    while (this.running < this.limit && this.pending.length) this.pending.shift()?.start()
  }
}
