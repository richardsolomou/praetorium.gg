import { beforeAll, describe, expect, it } from 'vitest'
import { combatRuleChoices, combatRuleKey, combatRuleSelections } from '../src/core/combatRules'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { rosterCombatants } from '../src/shared/rosterCombatants'
import type { LoadedRules } from '../src/shared/rules'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { bookNamed, firstPick, holdsVsData, unitNamed } from './lib/vsSnapshotPicks'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

describe.skipIf(!holdsVsData(directory))('the Fire Overwatch Stratagem a unit is offered', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules | null

  beforeAll(() => {
    ;({ catalogue: loaded, rules } = sharedSnapshot(directory))
  })

  const overwatchOf = (book: string, name: string) => {
    const list = { catalogueId: bookNamed(loaded, book), detachmentIds: [] }
    const picks = [firstPick(loaded, list, unitNamed(loaded, list.catalogueId, name))]
    const combatant = rosterCombatants(loaded, rules, { ...list, picks, pickIndices: [0], inactivePicks: [] })[0]!
    return combatant.rules.find((rule) => rule.vsDataId === 'core.fire-overwatch')
  }
  const hitsOn = (book: string, name: string) => {
    const rule = overwatchOf(book, name)
    return rule && combatRuleChoices(rule).flatMap(({ effects }) => effects.map(({ options }) => options?.snapShooting))
  }

  it('hits on the rolls its abilities state, each condition a choice of its own', () => {
    expect(hitsOn('Xenos - Necrons', 'Immortals')).toEqual([6])
    expect(hitsOn('Xenos - Necrons', 'Hexmark Destroyer')).toEqual([2])
    expect(hitsOn('Xenos - Tyranids', 'Hive Guard')).toEqual([5, 4])
  })

  it('is not offered to a TITANIC unit or one without a ranged weapon', () => {
    expect(hitsOn('Xenos - Necrons', 'Monolith')).toBeUndefined()
    expect(hitsOn('Xenos - Tyranids', 'Genestealers')).toBeUndefined()
  })

  it('starts off', () => {
    const rule = overwatchOf('Xenos - Necrons', 'Immortals')!
    expect(combatRuleSelections([rule], {}).choices).toEqual({ [combatRuleKey(rule)]: 0 })
  })
})
