import { beforeAll, describe, expect, it } from 'vitest'
import { combatRuleChoices, combatRuleNotCalculated, type CombatRule } from '../src/core/combatRules'
import { combatUnitsFor } from '../src/shared/combatUnits'
import { vsDetachmentRecord } from '../src/shared/detachmentRecords'
import { datasheetCombatant, rosterCombatant } from '../src/shared/rosterCombatRules'
import { vsOfferedPickOf } from '../src/shared/vsDataPicks'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { firstPick, holdsSummaries, unitNamed } from './lib/vsSnapshotPicks'

const source = process.env.CATALOGUE_DIR ?? 'catalogue-data'

describe.skipIf(!holdsSummaries(source))('recorded combat readings', () => {
  let snapshot: ReturnType<typeof sharedSnapshot>
  let books: ReturnType<typeof combatUnitsFor>

  beforeAll(() => {
    snapshot = sharedSnapshot(source)
    books = combatUnitsFor(snapshot.catalogue, snapshot.rules)
  })

  const readingsFor = (catalogueId: string, detachmentIds: string[], picks: Parameters<typeof rosterCombatant>[2]['picks']) => {
    const data = { catalogueId, detachmentIds, picks, pickIndex: 0 }
    const rulesOf = (unit: { rules: CombatRule[]; companions: { rules: CombatRule[] }[] } | null) =>
      unit ? [...unit.rules, ...unit.companions.flatMap((member) => member.rules)] : []
    return [
      ...rulesOf(rosterCombatant(snapshot.catalogue, snapshot.rules, data)),
      ...rulesOf(datasheetCombatant(snapshot.catalogue, snapshot.rules, data)),
    ]
  }

  const withoutReading = (rules: CombatRule[]) =>
    rules
      .filter(({ reading }) => !reading)
      .slice(0, 10)
      .map(({ id }) => id)

  it('records a reading for every offered default build', () => {
    const projected = books.flatMap((book) =>
      book.units.flatMap((unit) => readingsFor(book.catalogueId, [], [{ entryId: unit.id, vs: unit.vs }])),
    )
    expect(projected.length).toBeGreaterThanOrEqual(10_000)
    expect(withoutReading(projected)).toEqual([])
  }, 120_000)

  it('lists a conditional Feel No Pain only when its granting rule leaves part of it uncalculated', () => {
    const catalogue = snapshot.catalogue
    const vsRoster = catalogue.vsRoster!
    const catalogueId = Object.keys(vsRoster.books).find((book) => vsRoster.books[book] === 'adepta-sororitas')!
    const entryId = unitNamed(catalogue, catalogueId, 'Celestian Insidiants')
    const detachment = catalogue.detachments.get(catalogueId)!.options[0]!
    const list = { catalogueId, detachmentIds: [detachment.id] }
    const data = { ...list, pickIndex: 0, picks: [firstPick(catalogue, list, entryId)] }
    const record = 'ability:adepta-sororitas.celestian-insidiants.rituale-nullificatus'
    const facts = vsRoster.facts![record]!
    const projected = (reading: typeof facts) =>
      rosterCombatant({ ...catalogue, vsRoster: { ...vsRoster, facts: { ...vsRoster.facts, [record]: reading } } }, snapshot.rules, data)!
    const check = (defence: ReturnType<typeof projected>, unread: boolean) => {
      const chip = defence.selected.abilities.find(({ id }) => id === 'granted:vs:' + record.slice('ability:'.length))!
      const placeholder = defence.rules.find(({ id }) => id === 'unit:' + chip.id)
      expect(placeholder && combatRuleNotCalculated(placeholder, ['defender'])).toBe(unread || undefined)
      const grant = defence.rules.find(({ choiceRuleRecord }) => choiceRuleRecord === record)!
      const effects = combatRuleChoices(grant).flatMap((choice) => choice.effects)
      expect(effects).toContainEqual(expect.objectContaining({ role: 'defender', psychicFeelNoPain: 4 }))
    }

    check(projected(facts), false)
    const renamed = structuredClone(facts)
    for (const grant of renamed.abilityGrants!.grants) if ('written' in grant) grant.written = 'Renamed chip'
    check(projected(renamed), false)
    const partial = structuredClone(renamed)
    for (const leaf of partial.combat!.leaves)
      for (const choice of leaf.compiled?.choices ?? []) for (const effect of choice.effects) delete effect.mortalFeelNoPain
    check(projected(partial), true)
  })

  it('records a reading on projections with Detachment rules, Stratagems and Enhancements', () => {
    const projected: CombatRule[] = []
    for (const book of books) {
      for (const detachment of snapshot.catalogue.detachments.get(book.catalogueId)?.options ?? []) {
        const list = { catalogueId: book.catalogueId, detachmentIds: [detachment.id] }
        const fielded = book.units.slice(0, 2).flatMap((unit) => {
          const vs = vsOfferedPickOf(snapshot.catalogue, list, unit.id)
          return vs ? [{ entryId: unit.id, vs }] : []
        })
        for (const pick of fielded) projected.push(...readingsFor(book.catalogueId, list.detachmentIds, [pick]))
        const [bearer] = fielded
        if (!bearer) continue
        const enhancements = vsDetachmentRecord(snapshot.catalogue, snapshot.rules, detachment.id)?.enhancements ?? []
        for (const { id } of enhancements)
          projected.push(...readingsFor(book.catalogueId, list.detachmentIds, [{ ...bearer, vs: { ...bearer.vs, enhancement: id } }]))
      }
    }
    expect(projected.length).toBeGreaterThanOrEqual(10_000)
    expect(withoutReading(projected)).toEqual([])
  }, 120_000)

  it('records a reading for custom abilities, even when they only carry text', () => {
    const [book] = books
    const [unit] = book!.units
    const projected = readingsFor(
      book!.catalogueId,
      [],
      [
        {
          entryId: unit!.id,
          vs: unit!.vs,
          custom: {
            abilities: [
              { name: 'Aura', description: 'This drill improves accuracy.', grants: { lethal: true } },
              { name: 'Words', description: 'Each time a model in this unit makes an attack, add 1 to the Hit roll.' },
            ],
          },
        },
      ],
    )
    const custom = projected.filter(({ customAbility }) => customAbility)
    expect(custom).toHaveLength(4)
    expect(withoutReading(custom)).toEqual([])
  })
})
