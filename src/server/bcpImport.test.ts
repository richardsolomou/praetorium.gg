import { expect, it } from 'vitest'
import type { LoadedCatalogue } from '../shared/catalogueIndex'
import { bcpArmyRoster } from './bcpImport'

const loaded = {
  factions: [
    { id: 'edition-11~sm', name: 'Imperium - Space Marines', references: [] },
    { id: 'sm', name: 'Imperium - Space Marines', references: [] },
    { id: 'csm', name: 'Chaos - Chaos Space Marines', references: [] },
  ],
  index: { revision: 'rev' } as LoadedCatalogue['index'],
}

it('fields a faction the catalogue holds as that army, on its base rules version, at the event’s size', () => {
  expect(bcpArmyRoster('Space Marines', 2000, loaded)).toEqual({
    name: 'Space Marines',
    text: 'Space Marines',
    built: { catalogueId: 'sm', revision: 'rev', limit: 2000, detachment: null, detachments: [], disposition: null, units: [] },
  })
  expect(bcpArmyRoster('Chaos Space Marines', 2000, loaded).built?.catalogueId).toBe('csm')
})

it('names an army without fielding it when the event’s size is not one this app plays', () => {
  expect(bcpArmyRoster('Space Marines', null, loaded)).toEqual({ name: 'Space Marines', text: 'Space Marines' })
})

it.each([
  ['a faction the catalogue does not hold', 'Mystery Legion', 'Mystery Legion'],
  ['no faction', null, 'Unknown army'],
  ['a blank faction', '  ', 'Unknown army'],
])('names %s as BCP gives it', (_case, faction, name) => {
  expect(bcpArmyRoster(faction, 2000, loaded)).toEqual({ name, text: name })
})
