/**
 * One read shared by every reader for `holdMs`. A read in flight answers every reader until it settles, however long it
 * takes, so a slow read never starts a second; a settled one answers until its hold is over, and never after, so nothing
 * a read found outlives the hold; a failed one is dropped, and the next reader reads again.
 */
export class HeldRead<T> {
  private held: { until: number; read: Promise<T>; settled: false } | { until: number; read: Promise<T>; settled: true; value: T } | null =
    null

  constructor(
    private readonly holdMs: number,
    private readonly clock: () => number = Date.now,
  ) {}

  /** The held read, or a new one from `make`: none is held, the held one's hold is over, or `keep` refuses its value. */
  read(make: () => Promise<T>, keep: (value: T) => boolean = () => true): Promise<T> {
    const held = this.held
    if (held && !held.settled) return held.read
    const now = this.clock()
    if (held?.settled && held.until > now && keep(held.value)) return held.read
    const read = make()
    this.held = { until: now + this.holdMs, read, settled: false }
    read.then(
      (value) => {
        if (this.held?.read === read) this.held = { until: this.held.until, read, settled: true, value }
      },
      () => {
        if (this.held?.read === read) this.held = null
      },
    )
    return read
  }
}
