type Held<T> = { until: number; read: Promise<T>; settled: boolean }

/**
 * One read shared by every reader for `holdMs` from when it started, however long it runs; a read that settles after
 * its deadline answers null, and a failed one is dropped.
 */
export class HeldRead<T> {
  private held: Held<T> | null = null

  constructor(
    private readonly holdMs: number,
    private readonly clock: () => number = Date.now,
  ) {}

  /** `until` is the deadline a caller that answers later checks again; null when the read joined settles after it. */
  async read(make: () => Promise<T>): Promise<{ value: T; until: number } | null> {
    const held = this.joinable() ?? this.start(make)
    const value = await held.read
    return this.clock() < held.until ? { value, until: held.until } : null
  }

  private joinable() {
    const held = this.held
    if (!held) return null
    return !held.settled || this.clock() < held.until ? held : null
  }

  private start(make: () => Promise<T>) {
    // Taken before `make` runs, so its own synchronous work never stretches the hold.
    const until = this.clock() + this.holdMs
    const read = make()
    const held: Held<T> = { until, read, settled: false }
    this.held = held
    read.then(
      () => {
        held.settled = true
      },
      () => {
        if (this.held === held) this.held = null
      },
    )
    return held
  }
}
