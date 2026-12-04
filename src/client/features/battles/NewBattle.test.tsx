// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeEach, expect, it, vi } from 'vitest'
import { reduceBattle, type LoggedCommand } from '../../../core/battle'
import { ALICE, NAMES, PLAYERS, builtRoster, log } from '../../../core/battle.fixtures'
import { battleView } from '../../../core/battleView'
import { Route } from '../../../routes/battles.$token'
import { battleQuery } from '../../queries'
import { useNewBattle } from './NewBattle'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../battle/BattlePage', () => ({ BattlePage: () => null }))

const TOKEN = 'fresh-draft'

// The service: a new draft with nobody's army until a saved roster is attached to it.
const service = vi.hoisted(() => ({
  history: [] as LoggedCommand[],
  saved: { 'saved-plague-company': 'Plague Company' } as Record<string, string>,
}))
beforeEach(() => Object.assign(service, { history: [] }))
const screen = () => ({ kind: 'battle', view: battleView({ token: TOKEN }, NAMES, reduceBattle(PLAYERS, service.history), ALICE) })
vi.mock('../../functions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../functions')>()),
  gameReferences: async () => ({ packs: [] }),
  deployments: async () => [],
  terrainReferences: async () => [],
  faction: async () => ({ displayName: 'Death Guard' }),
  detachmentRules: async () => [],
  startDraft: async () => ({ token: TOKEN }),
  openBattle: async () => screen(),
  submit: async ({ data }: { data: { expectedSeq: number; command: { kind: string; rosterId?: string } } }) => {
    // Like the service, a command sent against an older battle changes nothing.
    const saved = data.command.kind === 'attach-saved-roster' ? service.saved[data.command.rosterId ?? ''] : undefined
    if (!saved) throw new Error('No such roster.')
    const current = data.expectedSeq === service.history.length
    if (current) service.history = log([ALICE, builtRoster(saved, ['Plague Marines'])])
    return { result: { outcome: current ? 'appended' : 'stale' }, screen: screen() }
  },
}))

// Opening the battle runs its route loader, as the router does; the page then renders the battle the loader left cached.
const arrival = vi.hoisted(() => ({
  client: null as QueryClient | null,
  opened: null as unknown,
  army: undefined as string | null | undefined,
}))
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  useNavigate:
    () =>
    async ({ to, params }: { to: string; params: { token: string } }) => {
      if (to !== '/battles/$token') throw new Error(`Opened ${to} instead of the battle`)
      const load = Route.options.loader
      if (typeof load !== 'function') throw new Error('Missing battle loader')
      arrival.opened = await Promise.resolve(load({ context: { queryClient: arrival.client }, params } as never)).then(
        () => 'opened',
        (error: unknown) => error,
      )
      // What the page renders first: the battle as the loader left it, before anything after navigation changes it.
      const shown = arrival.client?.getQueryData(battleQuery(params.token).queryKey)
      arrival.army = shown?.kind === 'battle' ? shown.view.players.find((player) => player.id === ALICE)?.roster?.name : null
    },
}))

async function startFromRoster(rosterId: string) {
  const client = new QueryClient()
  arrival.client = client
  let start!: ReturnType<typeof useNewBattle>
  const root = createRoot(document.createElement('div'))
  await act(async () =>
    root.render(
      createElement(
        QueryClientProvider,
        { client },
        createElement(() => ((start = useNewBattle()), null)),
      ),
    ),
  )
  await act(async () => {
    await start.mutateAsync({ rosterId })
  })
  await act(async () => root.unmount())
  client.clear()
  return { opened: arrival.opened, army: arrival.army }
}

it('opens a battle started from a roster with that army already chosen', async () => {
  expect(await startFromRoster('saved-plague-company')).toEqual({ opened: 'opened', army: 'Plague Company' })
})
