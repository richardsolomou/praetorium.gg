// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { RosterImport } from './RosterImport'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('posthog-js', () => ({ posthog: { capture: () => {}, captureException: () => {}, get_session_id: () => 'session' } }))
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  // A scanned code opens the import with the code in the page's fragment.
  useLocation: ({ select }: { select: (location: { hash: string; state: object }) => unknown }) =>
    select({ hash: 'code=PR2.scanned', state: {} }),
  useNavigate: () => async () => {},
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
}))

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
  expect(document.body.textContent).toContain('1 of 2 matched entry')
  await act(async () => root.unmount())
  container.remove()
})
