/**
 * Runs post production a few at a time. A job that is already waiting is not added twice; asking for it again
 * with `front` moves it to the head of the line, so the post the owner has open is made next.
 * Every job is bounded by a time limit so a hung promise can never wedge queue capacity.
 */
export class ProductionQueue {
  private running = 0
  private pending: Array<{ key: string; start: () => void }> = []
  private jobs = new Map<string, Promise<void>>()

  private limit: number
  private defaultTimeoutMs: number

  constructor(limit = 3, defaultTimeoutMs = 720_000) {
    this.limit = limit
    this.defaultTimeoutMs = defaultTimeoutMs
  }

  has(key: string) { return this.jobs.has(key) }

  /** True while the job is waiting for a free slot (not yet started). */
  isWaiting(key: string) { return this.pending.some(item => item.key === key) }

  add(key: string, run: () => Promise<void>, options: { front?: boolean; timeoutMs?: number } = {}) {
    const existing = this.jobs.get(key)
    if (existing) {
      if (options.front) {
        const index = this.pending.findIndex(item => item.key === key)
        if (index > 0) this.pending.unshift(...this.pending.splice(index, 1))
      }
      return existing
    }
    const timeoutMs = options.timeoutMs ?? this.defaultTimeoutMs
    const job = new Promise<void>((resolve, reject) => {
      const start = () => {
        this.running++
        let settled = false
        let timer: ReturnType<typeof setTimeout> | null = null
        const finish = (cb: () => void) => {
          if (settled) return
          settled = true
          if (timer) {
            clearTimeout(timer)
            timer = null
          }
          this.running--
          this.jobs.delete(key)
          this.drain()
          cb()
        }
        if (timeoutMs > 0 && Number.isFinite(timeoutMs)) {
          timer = setTimeout(() => {
            finish(() => reject(new Error('Could not finish. Try again')))
          }, timeoutMs)
        }
        Promise.resolve()
          .then(run)
          .then(
            () => finish(resolve),
            (err) => finish(() => reject(err)),
          )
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
