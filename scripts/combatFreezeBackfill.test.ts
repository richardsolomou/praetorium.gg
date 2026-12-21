import { expect, it } from 'vitest'
import type { Command } from '../src/core/battle'
import { builtRoster } from '../src/core/battle.fixtures'
import { frozenCombatSchema } from '../src/core/commands'
import { historyList } from '../src/core/historyIds'
import type { RosterPick } from '../src/core/roster'
import { battleArmyKey } from '../src/core/savedPicks'
import { bookOf, onRoster, vsRecord as record } from '../src/server/catalogue.fixtures'
import { preferenceBook } from '../src/server/combatPreferences.fixtures'
import { armyReadDigest } from '../src/server/savedPicks'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { frozenCombatants } from '../src/shared/frozenCombat'
import { rosterCombatants } from '../src/shared/rosterCombatants'
import { vsRosterData } from '../src/shared/vsDataLegality'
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

it('freezes an army the battle translations cover as its battle serves it, its picks read as VS picks', () => {
  // A squad VS Data defines, so its VS pick reads as VS Data's unit where its catalogue pick reads the datasheet.
  const vsRoster = vsRosterData(
    {
      release: 'test',
      rulesVersion: { edition: '11th', update: 'test' },
      unavailable: [],
      points: [],
      definitions: {
        faction: { host: record('Host', {}) },
        unit: { 'host.squad': record('Squad', { faction: 'host', keywords: ['INFANTRY'], sizes: [5] }) },
        model: { 'host.squad.trooper': record('Trooper', { unit: 'host.squad', min: 5, max: 5, wargear: {} }) },
      },
    },
    { books: { cat: 'host' }, detachments: {}, units: { squad: 'host.squad' }, enhancements: {} },
    null,
    () => 'Squad',
  )
  const loaded = onRoster(
    bookOf({ selectionEntries: [{ id: 'squad', name: 'Squad', type: 'unit' }] }),
    vsRoster,
  ) as unknown as LoadedCatalogue
  const squad: RosterPick[] = [{ entryId: 'squad' }]
  const of = armyReadDigest(historyList({ catalogueId: 'cat', detachmentIds: [], picks: squad }))
  const battleArmies = { [battleArmyKey(battleId, 1)]: { of, picks: { 0: { models: { 'host.squad.trooper': 5 }, options: {} } } } }
  const [army] = planBackfill(rowsOf(squad), { battleArmies, catalogueFor: () => loaded, rulesFor: () => null, unitsFor: () => null })
  const catalogueRead = rosterCombatants(loaded, null, {
    catalogueId: 'cat',
    detachmentIds: [],
    picks: squad,
    pickIndices: [0],
    inactivePicks: [],
  })
  expect({
    outcome: army?.outcome,
    covered: army?.covered,
    frozen: frozenCombatants(frozenCombatSchema.parse(JSON.parse(army?.body ?? '{}')), squad, [0], [])?.map((unit) => unit?.vsOnly),
    catalogue: catalogueRead.map((unit) => unit?.vsOnly),
  }).toEqual({ outcome: 'freeze', covered: true, frozen: [true], catalogue: [false] })
})
