// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { posthog } from 'posthog-js'
import { toast } from 'sonner'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { reduceBattle, type LoggedCommand } from '../../../core/battle'
import { ALICE, NAMES, PLAYERS, builtRoster, log } from '../../../core/battle.fixtures'
import { battleView } from '../../../core/battleView'
import { Route } from '../../../routes/battles.$token'
import { Toaster } from '@/components/ui/sonner'
import { battleQuery } from '../../queries'
import { useNewBattle } from './NewBattle'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('../battle/BattlePage', () => ({ BattlePage: () => null }))

const TOKEN = 'fresh-draft'

// The service: a new draft with nobody's army until a saved roster is attached to it. A list it can't field is refused,
// by the engine as an answer or by the pricing before it as an error.
const service = vi.hoisted(() => ({
  history: [] as LoggedCommand[],
  saved: { 'saved-plague-company': 'Plague Company' } as Record<string, string>,
  unusable: { 'saved-over-limit': 'fix roster errors before using it: roster has 2010 points, over its 2000-point limit' } as Record<
    string,
    string
  >,
  refused: { 'saved-unnamed': 'name your army' } as Record<string, string>,
  // The player's lists, or null where they can't be read.
  lists: null as { id: string; detachmentIds: string[] }[] | null,
  packId: undefined as string | null | undefined,
}))
beforeEach(() => {
  Object.assign(service, { history: [], lists: null, packId: undefined })
  // Toasts outlive the page that raised them, as in the app, and test files share a worker, so another file's would show here.
  toast.dismiss()
})
afterEach(() => toast.dismiss())
const screen = () => ({ kind: 'battle', view: battleView({ token: TOKEN }, NAMES, reduceBattle(PLAYERS, service.history), ALICE) })
vi.mock('../../functions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../functions')>()),
  gameReferences: async () => ({ packs: [{ id: 'usual-pack' }], detachmentPacks: [{ id: 'patrol-pack' }] }),
  savedRosterSummaries: async () => {
    if (!service.lists) throw new Error('Connection lost')
    return service.lists
  },
  deployments: async () => [],
  terrainReferences: async () => [],
  faction: async () => ({ displayName: 'Death Guard' }),
  detachmentRules: async () => [],
  startDraft: async ({ data }: { data: { missionPackId: string | null } }) => {
    service.packId = data.missionPackId
    return { token: TOKEN }
  },
  openBattle: async () => screen(),
  submit: async ({ data }: { data: { expectedSeq: number; command: { kind: string; rosterId?: string } } }) => {
    const rosterId = data.command.rosterId ?? ''
    if (service.unusable[rosterId]) throw new Error(service.unusable[rosterId])
    if (service.refused[rosterId]) return { result: { outcome: 'refused', reason: service.refused[rosterId] }, screen: screen() }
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
  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  await act(async () =>
    root.render(
      createElement(
        QueryClientProvider,
        { client },
        createElement(() => ((start = useNewBattle()), null)),
        createElement(Toaster),
      ),
    ),
  )
  await act(async () => {
    await start.mutateAsync({ rosterId })
  })
  // A toast shows on the tick after it is raised.
  await act(() => new Promise((resolve) => setTimeout(resolve)))
  const told = [...document.querySelectorAll('[data-sonner-toast]')].map((shown) => shown.textContent)
  await act(async () => root.unmount())
  container.remove()
  client.clear()
  return { opened: arrival.opened, army: arrival.army, told }
}

it('opens a battle started from a roster with that army already chosen', async () => {
  expect(await startFromRoster('saved-plague-company')).toEqual({ opened: 'opened', army: 'Plague Company', told: [] })
})

it.each([
  ['a Combat Patrol', [{ id: 'saved-plague-company', detachmentIds: ['combat-patrol:death-guard.plague'] }], 'patrol-pack'],
  ['any other list', [{ id: 'saved-plague-company', detachmentIds: ['plague-company'] }], 'usual-pack'],
  ['a list while the saved lists can’t be read', null, 'usual-pack'],
])('starts %s on its mission pack with its army chosen', async (_case, lists, packId) => {
  service.lists = lists
  const { army } = await startFromRoster('saved-plague-company')
  expect([service.packId, army]).toEqual([packId, 'Plague Company'])
})

// Setup still offers the army chooser, so the battle opens either way, but the player is told why theirs is not in it.
it.each([
  [
    'the list cannot be fielded',
    'saved-over-limit',
    'Fix roster errors before using it: roster has 2010 points, over its 2000-point limit.',
  ],
  ['the battle refuses the army', 'saved-unnamed', 'Name your army.'],
])('opens setup without the army, saying why, when %s', async (_case, rosterId, reason) => {
  const { opened, army, told } = await startFromRoster(rosterId)
  expect({ opened, army }).toEqual({ opened: 'opened', army: undefined })
  expect(told).toEqual([expect.stringContaining(reason)])
})

it('counts a list its own errors keep out as a refusal, not a fault', async () => {
  const capture = vi.spyOn(posthog, 'capture').mockReturnValue(undefined)
  await startFromRoster('saved-over-limit')
  expect(capture).toHaveBeenCalledWith('battle_roster_attach_failed', { reason: 'refused', code: 'roster-not-usable' })
  capture.mockRestore()
})
