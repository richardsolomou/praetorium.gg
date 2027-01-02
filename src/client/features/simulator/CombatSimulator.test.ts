// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, createElement, type ComponentProps, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { CombatMatchup } from './CombatMatchup'
import type { MatchupSettings, SimulatorState } from '../../../contracts/simulatorState'
import { CombatSimulatorMatchup } from './CombatSimulator'
import type { Combatant } from './useCombatant'

type Matchup = ComponentProps<typeof CombatMatchup>
const mocks = vi.hoisted(() => ({
  side: 0,
  combatants: [] as Combatant[],
  initial: vi.fn(),
  remember: vi.fn(),
  matchup: undefined as unknown as Matchup,
}))
vi.mock('./matchupHistory', () => ({ useRememberMatchup: () => mocks.remember }))
vi.mock('../onboarding/onboarding', async (original) => ({
  ...(await original<typeof import('../onboarding/onboarding')>()),
  advanceOnboarding: vi.fn(),
}))
// The page asks for its first side and then its second at every render.
vi.mock('./useCombatant', () => ({
  useCombatant: (_roster: unknown, initial: unknown) => {
    mocks.initial(initial)
    return mocks.combatants[mocks.side++ % 2]
  },
}))
// Only the matchup's props and the swap button are read here.
vi.mock('./CombatMatchup', () => ({
  CombatMatchup: (props: Matchup) => {
    mocks.matchup = props
    return props.attackerControl
  },
}))
vi.mock('./CombatantCard', () => ({ CombatantCard: ({ headingAction }: { headingAction?: ReactNode }) => headingAction }))

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
let root: Root
let container: HTMLElement
const client = new QueryClient()

function render(initial?: SimulatorState) {
  act(() => root.render(createElement(QueryClientProvider, { client }, createElement(CombatSimulatorMatchup, { initial }))))
  return mocks.matchup
}
function swap() {
  act(() => container.querySelector<HTMLButtonElement>('[aria-label="Swap attacker and defender"]')!.click())
  return mocks.matchup
}
const report = (matchup: Matchup, value: MatchupSettings) => act(() => matchup.onSettingsChange!(value))
const settings: MatchupSettings = {
  adjustments: { all: { hitModifier: 1 } },
  preferences: {},
  excluded: { ranged: [], melee: [] },
  allocation: [],
}

beforeEach(() => {
  mocks.side = 0
  mocks.initial.mockReset()
  mocks.remember.mockClear()
  mocks.combatants = ['first', 'second'].map(
    (identity) =>
      ({
        identity,
        ready: true,
        snapshot: {},
        weaponPreferences: { [identity]: identity },
        invalidatedPreferences: false,
        pick: { entryId: identity },
        pickIndex: 0,
        picks: { positioned: [{ entryId: identity }, { entryId: `${identity}-leader`, attachedTo: 0 }] },
        price: { isError: false, data: { units: [{ name: identity }, { name: `${identity} leader` }] } },
        sheets: { isError: false },
        unit: { name: identity },
        shared: { catalogueId: 'book', pick: { entryId: identity }, rules: {} },
        setWeaponPreferences: vi.fn(),
      }) as unknown as Combatant,
  )
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

it('does not remember a standalone setup whose selected unit is still loading', () => {
  mocks.combatants[0]!.ready = false
  render().onCompleted!()
  expect(mocks.remember).not.toHaveBeenCalled()
})

it('remembers a completed standalone pairing with its shareable choices', () => {
  render().onCompleted!()
  expect(mocks.remember).toHaveBeenCalledWith({
    shared: expect.any(String),
    attacker: 'first + first leader',
    defender: 'second + second leader',
  })
})

it('keeps each side’s weapon choices through swapping twice', () => {
  expect([render(), swap(), swap()].map(({ preferences }) => preferences)).toEqual([
    { first: 'first' },
    { second: 'second' },
    { first: 'first' },
  ])
})

it('ignores settings reported by a previously active side', () => {
  const first = render()
  report(swap(), settings)
  report(first, { ...settings, adjustments: {} })
  expect(mocks.matchup.settings?.().adjustments).toEqual(settings.adjustments)
})

it('does not write weapon choices again while reporting matchup settings', () => {
  report(render(), settings)
  expect(mocks.combatants[0]!.setWeaponPreferences).not.toHaveBeenCalled()
})

it('restores legacy version-one matchup preferences onto its attacking side', () => {
  const side = { catalogueId: 'book', pick: { entryId: 'unit' }, rules: {} }
  render({ v: 1, swapped: true, sides: [side, side], matchup: { ...settings, preferences: { mode: 'chosen' } } })
  expect(mocks.initial.mock.calls.slice(0, 2).map(([initial]) => initial?.preferences)).toEqual([undefined, { mode: 'chosen' }])
})

it.each<Record<string, string>>([{ mode: 'side' }, {}])(
  'keeps explicit shared-side choices %j ahead of legacy matchup preferences',
  (preferences) => {
    const side = { catalogueId: 'book', pick: { entryId: 'unit' }, rules: {}, preferences }
    render({ v: 1, swapped: false, sides: [side, null], matchup: { ...settings, preferences: { mode: 'legacy' } } })
    expect(mocks.initial.mock.calls[0]?.[0]?.preferences).toEqual(preferences)
  },
)

it('keeps callbacks assigned to their owning side when identical unit identities swap', () => {
  mocks.combatants.forEach((combatant) => {
    combatant.identity = 'cat:0:same-unit'
  })
  const first = render()
  report(swap(), settings)
  report(first, { ...settings, adjustments: {} })
  act(() => first.onPreferencesChange({ mode: 'old-side' }))
  expect({
    current: mocks.matchup.preferences,
    adjustments: mocks.matchup.settings?.().adjustments,
    firstWrites: (mocks.combatants[0]!.setWeaponPreferences as ReturnType<typeof vi.fn>).mock.calls,
    secondWrites: (mocks.combatants[1]!.setWeaponPreferences as ReturnType<typeof vi.fn>).mock.calls,
  }).toEqual({ current: { second: 'second' }, adjustments: settings.adjustments, firstWrites: [[{ mode: 'old-side' }]], secondWrites: [] })
})

it('keeps manual modifiers and the attacker’s excluded weapons, but no allocation, when only the target changes', () => {
  const excluded = { ranged: ['bolter'], melee: [] }
  report(render(), { ...settings, excluded, allocation: ['Sergeant'] })
  mocks.combatants[1]!.identity = 'third'
  expect(render().settings?.()).toMatchObject({ adjustments: settings.adjustments, excluded, allocation: [] })
})

it('starts a swapped matchup without the previous modifiers, and restores them when swapped back', () => {
  report(render(), settings)
  const swapped = swap()
  expect(swapped.settings?.().adjustments).toEqual({})
  report(swapped, { ...settings, adjustments: {} })
  expect(swap().settings?.().adjustments).toEqual(settings.adjustments)
})
