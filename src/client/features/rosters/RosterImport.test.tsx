// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { RosterImport } from './RosterImport'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(async () => {}),
  price: vi.fn(async () => null),
  save: vi.fn(async () => ({ id: 'saved', updatedAt: 1 })),
  engine: vi.fn(),
  queued: vi.fn(async () => false),
}))
vi.mock('../../offline/localRuntime', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../offline/localRuntime')>()),
  localEngine: mocks.engine,
  hasLocalChanges: mocks.queued,
}))
vi.mock('posthog-js', () => ({ posthog: { capture: () => {}, captureException: () => {}, get_session_id: () => 'session' } }))
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  // A scanned code opens the import with the code in the page's fragment.
  useLocation: ({ select }: { select: (location: { hash: string; state: object }) => unknown }) =>
    select({ hash: 'code=PR2.scanned', state: {} }),
  useNavigate: () => mocks.navigate,
  useRouter: () => ({ state: { isLoading: false }, subscribe: () => () => {} }),
}))
// The server's reading of an exchange code whose second entry the rules version no longer builds: it keeps the entry, to
// replace, and names it among the choices to check.
vi.mock('../../functions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../functions')>()),
  importRoster: async () => ({
    name: 'Exchanged army',
    catalogueId: 'faction',
    catalogueName: 'Faction',
    detachmentIds: [],
    disposition: null,
    borrowedDetachmentId: null,
    limit: 2000,
    pointsBudget: null,
    waivedRules: [],
    optionalRules: [],
    units: [{ entryId: 'gunner' }, { entryId: 'retired-unit' }],
    toReplace: 1,
    unknown: [],
    unplaced: [
      { unit: 'A retired unit (entry 2)', choices: [{ name: 'its datasheet', reason: 'kept as an unavailable unit to replace' }] },
    ],
    source: 'praetorium',
    format: 'praetorium',
    reportedPoints: 50,
    currentPoints: 50,
    sourceUnitCount: 2,
  }),
  sendImportReport: async () => null,
  faction: async () => null,
  playerDefaults: async () => ({ battleSize: 2000, rosterVisibility: 'private' }),
  priceRoster: mocks.price,
  saveRoster: mocks.save,
}))

/** The importer's code loads with the page, which a busy runner can take seconds over. */
const IMPORTER_LOADS = { timeout: 10_000 }

it('counts an exchange entry kept only to be replaced as kept, never as matched', async () => {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <RosterImport />
      </QueryClientProvider>,
    ),
  )
  await vi.waitFor(() => expect(document.body.textContent).toContain('1 of 2 matched entry'), IMPORTER_LOADS)
  await act(async () => root.unmount())
  container.remove()
})

it.each([
  { kept: 'and the service took', engine: {}, queued: false, refreshes: false },
  { kept: 'but the service has yet to take', engine: {}, queued: true, refreshes: true },
  { kept: 'nowhere on it, as it keeps no lists,', engine: undefined, queued: false, refreshes: true },
])('opens an import this device kept $kept, refreshing the lists: $refreshes', async ({ engine, queued, refreshes }) => {
  mocks.engine.mockReturnValue(engine)
  mocks.queued.mockResolvedValue(queued)
  mocks.navigate.mockClear()
  mocks.price.mockClear()
  const client = new QueryClient()
  // The home page's lists never finish refreshing, so only an import that waits for them stays closed.
  client.setQueryData(['home-rosters'], [])
  const invalidate = vi.spyOn(client, 'invalidateQueries').mockReturnValue(new Promise(() => {}))
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <RosterImport />
      </QueryClientProvider>,
    ),
  )
  // Read while the player checks the review, before anything is saved.
  await vi.waitFor(() => expect(mocks.price).toHaveBeenCalledOnce(), IMPORTER_LOADS)
  await act(async () => [...document.querySelectorAll('button')].find((button) => button.textContent === 'Import anyway')!.click())
  expect(mocks.save).toHaveBeenCalled()
  expect(invalidate.mock.calls.length > 0).toBe(refreshes)
  const opened = mocks.navigate.mock.calls.some(([to]: unknown[]) => (to as { to?: string }).to === '/rosters/$id')
  expect(opened).toBe(engine !== undefined)
  await act(async () => root.unmount())
  container.remove()
})
