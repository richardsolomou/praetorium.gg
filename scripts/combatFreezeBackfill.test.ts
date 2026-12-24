import { expect, it } from 'vitest'
import type { Command } from '../src/core/battle'
import { builtRoster } from '../src/core/battle.fixtures'
import type { RosterPick } from '../src/core/roster'
import { preferenceBook } from '../src/server/combatPreferences.fixtures'
import { type BackfillCacheRow, planBackfill } from './lib/combatFreezeBackfill'

// A squad led by a leader and a support character, fielded before battles froze what the simulator reads of them.
const picks: RosterPick[] = [{ entryId: 'squad' }, { entryId: 'leader', attachedTo: 0 }, { entryId: 'support', attachedTo: 0 }]
const book = preferenceBook(true)
const sources = { battleArmies: null, catalogueFor: () => book, rulesFor: () => null, unitsFor: () => null }
const battleId = 'battle'

/** A battle whose army is fielded at seq 1 without a freeze, beside the freeze cache rows `freezes`. */
const rowsOf = (armyPicks: RosterPick[], freezes: BackfillCacheRow[] = []) => {
  const command = builtRoster('Army', ['Squad']) as Extract<Command, { kind: 'attach-roster' }>
  const built = {
    ...command.roster.built!,
    revision: 'an older revision',
    detachmentIds: [],
    picks: armyPicks,
    printedDefaults: true as const,
  }
  return { commands: [{ battleId, seq: 1, body: JSON.stringify({ ...command, roster: { ...command.roster, built } }) }], freezes }
}

it('freezes an army whose battle already holds 900,000 bytes of freezes, within the battle’s 1 MiB', () => {
  const earlier = { key: JSON.stringify([battleId, 0]), battleId, status: 'stored', bodyBytes: 900_000 }
  expect(planBackfill(rowsOf(picks, [earlier]), sources).map((army) => army.outcome)).toEqual(['freeze'])
})
