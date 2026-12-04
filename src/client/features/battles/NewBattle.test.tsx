// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import type { openBattle } from '../../functions'
import { battleQuery } from '../../queries'
import { useNewBattle } from './NewBattle'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// The service: a new draft with nobody's army until the roster is attached to it.
const service = vi.hoisted(() => {
  const token = 'fresh-draft'
  const screen = (army: string | null) =>
    ({ kind: 'battle', view: { token, seq: army ? 1 : 0, status: 'setup', players: [{ roster: army && { name: army } }] } }) as Awaited<
      ReturnType<typeof openBattle>
    >
  return { token, screen, army: null as string | null }
})
vi.mock('../../functions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../functions')>()),
  gameReferences: async () => ({ packs: [] }),
  startDraft: async () => ({ token: service.token }),
  openBattle: async () => service.screen(service.army),
  submit: async ({ data }: { data: { expectedSeq: number; command: { kind: string; rosterId?: string } } }) => {
    // Like the service, a command sent against an older battle changes nothing.
    const current = data.expectedSeq === (service.army ? 1 : 0)
    if (current && data.command.kind === 'attach-saved-roster') service.army = data.command.rosterId ?? null
    return { result: { outcome: current ? 'appended' : 'stale' }, screen: service.screen(service.army) }
  },
}))

// Opening the battle runs its route loader, which takes the battle as held in the cache when there is one.
const arrival = vi.hoisted(() => ({ read: null as null | ((token: string) => Promise<unknown>), screen: undefined as unknown }))
vi.mock('@tanstack/react-router', () => ({
  useNavigate:
    () =>
    async ({ params }: { params: { token: string } }) => {
      arrival.screen = await arrival.read?.(params.token)
    },
}))

it('opens a battle started from a roster with that army already chosen', async () => {
  const client = new QueryClient()
  arrival.read = (token) => client.query({ ...battleQuery(token), staleTime: 'static' })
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
    await start.mutateAsync({ rosterId: 'cursed-skyshroud' })
  })
  expect(arrival.screen).toEqual(service.screen('cursed-skyshroud'))
  await act(async () => root.unmount())
  client.clear()
})
