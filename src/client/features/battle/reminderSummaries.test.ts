import { expect, it } from 'vitest'
import { reminderSummarySource } from './reminderSummaries'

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
