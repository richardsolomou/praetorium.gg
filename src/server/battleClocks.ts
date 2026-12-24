import { createHash } from 'node:crypto'
import type { BattleState, LoggedCommand } from '../core/battle'
import { type ClockWalk, walkBattle, walkClock } from '../core/battleClock'
import { RecentlyUsed } from '../core/collections'
import { battleFoldArgs } from '../core/offlineBattle'

type Seats = Parameters<typeof battleFoldArgs>[0]
/** A walk with the digest of the entries it covers. */
type HeldWalk = { walk: ClockWalk; digest: string }

/** A battle of over 600 commands holds about 20 KB, so these are some 10 MB of the longest ones. */
const WALKS = 500

/**
 * The clock walks of the battles read last, so a read goes on from the last one instead of refolding the battle once per
 * undo. A held walk is used only while the log it covers is still, by content, the start of the log read now: a removed or
 * rewritten command, whichever server wrote it, makes a new walk, and an undo, a reopening or a correction is a new
 * entry the walk goes on over. Nothing is stored, so a restart begins with none.
 */
export class BattleClocks {
  private readonly held: RecentlyUsed<string, HeldWalk>

  constructor(walks = WALKS) {
    this.held = new RecentlyUsed(walks)
  }

  walk(battleId: string, players: Seats, log: readonly LoggedCommand[]): ClockWalk {
    return this.heldOr(battleId, players, log, (from) => ({ walk: walkClock([...battleFoldArgs(players, log)], from) })).walk
  }

  /**
   * The walk with the battle the log folds to, both from one fold. `served` is the log as it is served (`servedBattleLog`),
   * which the battle is folded from. The digest covers the stored one: serving only gives a pick its `vs`, which no walk reads.
   */
  read(battleId: string, players: Seats, log: readonly LoggedCommand[], served = log): { walk: ClockWalk; state: BattleState } {
    return this.heldOr(battleId, players, log, (from) => walkBattle([...battleFoldArgs(players, served)], from))
  }

  private heldOr<T extends { walk: ClockWalk }>(
    battleId: string,
    players: Seats,
    log: readonly LoggedCommand[],
    walked: (from?: ClockWalk) => T,
  ): T {
    const [ids, , sides, automated] = battleFoldArgs(players, log)
    const key = JSON.stringify([battleId, ids, sides, automated])
    const held = this.held.get(key)
    const hash = createHash('sha256')
    let from: ClockWalk | undefined
    for (const [index, entry] of log.entries()) {
      hash.update(JSON.stringify(entry)).update('\n')
      if (index + 1 === held?.walk.through && hash.copy().digest('base64') === held.digest) from = held.walk
    }
    const read = walked(from)
    this.held.set(key, { walk: read.walk, digest: hash.digest('base64') })
    return read
  }
}
