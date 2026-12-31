import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { distinctUnitLines, WeaponProfiles, WeaponSlotLabel } from './DatasheetProfiles'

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

it('keeps a line a modifier lands on another line’s figures as a row of its own, as a Tomb Blade’s with Shieldvanes', () => {
  const line = (id: string, save: { value: string; baseValue?: string; modifiers?: string[] }) => ({
    id,
    name: 'Tomb Blade',
    type: 'Unit',
    values: [
      { name: 'M', value: '12"' },
      { name: 'SV', ...save },
    ],
  })
  const lines = distinctUnitLines({
    profiles: [line('printed', { value: '3+' }), line('shielded', { value: '3+', baseValue: '4+', modifiers: ['Shieldvanes'] })],
  })
  expect(lines.map((profile) => profile.id)).toEqual(['printed', 'shielded'])
})

it('marks a figure only a customisation changes as customised, and one a bonus also changes as a bonus', () => {
  const weapons = [
    {
      id: 'bolter',
      name: 'Bolter',
      type: 'Ranged Weapons',
      values: [
        { name: 'A', value: '3', baseValue: '2', modifiers: ['Custom'] },
        { name: 'S', value: '6', baseValue: '4', modifiers: ['Custom', 'Relic'] },
      ],
    },
  ]
  const markup = renderToStaticMarkup(createElement(WeaponProfiles, { weapons, rules: [] }))
  const mark = (label: string) => markup.match(new RegExp(`<[^>]*aria-label="${label}"[^>]*>`))?.[0]

  expect(mark('A 3, modified from 2 by Custom')).toContain('text-custom')
  expect(mark('S 6, modified from 4 by Custom, Relic')).toContain('text-info')
  expect(mark('S 6, modified from 4 by Custom, Relic')).not.toContain('text-custom')
})

it('names both weapons of a card’s pair, one to shoot with and one to fight with, but not a weapon that is both', () => {
  const figures = (skill: string) => ['Range', 'A', skill, 'S', 'AP', 'D'].map((name) => ({ name, value: '1' }))
  const card = (ranged: string, melee: string) => {
    const weapons = [
      { id: 'ranged', name: ranged, type: 'Ranged Weapons', values: figures('BS') },
      { id: 'melee', name: melee, type: 'Melee Weapons', values: figures('WS') },
    ]
    const markup = renderToStaticMarkup(createElement(WeaponProfiles, { weapons, rules: [], inCard: true }))
    return [...markup.matchAll(/<h3[^>]*>(.*?)<\/h3>/g)].map((heading) => heading[1])
  }
  expect([card('Big Skorcha', 'Kustom Choppa'), card('Staff of light', 'Staff of light')]).toEqual([['Big Skorcha', 'Kustom Choppa'], []])
})
