import { beforeAll, describe, expect, it } from 'vitest'
import { combatRuleChoices, combatRuleKey, combatRuleSelections } from '../src/core/combatRules'
import type { TextFacts } from '../src/core/textFacts'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { rosterCombatants } from '../src/shared/rosterCombatants'
import type { LoadedRules } from '../src/shared/rules'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { bookNamed, firstPick, holdsVsData, unitNamed } from './lib/vsSnapshotPicks'

const SENTINEL_PROTOCOLS = 'ability:space-marines.firestrike-servo-turrets.sentinel-protocols-once-per-phase-per-unit'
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

  it('is one choice for the whole attached unit, on the roll its leader gives it', () => {
    const catalogueId = bookNamed(loaded, 'Xenos - Aeldari')
    const detachmentIds = [loaded.detachments.get(catalogueId)!.options.find(({ name }) => name === 'Guardian Battlehost')!.id]
    const list = { catalogueId, detachmentIds }
    const leader = firstPick(loaded, list, unitNamed(loaded, catalogueId, 'Farseer'), {
      enhancement: 'aeldari.guardian-battlehost.protector-of-the-paths',
    })
    const picks = [firstPick(loaded, list, unitNamed(loaded, catalogueId, 'Guardian Defenders')), { ...leader, attachedTo: 0 }]
    const unit = rosterCombatants(loaded, rules, { ...list, picks, pickIndices: [0], inactivePicks: [] })[0]!
    const offered = [unit, ...unit.companions].map((member) => {
      const rule = member.rules.find(({ vsDataId }) => vsDataId === 'core.fire-overwatch')!
      return combatRuleChoices(rule).flatMap(({ effects }) => effects.map(({ options }) => options?.snapShooting))
    })
    expect(offered).toEqual([
      [5, 4],
      [5, 4],
    ])
  })

  it('names an ability whose better roll VS Data has not typed, until it has', () => {
    const catalogueId = bookNamed(loaded, 'Imperium - Adeptus Astartes - Raven Guard')
    const list = { catalogueId, detachmentIds: [] }
    const picks = [firstPick(loaded, list, unitNamed(loaded, catalogueId, 'Firestrike Servo-turrets'))]
    const labels = (facts: TextFacts) => {
      const vsRoster = loaded.vsRoster!
      const read = { ...loaded, vsRoster: { ...vsRoster, facts: { ...vsRoster.facts, [SENTINEL_PROTOCOLS]: facts } } }
      const unit = rosterCombatants(read, rules, { ...list, picks, pickIndices: [0], inactivePicks: [] })[0]!
      return combatRuleChoices(unit.rules.find(({ vsDataId }) => vsDataId === 'core.fire-overwatch')!).map(({ label }) => label)
    }
    expect(labels({})).toEqual([expect.stringMatching(/^Hits on 6s · Sentinel Protocols.* is not calculated$/)])
    expect(labels({ overwatchHits: [{ hitsOn: 4 }] })).toEqual(['Hits on 4+'])
  })

  it('starts off', () => {
    const rule = overwatchOf('Xenos - Necrons', 'Immortals')!
    expect(combatRuleSelections([rule], {}).choices).toEqual({ [combatRuleKey(rule)]: 0 })
  })
})
