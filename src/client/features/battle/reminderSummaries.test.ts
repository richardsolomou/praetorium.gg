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
