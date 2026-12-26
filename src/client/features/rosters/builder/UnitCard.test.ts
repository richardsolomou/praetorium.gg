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

const RHINO = { passenger: 0, transport: 1, unit: 'Intercessor Squad', name: 'Rhino', load: '0/12 models', reason: null }
const FULL = { ...RHINO, load: '12/12 models', reason: 'this transport can carry at most 12 models' }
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

it('embarks in the one transport with room by its name, and otherwise opens the choice', () => {
  expect(card({ canBoard: [RHINO] })).toContain('Embark in Rhino')
  for (const canBoard of [[RHINO, { ...RHINO, transport: 2 }], [FULL]]) expect(card({ canBoard })).toContain('Embark in transport')
})

it('offers a transport more units only while one still fits', () => {
  expect(card({ canCarry: [RHINO, FULL] })).toContain('Embark unit')
  expect(card({ canCarry: [FULL] })).not.toContain('Embark unit')
})

it('draws every embark while an edit is priced, with none to press', () => {
  const ways = { start: { label: 'Embarked in', name: 'Rhino' }, onDisembark: () => undefined, canBoard: [RHINO], canCarry: [RHINO] }
  const disabled = (embarkBusy: boolean) => card({ ...ways, embarkBusy }).match(/<button[^>]* disabled=""/g)?.length ?? 0
  expect([disabled(true), disabled(false)]).toEqual([3, 0])
})

it('keeps every embark off a card that can’t be edited', () => {
  const embarks = { carries: ['Intercessor Squad'], canBoard: [RHINO], canCarry: [RHINO], onDisembark: () => undefined }
  expect(card({ ...embarks, editable: false })).toBe(card({ editable: false }))
})

it('keeps a joined unit’s row without its action when read only', () => {
  expect(card({ joined: [LEADING], editable: false })).not.toContain('Detach')
})
