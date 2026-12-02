import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { WeaponProfiles, WeaponSlotLabel } from './DatasheetProfiles'

it('names a read weapon before the places it was taken for', () => {
  const weapons = [{ id: 'heavy-bolter', name: 'Heavy bolter', type: 'Ranged Weapons', count: 3, values: [] }]
  const markup = renderToStaticMarkup(
    createElement(
      WeaponSlotLabel.Provider,
      { value: (name: string) => (name === 'Heavy bolter' ? 'Hull weapon, Sponsons' : undefined) },
      createElement(WeaponProfiles, { weapons, rules: [] }),
    ),
  )

  expect(markup.replace(/<[^>]+>/g, '')).toContain('3× Heavy bolter · Hull weapon, Sponsons')
})

it('names a weapon of several profiles before its places', () => {
  const weapons = ['standard', 'supercharge'].map((mode) => ({
    id: mode,
    name: `➤ Plasma gun - ${mode}`,
    type: 'Ranged Weapons',
    values: [],
  }))
  const markup = renderToStaticMarkup(
    createElement(
      WeaponSlotLabel.Provider,
      { value: (name: string) => (name === 'Plasma gun' ? 'Special weapons' : undefined) },
      createElement(WeaponProfiles, { weapons, rules: [] }),
    ),
  )

  expect(markup.replace(/<[^>]+>/g, '')).toContain('Plasma gun · Special weapons')
})
