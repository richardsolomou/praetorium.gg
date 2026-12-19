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

type SetupMissions = Parameters<typeof Setup>[0]['missions']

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

/**
 * Renders Setup for `start` as Alice, with the references the page reads already loaded. `show` swaps in the battle
 * as the service would send it back once a command is appended.
 */
async function renderSetup(
  start: [string, Command][],
  packs: unknown[] = [],
  { missions = [], references = {} }: { missions?: SetupMissions; references?: object } = {},
) {
  const sent: Command[] = []
  const send = vi.fn((command: Command) => void sent.push(command))
  const view = setupOf(start)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  client.setQueryData(deploymentsQuery().queryKey, [before, after])
  client.setQueryData(terrainReferencesQuery(battleMatchupIds(view)).queryKey, { layouts: [layout], templates: [] })
  const dispositions = [
    { id: 'reconnaissance', name: 'Reconnaissance', text: null },
    { id: 'purge', name: 'Purge', text: null },
  ]
  client.setQueryData(gameReferencesQuery().queryKey, { dispositions, packs, secondaries: [], deployments: [], ...references } as never)
  const mission = { id: 'mission', name: 'Mission', deploymentIds: [after.id] }
  let setShown: (shown: typeof view) => void = () => {}
  function Page() {
    const [shown, set] = useState(view)
    setShown = set
    return (
      <TooltipProvider>
        <Setup view={shown} mission={mission} missions={missions} send={send} attachRoster={async () => true} />
      </TooltipProvider>
    )
  }
  const router = createRouter({ routeTree: createRootRoute({ component: Page }), history: createMemoryHistory({ initialEntries: ['/'] }) })
  await router.load()
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    ),
  )
  return {
    container,
    sent,
    show: (entries: [string, Command][]) => act(async () => setShown(setupOf(entries))),
    button: (name: string) => [...container.querySelectorAll('button')].find((candidate) => candidate.textContent?.trim() === name),
    bar: () => container.querySelector('[data-setup-bar]')?.textContent ?? '',
    unmount: async () => {
      await act(async () => root.unmount())
      client.clear()
      container.remove()
    },
  }
}

it('holds Start battle in a battle without lists on a layout a revision moved, until the table uses the updated layout', async () => {
  const { container, sent, show, button, bar, unmount } = await renderSetup(commands)
  try {
    expect(button('Start battle')?.disabled).toBe(true)
    expect(bar()).toContain('1 left')
    expect(bar()).toContain('Battlefield')
    expect(container.textContent).toContain('This layout changed since it was chosen and now deploys on Search and Destroy.')

    await act(async () => button('Use the updated layout')!.click())
    expect(sent).toEqual([{ kind: 'set-battlefield', patternId: after.id, terrainLayoutId: layout.id }])
    // What the button sent, folded into the battle as the service appends it.
    await show([...commands, [ALICE, sent[0]!]])
    expect(bar()).toContain('Ready')
    expect(button('Start battle')?.disabled).toBe(false)
  } finally {
    await unmount()
  }
})

it('holds Start battle under a twist that shares one primary, until the table chooses it', async () => {
  // A twist like Mirrored World: both sides play one primary, which the table agrees on or rolls for.
  const twist = {
    id: 'mirrored-world',
    name: 'Mirrored World',
    replacesPrimary: {
      with: 'shared',
      candidates: ['shared'],
      agreement: true,
      roll: { die: 'D3', results: [{ roll: 1, primary: 'shared' }], reroll: [2, 3] },
    },
  }
  const pack = { id: 'pack', name: 'Pack', twists: [twist], fixedSecondaryCap: null, missions: [] }
  // Everything else set, on the layout as it is now, so the shared primary is all the battle still needs.
  const twisted: [string, Command][] = [
    [
      ALICE,
      {
        kind: 'configure-battle',
        limit: 2000,
        missionPackId: pack.id,
        terrainLayoutId: null,
        twistId: twist.id,
        twistPrimaries: true,
        teamBattle: false,
        playerCount: 2,
        clockLimitMinutes: null,
      },
    ],
    ...commands.slice(1, 3),
    [ALICE, { kind: 'set-battlefield', patternId: after.id, terrainLayoutId: layout.id }],
    [ALICE, { kind: 'set-first-turn', firstPlayerId: ALICE }],
  ]
  const { container, sent, show, button, bar, unmount } = await renderSetup(twisted, [pack])
  // The primary's button also reads out the die face that rolls it.
  const primary = () => [...container.querySelectorAll('button')].find((candidate) => candidate.textContent?.startsWith('shared'))
  try {
    expect(bar()).toContain('1 left')
    expect(bar()).toContain('Primary')
    expect(button('Start battle')?.disabled).toBe(true)

    await act(async () => primary()!.click())
    await show([...twisted, [ALICE, sent.at(-1)!]])
    expect(bar()).toContain('Ready')
    expect(button('Start battle')?.disabled).toBe(false)
  } finally {
    await unmount()
  }
})

it('asks a Combat Patrol side whose list offers two Force Dispositions for its one, which begin-battle still needs', async () => {
  const pick = (key: string, playerId?: string): Command => ({
    kind: 'set-prep',
    ...(playerId ? { playerId } : {}),
    stratagems: [],
    secondaries: [],
    secondaryDeck: [],
    primary: { key, name: key, awards: [] },
    secondaryMode: 'fixed',
  })
  const orks = { ...factionOnly('Orks'), playerId: BOB }
  const patrol: [string, Command][] = [
    [ALICE, { ...(commands[0]![1] as Extract<Command, { kind: 'configure-battle' }>), missionPackId: 'combat-patrol' }],
    commands[1]!,
    // A list whose Detachments offer two dispositions and that names neither.
    [
      ALICE,
      {
        ...orks,
        roster: { ...orks.roster, built: { ...orks.roster.built!, disposition: null, dispositions: ['reconnaissance', 'purge'] } },
      },
    ],
    [ALICE, pick('strike')],
    [ALICE, pick('hold', BOB)],
    [ALICE, { kind: 'set-first-turn', firstPlayerId: ALICE }],
  ]
  const primary = (key: string) => ({
    key,
    name: key,
    awards: [],
    detachment: { id: `orks.${key}`, name: null, page: null },
    faction: null,
  })
  const pack = { id: 'combat-patrol', name: 'Combat Patrol', roundCap: 15, gameCap: 45, primaries: [primary('strike'), primary('hold')] }
  const mission = (side: number, key: string) => ({
    side,
    mission: {
      id: key,
      name: key,
      roundCap: 15,
      gameCap: 45,
      secondaryRoundCap: null,
      secondaryGameCap: null,
      byDetachment: true as const,
    },
  })
  const { container, sent, show, button, bar, unmount } = await renderSetup(patrol, [], {
    missions: [mission(0, 'strike'), mission(1, 'hold')],
    references: { detachmentPacks: [pack] },
  })
  try {
    expect(bar()).toContain('Force Disposition')
    expect(button('Start battle')?.disabled).toBe(true)

    await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label^="Play Purge for"]')!.click())
    expect(sent.at(-1)).toEqual({ kind: 'set-side-disposition', side: 1, disposition: 'purge' })
    await show([...patrol, [ALICE, sent.at(-1)!]])
    expect(bar()).toContain('Ready')
    expect(button('Start battle')?.disabled).toBe(false)
  } finally {
    await unmount()
  }
})
