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

const necrons = { catalogueId: 'necrons', picks: [{ entryId: 'overlord' }, { entryId: 'tomb-blades' }] }

it.each([
  ['upgrade', 'necrons.skyshroud-spearhead.recursive-reanimation-upgrade', { index: 1, name: 'Tomb Blades' }, 'necrons#tomb-blades'],
  ['enhancement', 'necrons.awakened-dynasty.phasal-subjugator-aura', { index: 0, name: 'Overlord' }, 'necrons#overlord'],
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
  ).toEqual({ owner: 'necrons#tomb-blades', abilityId: 'necrons.tomb-blades.shieldvanes' }))
