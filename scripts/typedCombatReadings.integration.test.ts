import { beforeAll, describe, expect, it } from 'vitest'
import type { CombatRule } from '../src/core/combatRules'
import { combatUnitsFor } from '../src/shared/combatUnits'
import { vsDetachmentRecord } from '../src/shared/detachmentRecords'
import { datasheetCombatant, rosterCombatant } from '../src/shared/rosterCombatRules'
import { vsOfferedPickOf } from '../src/shared/vsDataPicks'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { holdsSummaries } from './lib/vsSnapshotPicks'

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
