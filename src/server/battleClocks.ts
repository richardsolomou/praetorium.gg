import { createHash } from 'node:crypto'
import type { LoggedCommand } from '../core/battle'
import { type ClockWalk, walkClock } from '../core/battleClock'
import { battleFoldArgs } from '../core/offlineBattle'

type Seats = Parameters<typeof battleFoldArgs>[0]
/** A walk with the digest of the entries it covers. */
type HeldWalk = { walk: ClockWalk; digest: string; bytes: number }

/** Near enough what one span or one closed phase takes in memory, and a walk's key and digest. */
const ITEM_BYTES = 150
const WALK_BYTES = 1_000

/**
 * The clock walks of the battles read last, so a read goes on from the last one instead of refolding the battle once per
 * undo. A held walk is used only while the log it covers is still, by content, the start of the log read now: a removed or
 * rewritten command, whichever server wrote it, makes a new walk, and an undo, a reopening or a correction is a new
 * entry the walk goes on over. Nothing is stored, so a restart begins with none.
 */
export class BattleClocks {
  /** Least recently used first. */
  private readonly held = new Map<string, HeldWalk>()
  private bytes = 0

  constructor(private readonly most = { walks: 1_000, bytes: 16_000_000 }) {}

  walk(battleId: string, players: Seats, log: readonly LoggedCommand[]): ClockWalk {
    const seats = battleFoldArgs(players, log)
    const [ids, , sides, automated] = seats
    const key = JSON.stringify([battleId, ids, sides, automated])
    const held = this.held.get(key)
    const hash = createHash('sha256')
    let from: ClockWalk | undefined
    for (const [index, entry] of log.entries()) {
      hash.update(JSON.stringify(entry)).update('\n')
      if (index + 1 === held?.walk.through && hash.copy().digest('base64') === held.digest) from = held.walk
    }
    const walk = walkClock([...seats], from)
    const bytes = WALK_BYTES + key.length + ITEM_BYTES * (walk.clock.spans.length + walk.advances.size)
    this.drop(key)
    this.held.set(key, { walk, digest: hash.digest('base64'), bytes })
    this.bytes += bytes
    while (this.held.size > this.most.walks || this.bytes > this.most.bytes) this.drop(this.held.keys().next().value!)
    return walk
  }

  private drop(key: string) {
    this.bytes -= this.held.get(key)?.bytes ?? 0
    this.held.delete(key)
  }
}
