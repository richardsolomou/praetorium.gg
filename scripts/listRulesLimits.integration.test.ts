import { beforeAll, describe, expect, it } from 'vitest'
import type { FormatRuleId } from '../src/core/battleFormat'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { calculateRosterPrice } from '../src/shared/pricing'
import type { LoadedRules } from '../src/shared/rules'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { bookNamed, firstPick, holdsVsData, unitNamed } from './lib/vsSnapshotPicks'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

describe.skipIf(!holdsVsData(directory))('unit limits in a list playing without the list rules', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules | null

  beforeAll(() => {
    ;({ catalogue: loaded, rules } = sharedSnapshot(directory))
  })

  /** How many of `unit` a list already holding `held` may take, with the list rules on and off. */
  const limits = (faction: string, unit: string, held: string, limit = 2000) => {
    const catalogueId = bookNamed(loaded, faction)
    const list = { catalogueId, detachmentIds: [loaded.detachments.get(catalogueId)!.options[0]!.id] }
    const units = [firstPick(loaded, list, unitNamed(loaded, catalogueId, held))]
    const wanted = unitNamed(loaded, catalogueId, unit)
    const limitWith = (waivedRules: FormatRuleId[]) =>
      calculateRosterPrice(
        { ...list, disposition: null, limit, units, waivedRules, includeUnitLimits: true },
        loaded,
        rules,
      )!.unitLimits!.find((row) => row.id === wanted)!.limit
    return [limitWith([]), limitWith(['list-rules'])]
  }

  it('lifts a datasheet’s own copy limit', () => {
    expect(limits('Xenos - Orks', 'Ghazghkull Thraka', 'Ghazghkull Thraka')).toEqual([1, null])
  })

  it('lifts a limit the list’s other units have used up', () => {
    expect(limits("Xenos - T'au Empire", 'Ethereal', 'Commander Farsight')).toEqual([0, null])
  })

  it('keeps King of the Colosseum’s copy limit, which its own rule waives', () => {
    expect(limits('Xenos - Orks', 'Boyz', 'Boyz', 600)[1]).toBe(2)
  })
})
