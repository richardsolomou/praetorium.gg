import { expect, it } from 'vitest'
import type { Command } from '../src/core/battle'
import { builtRoster } from '../src/core/battle.fixtures'
import { frozenCombatSchema } from '../src/core/commands'
import type { RosterPick } from '../src/core/roster'
import { preferenceBook } from '../src/server/combatPreferences.fixtures'
import { frozenCombatants } from '../src/shared/frozenCombat'
import { rosterCombatants } from '../src/shared/rosterCombatants'
import { type BackfillCacheRow, planBackfill } from './lib/combatFreezeBackfill'

// A squad led by a leader and a support character, fielded before battles froze what the simulator reads of them.
const picks: RosterPick[] = [{ entryId: 'squad' }, { entryId: 'leader', attachedTo: 0 }, { entryId: 'support', attachedTo: 0 }]
const book = preferenceBook(true)
const sources = { catalogueFor: () => book, rulesFor: () => null, unitsFor: () => null }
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

it('freezes the units an army still fields beside one today’s catalogue builds no unit for, which reads as none', () => {
  // A retired datasheet: the catalogue no longer defines it, so today's read has no unit for it either.
  const retired = [...picks, { entryId: 'retired' }]
  const [army] = planBackfill(rowsOf(retired), sources)
  expect(army?.outcome).toBe('freeze')
  const frozen = frozenCombatSchema.parse(JSON.parse(army!.body!))
  const live = rosterCombatants(book, null, {
    catalogueId: 'cat',
    detachmentIds: [],
    picks: retired,
    pickIndices: [0, 3],
    inactivePicks: [],
  })
  const names = (combatants: readonly ({ selected: { name: string } } | null | undefined)[] | null) =>
    combatants?.map((combatant) => combatant?.selected.name ?? null)
  expect(names(frozenCombatants(frozen, retired, [0, 3], []))).toEqual(names(live))
  expect(names(live)).toEqual(['Squad', null])
  // A server from before keeps only the table and units, so it reads the request from the catalogue, as before.
  expect(frozenCombatants({ table: frozen.table, units: frozen.units }, retired, [0, 3], [])).toBeNull()
})
