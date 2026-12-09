import { describe, expect, it } from 'vitest'
import type { RuleSummary } from '../../../contracts/rules'
import { reminderRuleSummary, reminderSummarySource } from './reminderSummaries'

const built = { catalogueId: 'orks', picks: [{ entryId: 'warboss' }, { entryId: 'beastboss' }] }

it('reads an alert’s rule through the datasheet of the unit it alerts for, by the ability’s BSData id', () =>
  expect(reminderSummarySource({ key: 'datasheet:keep-huntin:1', unit: { index: 1, name: 'Beastboss' } }, built)).toEqual({
    owner: 'orks#beastboss',
    abilityId: 'keep-huntin',
  }))

it('reads an army rule’s alert through any unit of the army', () =>
  expect(reminderSummarySource({ key: 'faction:waaagh:army' }, built)).toEqual({ owner: 'orks#warboss' }))

it('reads a Detachment rule’s alert by its words where the unit it alerts through reaches no record', () =>
  expect(reminderSummarySource({ key: 'detachment:blood-legion/murdercall' }, built)).toMatchObject({ anyOwner: true }))

// The frozen BSData ids a battle keeps: Necrons, its Overlord and its Tomb Blades.
const necrons = { catalogueId: 'b654-a18a-ea1-3bf2', picks: [{ entryId: '4c4e-f077-670e-1de9' }, { entryId: '77cf-f4ac-7e36-6464' }] }

it.each([
  [
    'upgrade',
    'necrons.skyshroud-spearhead.recursive-reanimation-upgrade',
    { index: 1, name: 'Tomb Blades' },
    'b654-a18a-ea1-3bf2#77cf-f4ac-7e36-6464',
  ],
  [
    'enhancement',
    'necrons.awakened-dynasty.phasal-subjugator-aura',
    { index: 0, name: 'Overlord' },
    'b654-a18a-ea1-3bf2#4c4e-f077-670e-1de9',
  ],
])('reads an %s’s alert by its detachment’s VS Data record, which its unit reaches through no alias', (kind, id, unit, owner) =>
  expect(reminderSummarySource({ key: `${kind}:${id}:${unit.index}`, unit }, necrons)).toEqual({
    owner,
    abilityId: id,
    anyOwner: true,
  }),
)

it('reads a wargear ability’s alert by the VS Data id its key holds, through the unit it alerts for', () =>
  expect(
    reminderSummarySource({ key: 'wargear:vs:necrons.tomb-blades.shieldvanes:1', unit: { index: 1, name: 'Tomb Blades' } }, necrons),
  ).toEqual({ owner: 'b654-a18a-ea1-3bf2#77cf-f4ac-7e36-6464', abilityId: 'necrons.tomb-blades.shieldvanes' }))

it('reads a Detachment rule’s alert by the VS Data record it froze, in the list’s book', () =>
  expect(
    reminderSummarySource({ key: 'detachment:blood-legion/murdercall:army', vsDataId: 'chaos-daemons.blood-legion.murdercall' }, built),
  ).toMatchObject({ vsDataId: 'chaos-daemons.blood-legion.murdercall', catalogueId: 'orks' }))

it('reads a Detachment rule’s alert frozen before records by its words, as before', () =>
  expect(reminderSummarySource({ key: 'detachment:blood-legion/murdercall:army' }, built)).not.toHaveProperty('vsDataId'))

// The phone's dialog and the watch read an alert's summary here alike.
describe('an alert’s rule summary', () => {
  const summary = (text: string): RuleSummary => ({ blocks: [{ paragraph: [{ text }] }], questions: [] })
  const byRecord = summary('By record.')
  const sameRecord = summary('Same record.')
  const otherRecord = summary('Other record.')
  const byName = summary('By name.')
  const recorded = { vsDataId: 'host.guard.oath' }
  const read = (
    source: { vsDataId?: string },
    found: RuleSummary | null | undefined,
    printed: { id: string; summary: RuleSummary }[] | undefined = [],
  ) =>
    reminderRuleSummary(
      source,
      () => found,
      () => printed,
      () => byName,
    )

  it('reads a recorded alert by its record, its words blank or not', () => expect(read(recorded, byRecord)).toBe(byRecord))

  it('waits while its record is asked for', () => expect(read(recorded, undefined)).toBeUndefined())

  it('reads the same record its words name where the release has none by its id', () =>
    expect(
      read(recorded, null, [
        { id: 'ability:host.other', summary: otherRecord },
        { id: 'ability:host.guard.oath', summary: sameRecord },
      ]),
    ).toBe(sameRecord))

  it('shows a recorded alert by its name alone, never another rule of its name, where neither finds its record', () =>
    expect(read(recorded, null, [{ id: 'ability:host.other', summary: otherRecord }])).toBeNull())

  it('reads an alert without a record by its words, unit and name, as before', () => expect(read({}, byRecord)).toBe(byName))
})
