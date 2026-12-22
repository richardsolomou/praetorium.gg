import { describe, expect, it } from 'vitest'
import { carriedWargear, carrierModelProfiles } from './combatLoadout'

describe('combat weapon ownership', () => {
  const sheetProfile = (id: string, name: string, wounds: string) => ({
    id,
    name,
    values: [
      { name: 'T', value: '4' },
      { name: 'W', value: wounds },
    ],
  })
  it('finds a VS Data model on the one profile a datasheet prints for every model, though it is named otherwise', () => {
    const felarch = { name: 'Voidreaver Felarch', models: 1, weapons: [] }
    expect(carrierModelProfiles(felarch, [sheetProfile('voidreaver', 'Corsair Voidreaver', '1')])).toEqual([0])
  })
  it('finds no profile for a VS Data model named for none of several', () => {
    const felarch = { name: 'Voidreaver Felarch', models: 1, weapons: [] }
    expect(
      carrierModelProfiles(felarch, [sheetProfile('voidreaver', 'Corsair Voidreaver', '1'), sheetProfile('other', 'Other', '2')]),
    ).toEqual([])
  })
})

// A VS pick's weapon counts its line's copies, which a rule needing two of a piece on one model reads per model.
it('lists the VS Data wargear one model of each line holds, an ID for each copy', () => {
  const scalpel = 'drukhari.talos.macro-scalpel'
  const talos = (models: number, scalpels: number) => ({
    name: 'Talos',
    models,
    weapons: [{ name: 'Macro-scalpel', count: scalpels, wargear: [scalpel] }],
  })
  const unitWide = {
    name: 'Talos',
    models: 0,
    unitWide: true,
    weapons: [{ name: 'Chain-flails', count: 1, wargear: ['drukhari.talos.chain-flails'] }],
  }
  expect(carriedWargear([talos(2, 2), talos(2, 4), talos(1, 2), unitWide])).toEqual([
    [scalpel],
    [scalpel, scalpel],
    [scalpel, scalpel],
    ['drukhari.talos.chain-flails'],
  ])
})
