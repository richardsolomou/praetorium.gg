// @vitest-environment happy-dom
import { act, type ComponentProps, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { RosterUnitShelves, rosterCards } from './RosterUnitShelves'

type Units = Parameters<typeof rosterCards>[1]
const squad = { key: 1, entryId: 'squad', name: 'Squad', group: 'infantry', toggles: [], size: { models: 5 }, attachment: null }
const units = [squad] as unknown as Units
const picks = [
  { key: 10, entryId: 'retired' },
  { key: 11, entryId: 'squad' },
]
const errors = [{ entryId: 'retired', entryName: 'Retired Squad' }]

it('draws a saved unit the price could not build, named as the price names it', () => {
  expect(rosterCards(undefined, units, picks, errors).map((card) => card.name)).toContain('Retired Squad')
})

it('gives a priced unit after it the card of its own pick', () => {
  expect(rosterCards(undefined, units, picks, errors).find((card) => card.name === 'Squad')?.key).toBe(11)
})

it('names each unbuilt copy of a datasheet from its own pick', () => {
  const copies = [
    { key: 20, entryId: 'sicaran' },
    { key: 21, entryId: 'sicaran' },
  ]
  const named = [
    { entryId: 'sicaran', entryName: 'Sicaran Punisher', picks: [0] },
    { entryId: 'sicaran', entryName: 'Sicaran Venator', picks: [1] },
  ]
  expect(rosterCards(undefined, [], copies, named).map((card) => card.name)).toEqual(['Sicaran Punisher', 'Sicaran Venator'])
})

it('draws no card for a pick the price has not answered yet', () => {
  expect(rosterCards(undefined, units, picks, null)).toHaveLength(1)
})

it('marks the card of a saved unit the price could not build as unavailable', () => {
  expect(rosterCards(undefined, units, picks, errors)[0]?.unavailable).toBe(true)
})

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

it('gives a Leader still attached to an unavailable unit a list row of its own, selecting the Leader', async () => {
  const leader = {
    key: 1,
    entryId: 'leader',
    name: 'Leader',
    group: 'character',
    points: 50,
    toggles: [],
    size: { models: 1 },
    wargear: [],
    attachment: { kind: 'leader' },
    enhancements: [],
    upgrades: [],
  }
  const shown = [leader] as unknown as Units
  const attached = [
    { key: 0, entryId: 'retired' },
    { key: 1, entryId: 'leader', attachedTo: 0 },
  ]
  const onSelect = vi.fn()
  const props = {
    cards: rosterCards(undefined, shown, attached, errors),
    arrangement: 'attached',
    layout: 'list',
    frozenEmbarks: null,
    picks: attached,
    checks: [],
    units: shown,
    catalogueId: 'cat',
    relationships: new Map(),
    selected: null,
    loadoutAvailable: true,
    editable: true,
    building: true,
    loading: false,
    showReadiness: false,
    reminderCounts: new Map(),
    pricePending: false,
    held: {},
    unitLimits: new Map(),
    limitUnlocks: new Map(),
    onSelect,
  } as unknown as ComponentProps<typeof RosterUnitShelves>
  const host = document.createElement('div')
  const root = createRoot(host)
  await act(async () => root.render(createElement(RosterUnitShelves, props)))
  host.querySelector<HTMLButtonElement>('[data-roster-row="Leader"] > button')?.click()
  expect(onSelect).toHaveBeenCalledWith(1)
  await act(async () => root.unmount())
})
