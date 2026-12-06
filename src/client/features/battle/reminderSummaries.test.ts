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

// A Detachment rule VS Data publishes is keyed by its VS Data id, by which its summary is found, whether or not its card prints it.
it('reads a Detachment rule’s alert keyed by its VS Data id by that id', () =>
  expect(
    reminderSummarySource({ key: 'detachment:shadow-legion/chaos-daemons.shadow-legion.disciples-of-belakor:army' }, built),
  ).toMatchObject({ catalogueId: 'orks', vsDataId: 'chaos-daemons.shadow-legion.disciples-of-belakor' }))
