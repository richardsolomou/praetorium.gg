import { type ComponentProps, createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { UnitCard } from './UnitCard'

const card = (props: Partial<ComponentProps<typeof UnitCard>> = {}) =>
  renderToStaticMarkup(
    createElement(UnitCard, {
      unit: { entryId: 'rhino', name: 'Rhino', points: 75, wargear: [], attachment: null, enhancements: [], upgrades: [] },
      selected: false,
      ...props,
    }),
  )

const LEADING = { label: 'Leading', name: 'Intercessor Squad', action: 'Detach' }

it('shows a minor alert marker on a unit card', () => {
  expect(
    card({
      unit: { entryId: 'plasmancer', name: 'Plasmancer', points: 55, wargear: [], attachment: null, enhancements: [], upgrades: [] },
      editable: false,
      alertCount: 2,
    }),
  ).toContain('2 alerts set for Plasmancer')
})

it('asks its owner which model carries an item a translation placed', () => {
  expect(card({ check: 'Cannon went on a Trooper. Which model carries it?' })).toContain('Cannon went on a Trooper.')
})

it('says where a unit starts without a control on its card', () => {
  expect(card({ start: { label: 'Deep strike' } })).toContain('Deep strike')
  expect(card({ start: { label: 'Deep strike' } }).match(/<button/g)).toEqual(card().match(/<button/g))
})

it('keeps a joined unit’s row without its action when read only', () => {
  expect(card({ joined: [LEADING], editable: false })).not.toContain('Detach')
})
