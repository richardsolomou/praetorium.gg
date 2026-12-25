// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import type { UnitState } from '../../../core/battle'
import type { CombatPatrol } from '../../../core/combatPatrol'
import type { Datasheet } from '../../../contracts/catalogue'
import { ArmyRoster } from './ArmyRoster'

const state = vi.hoisted(() => ({ patrols: [] as unknown[] }))

vi.mock('../../queries', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../queries')>()),
  factionQuery: (catalogueId: string) => ({ queryKey: ['faction', catalogueId], queryFn: async () => ({ patrols: state.patrols }) }),
}))
vi.mock('./BattlePromptDialog', () => ({
  BattlePromptDialog: ({ open, children }: { open: boolean; children: ReactNode }) => (open ? <div>{children}</div> : null),
  BattleDialogContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}))
vi.mock('../../components/Dialog', async (importOriginal) => {
  const Plain = ({ children }: { children?: ReactNode }) => <div>{children}</div>
  return { ...(await importOriginal<object>()), DialogBody: Plain, DialogDescription: Plain, DialogHeader: Plain, DialogTitle: Plain }
})
vi.mock('./ArmyIdentity', () => ({ ArmyIdentity: () => null }))
vi.mock('../rosters/builder/DatasheetPanel', () => ({ DatasheetPanel: () => null }))
vi.mock('../../components/InvulnerableSaves', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  DatasheetSaves: () => null,
}))

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const weapon = (name: string) => ({ id: name, name, type: 'Ranged Weapons', count: 1, values: [{ name: 'A', value: '2' }] })
const sheet = {
  id: 'squad',
  name: 'Strike Squad',
  keywords: [],
  abilities: [],
  attachments: [],
  keywordRules: [],
  profiles: [{ id: 'line', name: 'Trooper', type: 'Unit', values: [{ name: 'M', value: '6"' }] }, weapon('Plasma gun'), weapon('Rifle')],
} as unknown as Datasheet
const patrol = (withSheet: boolean): CombatPatrol => ({
  id: 'combat-patrol:host.strike',
  name: 'Strike',
  enhancements: [],
  units: [{ id: 'squad', name: 'Strike Squad', models: [], ...(withSheet ? { sheet } : {}) }],
})
const line = (name: string) => ({ name, models: 1, wargear: [{ name, count: 1 }] })
/** The squad as a battle froze it, its plasma gunner fallen. */
const squad = {
  key: '0-patrol',
  name: 'Strike Squad',
  points: 0,
  models: 2,
  alive: 1,
  damage: 0,
  destroyed: false,
  deployed: true,
  formation: 'battlefield',
  group: 'other',
  wargear: [
    { name: 'Plasma gun', count: 1 },
    { name: 'Rifle', count: 1 },
  ],
  modelLines: [line('Plasma gun'), line('Rifle')],
  lines: [
    { alive: 0, damage: 0 },
    { alive: 1, damage: 0 },
  ],
} as unknown as UnitState

async function openUnits(withSheet: boolean) {
  state.patrols = [patrol(withSheet)]
  const army = {
    playerId: 'player',
    playerName: 'Player',
    unitCount: 1,
    units: [squad],
    roster: { name: 'Strike', text: '', built: { catalogueId: 'cat', detachmentIds: ['combat-patrol:host.strike'], limit: 0, units: [] } },
  }
  const container = document.createElement('div')
  const root = createRoot(container)
  await act(async () => {
    root.render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ArmyRoster
          army={army as never}
          side={{ index: 0, isViewer: true } as never}
          finished={false}
          actionable={false}
          pending={false}
          send={vi.fn()}
          onSimulate={vi.fn()}
          token=""
        />
      </QueryClientProvider>,
    )
  })
  const button = (label: string) => [...container.querySelectorAll('button')].find((each) => each.getAttribute('aria-label') === label)
  await act(async () => button('Units: Strike')!.click())
  return { container, button, unmount: () => act(() => root.unmount()) }
}

it('opens a Combat Patrol unit on its own stats, strikes out what nobody still carries, and never simulates it', async () => {
  const { container, button, unmount } = await openUnits(true)
  await vi.waitFor(() => expect(button('Strike Squad')).toBeDefined())
  await act(async () => button('Strike Squad')!.click())
  const detail = container.querySelector('[data-army-loadout]')
  expect(detail?.querySelector('[data-characteristic="M"]')?.textContent).toContain('6"')
  expect([...detail!.querySelectorAll('[data-fallen]')].map((row) => row.querySelector('h3')?.textContent)).toEqual(['Plasma gun'])
  expect([...container.querySelectorAll('button')].filter((each) => each.getAttribute('aria-label')?.startsWith('Simulate'))).toEqual([])
  await unmount()
})

it('opens no Combat Patrol unit while its release records no stats', async () => {
  const { container, button, unmount } = await openUnits(false)
  expect(container.textContent).toContain('Strike Squad')
  expect(button('Strike Squad')).toBeUndefined()
  await unmount()
})
