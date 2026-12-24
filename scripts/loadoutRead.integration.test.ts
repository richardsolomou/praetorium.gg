import { expect, it } from 'vitest'
import { loadoutListRead } from '../src/core/loadoutRead'
import type { RosterPick } from '../src/core/roster'
import { sameText } from '../src/core/text'
import { pickerUnitsFor } from '../src/shared/pickerUnits'
import { rosterLoadoutDatasheets } from '../src/shared/rosterReads'
import { vsFirstPickOf } from '../src/shared/vsDataPicks'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { holdsVsData } from './lib/vsSnapshotPicks'

const source = process.env.CATALOGUE_DIR ?? 'catalogue-data'

// The builder keeps a unit's loadout while `loadoutListRead` stays the same, so a rule that starts reading more of the
// list has to be added there, or the builder goes on showing the loadout from before the change.
it.skipIf(!holdsVsData(source))(
  'gives a unit, and any attached to it, the same loadout whatever changes elsewhere in the list, in every faction and Detachment',
  { timeout: 180_000 },
  () => {
    const { catalogue, rules } = sharedSnapshot(source)
    const changed: string[] = []
    const compared = { alone: 0, attached: 0 }
    for (const { id: catalogueId } of catalogue.factions) {
      const detachments = (catalogue.detachments.get(catalogueId)?.options ?? []).map((detachment) => detachment.id)
      const offered = pickerUnitsFor(catalogue, rules, catalogueId, '').filter((unit) => !unit.listedAs)
      // Each unit that joins another, with one its record names.
      const pairs = offered.flatMap((joiner) => {
        const host = offered.find((unit) => joiner.attachment?.targets.some((target) => sameText(target, unit.name)))
        return host ? [{ joiner: joiner.id, host: host.id }] : []
      })
      detachments.forEach((detachment, at) => {
        const detachmentIds = [detachment]
        const pick = (entryId: string | undefined): RosterPick | null => {
          const vs = entryId && vsFirstPickOf(catalogue, { catalogueId, detachmentIds }, entryId)
          return entryId && vs ? { entryId, vs } : null
        }
        const compare = (before: RosterPick[], after: RosterPick[], place: number, moved = place) => {
          const read = (picks: RosterPick[], pickIndex: number) =>
            JSON.stringify(
              rosterLoadoutDatasheets(
                catalogue,
                { catalogueId, entryId: picks[pickIndex]!.entryId, detachmentIds, picks, pickIndex },
                rules,
              ),
            )
          expect(loadoutListRead(after, moved)).toEqual(loadoutListRead(before, place))
          if (read(after, moved) !== read(before, place)) changed.push(`${before[place]!.entryId} in ${detachment}`)
        }
        const [unit, other, another] = [0, 1, 2].map((step) => pick(offered[(at * 3 + step) % offered.length]?.id))
        if (unit && other && another) {
          compare([unit, other], [another, unit], 0, 1)
          compared.alone += 1
        }
        const pair = pairs[at % pairs.length]
        const [host, joiner] = [pick(pair?.host), pick(pair?.joiner)]
        if (!host || !joiner || !other?.vs) return
        // The third unit holds the Warlord on both sides, and grows by a model of each kind.
        const [warlord] = Object.keys(other.vs.models)
        const larger = Object.fromEntries(Object.entries(other.vs.models).map(([model, count]) => [model, count + 1]))
        const listed = (models: Record<string, number>) => [
          host,
          { ...joiner, attachedTo: 0 },
          { ...other, vs: { ...other.vs!, models, warlord } },
        ]
        compare(listed(other.vs.models), listed(larger), 0)
        compare(listed(other.vs.models), listed(larger), 1)
        compared.attached += 1
      })
    }
    expect(changed).toEqual([])
    expect(compared.alone).toBeGreaterThan(100)
    expect(compared.attached).toBeGreaterThan(100)
  },
)
