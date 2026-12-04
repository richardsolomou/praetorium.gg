// @vitest-environment happy-dom
import { act, type ComponentProps, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { ARMY_REFUSAL } from '../../../shared/vsDataLegality'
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

const pricedUnit = (key: number, entryId: string, name: string, attachment: { kind: string } | null) => ({
  key,
  entryId,
  name,
  group: 'character',
  points: 50,
  toggles: [],
  size: { models: 1 },
  wargear: [],
  attachment,
  enhancements: [],
  upgrades: [],
})

/** The roster's shelves as the builder draws them, holding `priced` units at `held` picks. */
async function shelves(
  priced: Units,
  held: { key: number; entryId: string; attachedTo?: number }[],
  given: typeof errors,
  layout = 'list',
) {
  const onSelect = vi.fn()
  const props = {
    cards: rosterCards(undefined, priced, held, given),
    arrangement: 'attached',
    layout,
    frozenEmbarks: null,
    picks: held,
    checks: [],
    units: priced,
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
  return { host, onSelect, unmount: () => act(async () => root.unmount()) }
}

it('gives a Leader still attached to an unavailable unit a list row of its own, selecting the Leader', async () => {
  const shown = [pricedUnit(1, 'leader', 'Leader', { kind: 'leader' })] as unknown as Units
  const { host, onSelect, unmount } = await shelves(
    shown,
    [
      { key: 0, entryId: 'retired' },
      { key: 1, entryId: 'leader', attachedTo: 0 },
    ],
    errors,
  )
  host.querySelector<HTMLButtonElement>('[data-roster-row="Leader"] > button')?.click()
  expect(onSelect).toHaveBeenCalledWith(1)
  await unmount()
})

it('says on its card that the army cannot take a unit the price refuses, and on no other', async () => {
  const shown = [pricedUnit(0, 'ally', 'Ally', null), pricedUnit(1, 'own', 'Own', null)] as unknown as Units
  const refusal = [{ entryId: 'ally', entryName: 'Ally', message: ARMY_REFUSAL }]
  const { host, unmount } = await shelves(
    shown,
    [
      { key: 0, entryId: 'ally' },
      { key: 1, entryId: 'own' },
    ],
    refusal,
    'cards',
  )
  expect([...host.querySelectorAll('[data-unit-status]')].map((status) => status.textContent)).toEqual([
    'Cannot be taken by this army. Choose another unit.',
  ])
  await unmount()
})

it('says beside its row of the list layout that the army cannot take a unit the price refuses, and beside no other', async () => {
  const shown = [pricedUnit(0, 'ally', 'Ally', null), pricedUnit(1, 'own', 'Own', null)] as unknown as Units
  const refusal = [{ entryId: 'ally', entryName: 'Ally', message: ARMY_REFUSAL }]
  const { host, unmount } = await shelves(
    shown,
    [
      { key: 0, entryId: 'ally' },
      { key: 1, entryId: 'own' },
    ],
    refusal,
  )
  expect(
    ['Ally', 'Own'].map((name) => host.querySelector(`[data-roster-row="${name}"]`)?.textContent?.includes('cannot be taken by this army')),
  ).toEqual([true, false])
  await unmount()
})
