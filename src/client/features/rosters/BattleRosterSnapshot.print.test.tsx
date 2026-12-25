// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import type { Roster } from '../../../core/battle'
import { BattleRosterSnapshot } from './BattleRosterSnapshot'

const seen = vi.hoisted(() => ({ ready: [] as boolean[], answer: (_faction: object | null) => {} }))

vi.mock('../../queries', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../queries')>()),
  factionQuery: () => ({
    queryKey: ['faction'],
    queryFn: () =>
      new Promise((resolve) => {
        seen.answer = resolve
      }),
  }),
}))
vi.mock('./usePrintWhenReady', () => ({ usePrintWhenReady: (ready: boolean) => void seen.ready.push(ready) }))
vi.mock('../../components/battleSizes', () => ({ useBattleSizes: () => undefined }))
vi.mock('../../components/FormatWaivers', () => ({ rosterWaivers: () => [] }))
vi.mock('./ListBuilder', () => ({ ListBuilder: () => null }))
vi.mock('./RosterPresentation', () => ({
  RosterBody: () => null,
  RosterHeader: () => null,
  RosterShell: ({ children }: { children: ReactNode }) => children,
  RosterUnits: () => null,
}))
vi.mock('./PatrolForce', () => ({ ChosenEnhancement: () => null, frozenForce: () => [], PatrolForce: () => null }))

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// A patrol's datasheets come with its faction, so a print taken before it answers would leave them out.
it.each([{ patrols: [] }, null])('prints a fielded Combat Patrol once its faction answered (%j)', async (faction) => {
  seen.ready.length = 0
  const roster = {
    name: 'Strike',
    text: '',
    built: {
      catalogueId: 'cat',
      detachmentIds: ['combat-patrol:host.strike'],
      limit: 0,
      units: [{ key: '0-patrol', name: 'Strike Squad', points: 0, models: 1, group: 'other' }],
    },
  } as unknown as Roster
  const root = createRoot(document.createElement('div'))
  await act(async () => {
    root.render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <BattleRosterSnapshot roster={roster} print />
      </QueryClientProvider>,
    )
  })
  expect(seen.ready.at(-1)).toBe(false)
  await act(async () => seen.answer(faction))
  await vi.waitFor(() => expect(seen.ready.at(-1)).toBe(true))
  act(() => root.unmount())
})
