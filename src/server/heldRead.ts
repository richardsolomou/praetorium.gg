type Held<T> = { until: number; read: Promise<T>; settled: boolean; value?: T }

/**
 * One read shared by every reader for `holdMs` from when it started. A read in flight answers every reader who joins it,
 * however long it runs, so a slow read never starts a second; but nothing it found is handed to anyone after its
 * deadline: a read that settles late answers its readers with null, and the next reader reads afresh. A failed read is
 * dropped, and the next reader reads again.
 */
export class HeldRead<T> {
  private held: Held<T> | null = null

  constructor(
    private readonly holdMs: number,
    private readonly clock: () => number = Date.now,
  ) {}

  /**
   * The held read's value, or a new read's from `make` when none is held, the held one's deadline has passed, or `keep`
   * refuses its value; null when the read joined settles after its deadline.
   */
  async read(make: () => Promise<T>, keep: (value: T) => boolean = () => true): Promise<T | null> {
    const held = this.joinable(keep) ?? this.start(make)
    const value = await held.read
    return this.clock() < held.until ? value : null
  }

  private joinable(keep: (value: T) => boolean) {
    const held = this.held
    if (!held) return null
    if (!held.settled) return held
    return this.clock() < held.until && keep(held.value as T) ? held : null
  }

  private start(make: () => Promise<T>) {
    const read = make()
    const held: Held<T> = { until: this.clock() + this.holdMs, read, settled: false }
    this.held = held
    read.then(
      (value) => {
        held.settled = true
        held.value = value
      },
      () => {
        if (this.held === held) this.held = null
      },
    )
    return held
  }
}
