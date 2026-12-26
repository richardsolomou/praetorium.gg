import type { Worker } from 'node:worker_threads'

type Task<Job, Reply> = {
  job: Job
  resolve: (reply: Reply) => void
  reject: (error: unknown) => void
  stop: () => void
  timer: ReturnType<typeof setTimeout>
}
type Slot<Job, Reply> = { worker: Worker; task?: Task<Job, Reply>; stopping?: Promise<void> }

/** Workers that answer each job with one message; a job's `timeout` counts the time it waits for a worker. */
export class WorkerPool<Job, Reply> {
  private slots: Slot<Job, Reply>[] = []
  private queue: Task<Job, Reply>[] = []
  private closed = false

  constructor(
    private readonly createWorker: () => Worker,
    private readonly concurrency: number,
    private readonly maxPending: number,
    private readonly timeout: number,
  ) {}

  run(job: Job, signal?: AbortSignal): Promise<Reply> {
    if (this.closed) return Promise.reject(new Error('The calculation service is stopping.'))
    if (this.queue.length + this.slots.filter((slot) => slot.task).length >= this.maxPending)
      return Promise.reject(new Error('The calculation service is busy.'))
    return new Promise((resolve, reject) => {
      const cancel = (error: unknown) => {
        const slot = this.slots.find((candidate) => candidate.task === task)
        if (slot) void this.remove(slot)
        else this.queue = this.queue.filter((candidate) => candidate !== task)
        task.stop()
        reject(error)
        this.dispatch()
      }
      const abort = () => cancel(signal?.reason)
      const task: Task<Job, Reply> = {
        job,
        resolve,
        reject,
        stop: () => {
          clearTimeout(task.timer)
          signal?.removeEventListener('abort', abort)
        },
        timer: setTimeout(() => cancel(new Error('The calculation service took too long.')), this.timeout),
      }
      signal?.addEventListener('abort', abort, { once: true })
      this.queue.push(task)
      this.dispatch()
    })
  }

  private remove(slot: Slot<Job, Reply>) {
    if (slot.stopping) return slot.stopping
    slot.task = undefined
    slot.worker.removeAllListeners()
    slot.worker.on('error', () => {})
    slot.stopping = slot.worker.terminate().then(
      () => {
        this.slots = this.slots.filter((candidate) => candidate !== slot)
        this.dispatch()
      },
      (error: unknown) => {
        console.error({ event: 'combat_worker_termination_failed', error })
      },
    )
    return slot.stopping
  }

  private dispatch() {
    while (!this.closed && this.queue.length) {
      let slot = this.slots.find((candidate) => !candidate.task && !candidate.stopping)
      if (!slot && this.slots.length >= this.concurrency) return
      if (!slot) {
        try {
          slot = { worker: this.createWorker() }
          this.slots.push(slot)
          const created = slot
          created.worker.on('message', (reply: Reply) => {
            const task = created.task
            if (!task) return
            created.task = undefined
            task.stop()
            task.resolve(reply)
            created.worker.unref()
            this.dispatch()
          })
          const fail = () => {
            const task = created.task
            void this.remove(created)
            task?.stop()
            task?.reject(new Error('The calculation worker stopped.'))
            this.dispatch()
          }
          created.worker.on('error', fail)
          created.worker.on('exit', fail)
          created.worker.on('messageerror', fail)
        } catch (error) {
          const task = this.queue.shift()!
          task.stop()
          task.reject(error)
          continue
        }
      }
      const task = this.queue.shift()!
      slot.task = task
      slot.worker.ref()
      try {
        slot.worker.postMessage(task.job)
      } catch (error) {
        void this.remove(slot)
        task.stop()
        task.reject(error)
      }
    }
  }

  async close() {
    this.closed = true
    for (const task of [...this.queue, ...this.slots.flatMap((slot) => (slot.task ? [slot.task] : []))]) {
      task.stop()
      task.reject(new Error('The calculation service is stopping.'))
    }
    this.queue = []
    await Promise.all(this.slots.map((slot) => this.remove(slot)))
  }
}
