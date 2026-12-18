// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router'
import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { reduceBattle, type Command } from '../../../../core/battle'
import { ALICE, BOB, factionOnly, log, NAMES } from '../../../../core/battle.fixtures'
import { battleView } from '../../../../core/battleView'
import type { Deployment, TerrainLayout } from '../../../../contracts/terrain'
import { deploymentsQuery, gameReferencesQuery, terrainReferencesQuery } from '../../../queries'
import { battleMatchupIds } from '../battlefieldLayout'
import { Setup } from './Setup'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('posthog-js', () => ({ posthog: { capture: () => {}, captureException: () => {} } }))

const deployment = (id: string, name: string): Deployment => ({
  id,
  name,
  description: null,
  zones: [],
  attackerTerritory: null,
  objectives: [],
})
const before = deployment('crucible-before-the-revision', 'Crucible of Battle')
const after = deployment('crucible', 'Search and Destroy')
// A layout a revision moved from the deployment the battle chose it with to another.
const layout: TerrainLayout = {
  id: 'layout-1',
  name: 'Layout 1',
  description: null,
  matchupId: 'reconnaissance-vs-reconnaissance',
  variant: null,
  deploymentId: after.id,
  pieces: [],
  geometry: { board: { width: 44, height: 60 }, areas: [] },
}

// A practice duel whose two armies are a faction alone, so Battlefield and Defender are optional; everything else is set.
const commands: [string, Command][] = [
  [
    ALICE,
    {
      kind: 'configure-battle',
      limit: 2000,
      missionPackId: null,
      terrainLayoutId: null,
      twistId: null,
      teamBattle: false,
      playerCount: 2,
      clockLimitMinutes: null,
    },
  ],
  [ALICE, factionOnly('Death Guard')],
  [ALICE, { ...factionOnly('Orks'), playerId: BOB }],
  [ALICE, { kind: 'set-battlefield', patternId: before.id, terrainLayoutId: layout.id }],
  [ALICE, { kind: 'set-first-turn', firstPlayerId: ALICE }],
]
// Bob is the practice seat Alice plays, which the view reads from the names.
const names = NAMES.map((player) => ({ ...player, automated: player.id === BOB }))
const setupOf = (entries: [string, Command][]) =>
  battleView({ token: 'test' }, names, reduceBattle([ALICE, BOB], log(...entries), undefined, [BOB]), ALICE)

it('holds Start battle in a battle without lists on a layout a revision moved, until the table uses the updated layout', async () => {
  const sent: Command[] = []
  const send = vi.fn((command: Command) => void sent.push(command))
  const view = setupOf(commands)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  client.setQueryData(deploymentsQuery().queryKey, [before, after])
  client.setQueryData(terrainReferencesQuery(battleMatchupIds(view)).queryKey, { layouts: [layout], templates: [] })
  const dispositions = [{ id: 'reconnaissance', name: 'Reconnaissance', text: null }]
  client.setQueryData(gameReferencesQuery().queryKey, { dispositions, packs: [], secondaries: [], deployments: [] } as never)
  const mission = { id: 'mission', name: 'Mission', deploymentIds: [after.id] }
  let show: (shown: typeof view) => void = () => {}
  function Page() {
    const [shown, setShown] = useState(view)
    show = setShown
    return (
      <TooltipProvider>
        <Setup view={shown} mission={mission} missions={[]} send={send} attachRoster={async () => true} />
      </TooltipProvider>
    )
  }
  const router = createRouter({ routeTree: createRootRoute({ component: Page }), history: createMemoryHistory({ initialEntries: ['/'] }) })
  await router.load()
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const button = (name: string) => [...container.querySelectorAll('button')].find((candidate) => candidate.textContent?.trim() === name)
  const bar = () => container.querySelector('[data-setup-bar]')?.textContent ?? ''
  try {
    await act(async () =>
      root.render(
        <QueryClientProvider client={client}>
          <RouterProvider router={router} />
        </QueryClientProvider>,
      ),
    )
    expect(button('Start battle')?.disabled).toBe(true)
    expect(bar()).toContain('1 left')
    expect(bar()).toContain('Battlefield')
    expect(container.textContent).toContain('This layout changed since it was chosen and now deploys on Search and Destroy.')

    await act(async () => button('Use the updated layout')!.click())
    expect(sent).toEqual([{ kind: 'set-battlefield', patternId: after.id, terrainLayoutId: layout.id }])
    // What the button sent, folded into the battle as the service appends it.
    await act(async () => show(setupOf([...commands, [ALICE, sent[0]!]])))
    expect(bar()).toContain('Ready')
    expect(button('Start battle')?.disabled).toBe(false)
  } finally {
    await act(async () => root.unmount())
    client.clear()
    container.remove()
  }
})
