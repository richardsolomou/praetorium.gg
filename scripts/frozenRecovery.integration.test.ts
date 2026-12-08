import fs from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import { standingAttachments } from '../src/core/attachedUnits'
import { nameOf } from '../src/core/catalogue'
import type { RosterPick } from '../src/core/roster'
import { FIELDING_FREEZE, frozenCombatants, frozenCombatIn } from '../src/shared/frozenCombat'
import { rosterCombatants } from '../src/shared/rosterCombatants'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

// A battle's freeze reads what nearby units bring a unit's recovery as the live read does once some of them fall.
describe.skipIf(!fs.existsSync(directory))('recovery a battle froze', () => {
  let snapshot: ReturnType<typeof sharedSnapshot>
  let catalogueId: string

  beforeAll(() => {
    snapshot = sharedSnapshot(directory)
    catalogueId = snapshot.catalogue.factions.find((faction) => faction.name.endsWith('Necrons'))!.id
  }, 180_000)

  const entry = (name: string) =>
    [...snapshot.catalogue.index.datasheets.get(catalogueId)!].find(
      (id) => nameOf(snapshot.catalogue.index.definitions.get(id)!, snapshot.catalogue.index.definitions) === name,
    )!
  const recoveryOf = (combatant: { recovery: { rules: { name: string; scope: string; active: boolean }[] } } | null | undefined) =>
    combatant?.recovery.rules.map(({ name, scope, active }) => ({ name, scope, active }))

  it.each([{ inactivePicks: [] }, { inactivePicks: [1] }, { inactivePicks: [1, 2] }])(
    'keeps the aura two Reanimators bring while either stands, with $inactivePicks gone',
    ({ inactivePicks }: { inactivePicks: number[] }) => {
      const list = {
        catalogueId,
        detachmentIds: [],
        picks: [entry('Necron Warriors'), entry('Canoptek Reanimator'), entry('Canoptek Reanimator')].map((entryId): RosterPick => ({
          catalogueId,
          entryId,
        })),
      }
      // Without fielding's deadline, which a first read of the catalogue on a shared runner may pass.
      const frozen = frozenCombatIn(snapshot.catalogue, snapshot.rules, list, undefined, { ...FIELDING_FREEZE, ms: Infinity })
      const picks = standingAttachments(list.picks, (index) => !inactivePicks.includes(index))
      const live = rosterCombatants(snapshot.catalogue, snapshot.rules, { ...list, picks, pickIndices: [0], inactivePicks })
      const read = frozenCombatants(frozen, list.picks, [0], inactivePicks)
      const aura = recoveryOf(read?.[0])?.filter((rule) => rule.name === 'Nanoscarab Reanimation Beam (Aura)')
      // The second Reanimator's copy stands in for the first's once it falls, and none is left once both have.
      expect([recoveryOf(read?.[0]), aura?.length]).toEqual([recoveryOf(live[0]), inactivePicks.length === 2 ? 0 : 1])
    },
  )
})
