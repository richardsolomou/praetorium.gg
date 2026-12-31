// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router'
import { act, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import type { BattleView } from '../../../core/battleView'
import type { Side } from '../../sides'
import { ArmyChooser } from '../battle/setup/ArmiesStep'
import { RosterChooser as SealedEventRosterChooser } from '../sealedEvents/SealedEventRosterChooser'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const service = vi.hoisted(() => ({ rosters: async (): Promise<unknown[]> => [] }))
vi.mock('../../functions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../functions')>()),
  savedRosterSummaries: () => service.rosters(),
  rostersLentToMe: async () => [],
  factionIndex: async () => ({ revision: 'r', factions: [] }),
  favouriteFactions: async () => [],
}))
vi.mock('../../useHistoryDialog', () => ({ useHistoryDialog: () => ['me', () => {}, () => {}] }))

let close: (() => Promise<void>) | undefined
afterEach(() => close?.())

const battle = (
  <ArmyChooser
    view={{ settings: { limit: 2_000, teamBattle: false, sizeFromRosters: false }, refereeing: false } as unknown as BattleView}
    sides={[{ armies: [{ playerId: 'me', isViewer: true, playerName: 'Me', rosterId: null }] }] as unknown as Side[]}
    attachRoster={async () => true}
    onChangeSize={() => {}}
    pending={false}
    problem={null}
  />
)
const sealedEvent = (
  <SealedEventRosterChooser
    open
    pending={false}
    error={null}
    failedRosterId={null}
    requiredLimit={2_000}
    pointsBudget={null}
    seatPoints={null}
    shared={false}
    revealed={false}
    onClose={() => {}}
    onChoose={() => {}}
  />
)

async function open(chooser: ReactNode) {
  const router = createRouter({ routeTree: createRootRoute({ component: () => chooser }), history: createMemoryHistory() })
  await router.load()
  const root = createRoot(document.body.appendChild(document.createElement('div')))
  close = () => act(async () => root.unmount())
  await act(async () =>
    root.render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    ),
  )
}

it.each([
  ['a battle', battle, 'You do not have a saved roster yet.'],
  ['a sealed event', sealedEvent, 'No 2,000-point rosters to seal yet.'],
])(
  'choosing a roster for %s offers another try after a failed read, and says there are none only once read',
  async (_case, chooser, none) => {
    service.rosters = async () => Promise.reject(new TypeError('Failed to fetch'))
    await open(chooser)
    await vi.waitFor(() => act(async () => expect(document.body.textContent).toContain('Could not load rosters')))
    expect(document.body.textContent).not.toContain(none)

    service.rosters = async () => []
    const retry = [...document.querySelectorAll('button')].find((button) => button.textContent === 'Try again')!
    await act(async () => retry.click())
    await vi.waitFor(() => act(async () => expect(document.body.textContent).toContain(none)))
  },
)
