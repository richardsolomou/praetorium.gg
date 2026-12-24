// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import type { ModelLine, UnitState } from '../../../core/battle'
import { Loadout } from '../rosters/builder/Loadout'
import type { LoadoutUnit } from '../rosters/builder/loadoutModel'
import { standingWargear } from './ArmyLoadout'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

/** The whole squad's datasheet: its sergeant's blade, the close combat weapon they all have, and the troopers' extra attacks. */
const SHEET = vi.hoisted(() => {
  const melee = (name: string, count: number, keywords = '-') => ({
    id: name,
    name,
    type: 'Melee Weapons',
    count,
    values: [{ name: 'Keywords', value: keywords }],
  })
  return {
    name: 'Squad',
    profiles: [melee('Close combat weapon', 10), melee('Power blade', 1), melee('Servo-arm', 9, 'Extra Attacks')],
    keywordRules: [],
    abilities: [],
  }
})
vi.mock('../../queries', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../queries')>()),
  loadoutDatasheetsQuery: () => ({ queryKey: ['loadout'], queryFn: async () => ({ selected: SHEET, available: SHEET }), enabled: true }),
  factionQuery: () => ({ queryKey: ['faction'], queryFn: async () => null }),
}))
vi.mock('../../components/UnitFromVsData', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../components/UnitFromVsData')>()),
  useVsDataUnit: () => null,
}))
vi.mock('../rosters/builder/BattleChoices', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../rosters/builder/BattleChoices')>()),
  useBattleChoices: () => ({
    sheet: (sheet: unknown) => sheet,
    keywordRules: (rules: unknown) => rules,
    choices: [],
    chosen: {},
    choose: () => undefined,
    locked: [],
    refused: {},
    unitPicks: {},
  }),
}))
vi.mock('../rosters/builder/BaseSizes', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../rosters/builder/BaseSizes')>()),
  usePickBases: () => undefined,
}))

const model = (name: string, count: number, ...fixed: string[]) => ({
  name,
  fixed: fixed.map((piece) => ({ name: piece })),
  members: [{ id: name, choiceKey: null, baseCount: count }],
  rows: [],
})
const squad = {
  entryId: 'squad',
  name: 'Squad',
  models: [model('Sergeant', 1, 'Close combat weapon', 'Power blade'), model('Trooper', 9, 'Close combat weapon', 'Servo-arm')],
  choices: [],
  size: { min: 10, max: 10, models: 10, resizable: false },
} as unknown as LoadoutUnit

/** What the datasheet says beside "Melee" for one half of the squad. */
async function meleeNote(half: Pick<UnitState, 'models' | 'modelLines' | 'wargear'>) {
  const unit = {
    ...half,
    splitFrom: { key: '0-squad' },
    lines: half.modelLines?.map((line) => ({ alive: line.models, damage: 0 })),
  } as UnitState
  const container = document.createElement('div')
  const root = createRoot(container)
  await act(async () => {
    root.render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <Loadout
          catalogueId="book"
          unit={squad}
          detachmentIds={[]}
          picks={[{ entryId: 'squad' }]}
          pickIndex={0}
          onChoose={() => undefined}
          onSpread={() => undefined}
          editable={false}
          embedded
          showOptions={false}
          standing={standingWargear(unit)}
        />
      </QueryClientProvider>,
    )
  })
  const text = await vi.waitFor(async () => {
    await act(async () => {})
    expect(container.textContent).toContain('Close combat weapon')
    return container.textContent
  })
  act(() => root.unmount())
  return text.includes('Choose one each')
}

it('asks a half to choose a melee weapon only where one of its own models has several', async () => {
  const line = (name: string, models: number, ...pieces: string[]): ModelLine => ({
    name,
    models,
    wargear: models ? pieces.map((piece) => ({ name: piece, count: models })) : [],
  })
  const half = (sergeants: number, troopers: number) => ({
    models: 5,
    // A battle names a line for what its models hold, never as the datasheet's cards name them.
    modelLines: [
      line('Power blade', sergeants, 'Close combat weapon', 'Power blade'),
      line('Servo-arm', troopers, 'Close combat weapon', 'Servo-arm'),
    ],
  })
  expect([await meleeNote(half(1, 4)), await meleeNote(half(0, 5))]).toEqual([true, false])
  // Where the list tells no models apart, either half may hold the sergeant.
  expect(await meleeNote({ models: 5, wargear: [{ name: 'Power blade', count: 1, either: true }] })).toBe(true)
})
