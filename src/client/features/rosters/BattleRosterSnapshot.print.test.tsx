// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import type { Roster } from '../../../core/battle'
import { BattleRosterSnapshot } from './BattleRosterSnapshot'

const seen = vi.hoisted(() => ({ ready: [] as boolean[], answer: (_patrol: object | null) => {}, answerRules: (_part: object) => {} }))

vi.mock('../../queries', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../queries')>()),
  factionQuery: () => ({ queryKey: ['faction'], queryFn: async () => null }),
  combatPatrolQuery: () => ({
    queryKey: ['combat-patrol'],
    queryFn: () =>
      new Promise((resolve) => {
        seen.answer = resolve
      }),
  }),
}))
vi.mock('../../queries/references', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../queries/references')>()),
  ruleUnitsPartQuery: (_edition: string | null, part: string) => ({
    queryKey: ['rule-units', part],
    queryFn: () =>
      new Promise((resolve) => {
        seen.answerRules = resolve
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

/** A fielded Combat Patrol asked to print, whose reads a test answers. */
async function printed() {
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
  return () => act(() => root.unmount())
}

// A print taken before the patrol's own read answers would leave its datasheets out.
it.each([{ units: [], enhancements: [] }, null])('prints a fielded Combat Patrol once its patrol is read (%j)', async (patrol) => {
  const unmount = await printed()
  expect(seen.ready.at(-1)).toBe(false)
  await act(async () => seen.answer(patrol))
  await vi.waitFor(() => expect(seen.ready.at(-1)).toBe(true))
  unmount()
})

it('prints it only once what its rules do is read too', async () => {
  const unmount = await printed()
  const id = 'patrol-rule:host.strike.advance'
  seen.answerRules = () => {
    throw new Error('its rules were not asked for')
  }
  await act(async () => seen.answer({ units: [], enhancements: [], armyRules: [{ id, name: 'Advance' }] }))
  // The rules are asked for once the patrol names them.
  await act(async () => {})
  expect(seen.ready.at(-1)).toBe(false)
  await act(async () => seen.answerRules({ units: {}, aliases: {}, abilities: { [id]: { blocks: [], questions: [] } } }))
  await vi.waitFor(() => expect(seen.ready.at(-1)).toBe(true))
  unmount()
})
