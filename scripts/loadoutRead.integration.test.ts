import { expect, it } from 'vitest'
import { loadoutListRead } from '../src/core/loadoutRead'
import type { RosterPick } from '../src/core/roster'
import { pickerUnitsFor } from '../src/shared/pickerUnits'
import { rosterLoadoutDatasheets } from '../src/shared/rosterReads'
import { vsFirstPickOf } from '../src/shared/vsDataPicks'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { holdsVsData } from './lib/vsSnapshotPicks'

const source = process.env.CATALOGUE_DIR ?? 'catalogue-data'

// The builder keeps a unit's loadout while `loadoutListRead` stays the same, so a rule that starts reading more of the
// list has to be added there, or the builder goes on showing the loadout from before the change.
it.skipIf(!holdsVsData(source))(
  'gives a unit the same loadout beside any other unattached unit, in every faction and Detachment',
  { timeout: 120_000 },
  () => {
    const { catalogue, rules } = sharedSnapshot(source)
    const changed: string[] = []
    let compared = 0
    for (const { id: catalogueId } of catalogue.factions) {
      const detachments = (catalogue.detachments.get(catalogueId)?.options ?? []).map((detachment) => detachment.id)
      const offered = pickerUnitsFor(catalogue, rules, catalogueId, '').filter((unit) => !unit.listedAs)
      detachments.forEach((detachment, at) => {
        const detachmentIds = [detachment]
        const pick = (place: number): RosterPick | null => {
          const entryId = offered[place % offered.length]?.id
          const vs = entryId && vsFirstPickOf(catalogue, { catalogueId, detachmentIds }, entryId)
          return entryId && vs ? { entryId, vs } : null
        }
        const [unit, other, another] = [pick(at * 3), pick(at * 3 + 1), pick(at * 3 + 2)]
        if (!unit || !other || !another) return
        const read = (picks: RosterPick[]) =>
          rosterLoadoutDatasheets(
            catalogue,
            { catalogueId, entryId: unit.entryId, detachmentIds, picks, pickIndex: picks.indexOf(unit) },
            rules,
          )
        const [before, after] = [
          [unit, other],
          [another, unit],
        ]
        expect(loadoutListRead(after!, 1)).toEqual(loadoutListRead(before!, 0))
        compared += 1
        if (JSON.stringify(read(after!)) !== JSON.stringify(read(before!))) changed.push(`${unit.entryId} in ${detachment}`)
      })
    }
    expect(changed).toEqual([])
    expect(compared).toBeGreaterThan(100)
  },
)
