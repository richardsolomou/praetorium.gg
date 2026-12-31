// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { BattleView } from '../../../core/battleView'
import type { CombatRule, RecordedCombatPick } from '../../../core/combatRules'
import { BattleCombatDialog } from './BattleCombatDialog'
import type { SimulatorContext } from './simulatorSession'

const mocks = vi.hoisted(() => ({ army: vi.fn(), unit: vi.fn(), body: vi.fn() }))
vi.mock('../../functions', async (actual) => ({
  ...(await actual<typeof import('../../functions')>()),
  combatantDatasheetsRead: mocks.army,
  combatantDatasheetRead: mocks.unit,
}))
vi.mock('./RosterCombatDialog', () => ({ CombatDialog: ({ children }: { children: ReactNode }) => children }))
vi.mock('./CombatSimulator', () => ({
  SimulatorBody: ({ context }: { context: SimulatorContext }) => {
    mocks.body(context.rosters.map(({ roster }) => roster!.battle!.units.map(({ picks }) => picks)))
    return null
  },
}))
;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const DOCTRINES = 'Combat Doctrines'
const option = (label: string) => ({ label, option: label, armyWide: true as const, effects: [] })
const doctrines: CombatRule = {
  id: 'doctrines',
  name: DOCTRINES,
  source: 'Army',
  scope: 'unit',
  description: '',
  reading: {
    compiled: { choices: [option('Assault Doctrine'), option('Tactical Doctrine')], defaultChoice: 0 },
    legacy: [],
    legacyDefault: 0,
    roles: [],
  },
}
const adaptive = {
  rule: DOCTRINES,
  to: 'target',
  with: 'adds',
  source: 'Adaptive Strategy',
  stratagem: 'adaptive',
  stratagemLimit: 'phase',
}

let root: Root | undefined
beforeEach(() => {
  mocks.body.mockClear()
  mocks.unit.mockReset()
  mocks.army.mockResolvedValue({ answer: [{ rules: [doctrines], selected: { keywords: [] } }], fallback: false, pending: false })
})
afterEach(() => {
  act(() => root?.unmount())
  root = undefined
})

const use = (choice: string, unitKey?: string) => ({
  rule: DOCTRINES,
  option: choice,
  round: 1,
  phase: 'command',
  turn: 'alice',
  ...(unitKey ? { unitKey, source: 'Adaptive Strategy' } : {}),
})

/** Opens the simulator from Alice's battle with these uses recorded, and answers what its latest rosters start on. */
async function open(choiceUses: ReturnType<typeof use>[]) {
  const unit = {
    key: '0-squad',
    entryId: 'squad',
    name: 'Squad',
    models: 5,
    alive: 5,
    damage: 0,
    destroyed: false,
    formation: 'battlefield',
  }
  const view = {
    token: 'token',
    viewerId: 'alice',
    status: 'playing',
    round: 1,
    phase: 'command',
    activePlayerId: 'alice',
    firstPlayerId: 'alice',
    players: [
      {
        id: 'alice',
        side: 0,
        name: 'Alice',
        choiceUses,
        rosterSeq: 1,
        units: [unit],
        roster: { name: 'Army', built: { catalogueId: 'cat', limit: 2000, picks: [{ entryId: 'squad' }] } },
      },
    ],
  } as unknown as BattleView
  root = createRoot(document.createElement('div'))
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  await act(async () =>
    root!.render(
      <QueryClientProvider client={client}>
        <BattleCombatDialog view={view} selection={{ playerId: 'alice' }} onClose={() => {}} />
      </QueryClientProvider>,
    ),
  )
  const shown = () => (mocks.body.mock.lastCall![0] as RecordedCombatPick[][][])[0]![0]?.find(({ rule }) => rule === DOCTRINES)?.options
  /** Lets every answered read reach the screen, which React Query passes on a few turns of the event loop later. */
  const settle = () =>
    act(async () => {
      for (let turn = 0; turn < 5; turn++) await new Promise((resolve) => setTimeout(resolve))
    })
  return { shown, settle }
}

it('fields the army’s pick without asking for its Stratagems', async () => {
  const { shown, settle } = await open([use('Tactical Doctrine')])
  await settle()
  expect([shown(), mocks.unit.mock.calls.length]).toEqual([['Tactical Doctrine'], 0])
})

it('holds a unit’s picks until its army’s Stratagems are read, which say a pick adds to the army’s', async () => {
  let answer: (value: unknown) => void = () => {}
  mocks.unit.mockReturnValue(new Promise((resolve) => (answer = resolve)))
  const { shown, settle } = await open([use('Tactical Doctrine'), use('Assault Doctrine', '0-squad')])
  await settle()
  expect(shown()).toBeUndefined()
  answer({ answer: { stratagemChoicePicks: [adaptive] }, fallback: false, pending: false })
  await settle()
  expect(shown()).toEqual(['Tactical Doctrine', 'Assault Doctrine'])
})

it('still fields a unit’s pick when its army’s Stratagems can’t be read', async () => {
  mocks.unit.mockRejectedValue(new Error('Retired'))
  const { shown, settle } = await open([use('Tactical Doctrine'), use('Assault Doctrine', '0-squad')])
  await settle()
  expect(shown()).toEqual(['Assault Doctrine'])
})

it('opens without picks when the army can’t be read', async () => {
  mocks.army.mockRejectedValue(new Error('Offline'))
  const { shown, settle } = await open([use('Tactical Doctrine')])
  await settle()
  expect(shown()).toBeUndefined()
})
