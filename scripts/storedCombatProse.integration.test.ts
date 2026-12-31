import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  combatRuleAppliesTo,
  combatRuleChoices,
  combatRuleDefault,
  combatRuleNotCalculated,
  combatRuleOptionPicks,
  type CombatRule,
  shownRuleChoices,
} from '../src/core/combatRules'
import { storedProse } from '../src/core/storedCombatProse'
import { combatUnitsFor } from '../src/shared/combatUnits'
import { vsDetachmentRecord } from '../src/shared/detachmentRecords'
import { datasheetCombatant, rosterCombatant } from '../src/shared/rosterCombatRules'
import { vsOfferedPickOf } from '../src/shared/vsDataPicks'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'
import { holdsSummaries } from './lib/vsSnapshotPicks'

const source = process.env.CATALOGUE_DIR ?? 'catalogue-data'

// A rule's own words are read only for a battle's freeze from before every rule carried VS Data's reading (`storedCombatProse`).
// Spies on every reader, so current rules data reaching one fails here rather than ruling from words again.
describe.skipIf(!holdsSummaries(source))('current rules data and the stored rules-text readers', () => {
  let snapshot: ReturnType<typeof sharedSnapshot>
  let books: ReturnType<typeof combatUnitsFor>
  const readers = () =>
    (Object.keys(storedProse) as (keyof typeof storedProse)[]).map((name) => ({ name, spy: vi.spyOn(storedProse, name) }))
  const unread: string[] = []
  let asked = 0

  beforeAll(() => {
    snapshot = sharedSnapshot(source)
    books = combatUnitsFor(snapshot.catalogue, snapshot.rules)
  })
  afterEach(() => {
    vi.restoreAllMocks()
    unread.length = 0
    asked = 0
  })

  /** Every question the simulator asks of a rule, which the stored readers would answer for one without a reading. */
  const ask = (combatant: { rules: CombatRule[]; companions: { rules: CombatRule[] }[] } | null) => {
    for (const member of combatant ? [combatant, ...combatant.companions] : [])
      for (const rule of member.rules) {
        asked++
        if (!rule.reading && unread.length < 10) unread.push(rule.id)
        combatRuleChoices(rule)
        shownRuleChoices(rule)
        combatRuleDefault(rule)
        combatRuleNotCalculated(rule, ['attacker', 'defender'])
        combatRuleAppliesTo(rule, 'attacker')
        combatRuleAppliesTo(rule, 'defender')
        combatRuleOptionPicks(rule)
      }
  }
  const read = (catalogueId: string, detachmentIds: string[], picks: Parameters<typeof rosterCombatant>[2]['picks']) => {
    const data = { catalogueId, detachmentIds, picks, pickIndex: 0 }
    ask(rosterCombatant(snapshot.catalogue, snapshot.rules, data))
    ask(datasheetCombatant(snapshot.catalogue, snapshot.rules, data))
  }
  /** What fielding asked, and the rules it found without a reading and the stored readers it reached. */
  const wordsRead = (fielding: () => void) => {
    const spies = readers()
    fielding()
    return { asked, unread: [...unread], readers: spies.filter(({ spy }) => spy.mock.calls.length).map(({ name }) => name) }
  }

  it('never reads the words of any unit’s rules', () => {
    const found = wordsRead(() => {
      for (const book of books) for (const unit of book.units) read(book.catalogueId, [], [{ entryId: unit.id, vs: unit.vs }])
    })
    expect(found.asked).toBeGreaterThan(10_000)
    expect(found).toMatchObject({ unread: [], readers: [] })
  }, 120_000)

  it('never reads the words of a Detachment, its Stratagems or its Enhancements', () => {
    const found = wordsRead(() => {
      for (const book of books) {
        for (const detachment of snapshot.catalogue.detachments.get(book.catalogueId)?.options ?? []) {
          const list = { catalogueId: book.catalogueId, detachmentIds: [detachment.id] }
          const fielded = book.units.slice(0, 2).flatMap((unit) => {
            const vs = vsOfferedPickOf(snapshot.catalogue, list, unit.id)
            return vs ? [{ entryId: unit.id, vs }] : []
          })
          for (const pick of fielded) read(book.catalogueId, list.detachmentIds, [pick])
          const [bearer] = fielded
          const enhancements = bearer ? (vsDetachmentRecord(snapshot.catalogue, snapshot.rules, detachment.id)?.enhancements ?? []) : []
          for (const { id } of enhancements)
            read(book.catalogueId, list.detachmentIds, [{ ...bearer!, vs: { ...bearer!.vs, enhancement: id } }])
        }
      }
    })
    expect(found.asked).toBeGreaterThan(10_000)
    expect(found).toMatchObject({ unread: [], readers: [] })
  }, 120_000)

  it('never reads the words of a custom unit’s abilities', () => {
    const [book] = books
    const [unit] = book!.units
    const found = wordsRead(() =>
      read(
        book!.catalogueId,
        [],
        [
          {
            entryId: unit!.id,
            vs: unit!.vs,
            custom: {
              abilities: [
                {
                  name: 'Aura',
                  description: 'While a friendly unit is within 6" of this model, add 1 to the Hit roll.',
                  grants: { lethal: true },
                },
                { name: 'Words', description: 'Each time a model in this unit makes an attack, re-roll a Hit roll of 1.' },
              ],
            },
          },
        ],
      ),
    )
    expect(found.asked).toBeGreaterThanOrEqual(4)
    expect(found).toMatchObject({ unread: [], readers: [] })
  })
})
