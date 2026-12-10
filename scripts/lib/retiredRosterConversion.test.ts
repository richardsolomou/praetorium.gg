import { expect, it } from 'vitest'
import { loadoutPicks } from '../../src/core/rosterCopies'
import { withVsLoadout } from '../../src/core/savedPicks'
import { convertedLoadout, detachmentToRepick, lostEnhancementsOf } from './retiredRosterConversion'

type PricedUnit = Parameters<typeof lostEnhancementsOf>[1]
// Only what naming a lost Enhancement reads: the names the price gave it, and the unit's options by ID and name.
const unit = (enhancements: string[], options: { id: string; name: string }[]) =>
  ({ enhancements, choices: [{ key: 'enhancement', options }] }) as unknown as PricedUnit

it('stores no name for an Enhancement or Detachment the price could name only by its ID', () => {
  // A catalogue option with no name of its own is named by its ID, as a Detachment with none is.
  const before = unit(
    ['Auric Mantle', '8f2c-1d4e-77aa-0b13'],
    [
      { id: 'a1b2-c3d4-e5f6-0718', name: 'Auric Mantle' },
      { id: '8f2c-1d4e-77aa-0b13', name: '8f2c-1d4e-77aa-0b13' },
    ],
  )
  expect([
    lostEnhancementsOf(0, before, unit([], [])),
    detachmentToRepick('shield-host', '9e1f-2a3b-4c5d-6e7f', '9e1f-2a3b-4c5d-6e7f'),
    detachmentToRepick('shield-host', 'shield-host', 'shield-host'),
    detachmentToRepick('shield-host', '9e1f-2a3b-4c5d-6e7f', 'Shield Host'),
  ]).toEqual([
    [{ pick: 0, name: 'Auric Mantle' }, { pick: 0 }],
    { id: 'shield-host' },
    { id: 'shield-host' },
    { id: 'shield-host', name: 'Shield Host' },
  ])
})

// The conversion only moves where a loadout is stored: added to a list on the current rules, it gives what it gave before,
// its served translation and the version its wargear was chosen on included.
it('moves a retired loadout to the current book so that a list it is added to gets the same units', () => {
  const stored = {
    catalogueId: 'retired~book',
    pick: { entryId: 'squad', models: 5, choices: { weapon: 'plasma' }, nickname: 'Red' },
    joined: [{ entryId: 'leader', attachedTo: 0, vs: { models: { 'host.leader': 1 }, options: {} } }],
  }
  const served = { models: { 'host.squad': 5 }, options: { 'host.squad.gun': { 'host.squad.plasma': 1 } } }
  const translationOf = () => served
  const converted = convertedLoadout(stored, translationOf)
  expect(converted).toMatchObject({
    catalogueId: 'book',
    pick: { vs: served, rulesVersion: 'retired' },
    joined: [{ attachedTo: 0, rulesVersion: 'retired' }],
  })
  expect(loadoutPicks(converted, 'book')).toEqual(loadoutPicks(withVsLoadout(stored, 'retired', translationOf), 'book'))
})
