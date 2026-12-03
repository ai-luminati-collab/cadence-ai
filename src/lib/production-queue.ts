export class ProductionQueue {
  private running = 0
  private pending: Array<() => void> = []
  private jobs = new Map<string, Promise<void>>()

  private limit: number

  constructor(limit = 3) { this.limit = limit }

  has(key: string) { return this.jobs.has(key) }

  add(key: string, run: () => Promise<void>) {
    const existing = this.jobs.get(key)
    if (existing) return existing
    const job = new Promise<void>((resolve, reject) => {
      this.pending.push(() => {
        this.running++
        Promise.resolve().then(run).then(resolve, reject).finally(() => {
          this.running--
          this.jobs.delete(key)
          this.drain()
        })
      })
    })
    this.jobs.set(key, job)
    this.drain()
    return job
  }

  private drain() {
    while (this.running < this.limit && this.pending.length) this.pending.shift()?.()
  }
}
