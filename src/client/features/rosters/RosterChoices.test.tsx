// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import type { SavedRoster } from './rosterLibrary'
import { RosterChoices } from './RosterChoices'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const BOOK = '470a-6daa-9014-12df'
const edition = { id: 'mfm-1-7', slug: 'mfm-1-7', name: 'MFM 1.7', status: 'released', default: true, catalogueIds: [BOOK] }
const darkAngels = (id: string, slug: string, isDefault: boolean) => ({
  id,
  slug,
  displayName: 'Dark Angels',
  icon: '/api/faction-icons/dark-angels',
  isDefault,
  edition,
  detachments: [{ id: 'assault-brethren', name: 'Assault Brethren', referenceRoute: null }],
})

// The server: its index lists the base edition's book only by its qualified ID, as it lists the picker's choices, while its
// faction lookup reads the bare ID a list moved off a retired rules version keeps.
vi.mock('../../functions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../functions')>()),
  factionIndex: async () => ({ revision: 'r', factions: [darkAngels(`mfm-1-7~${BOOK}`, `mfm-1-7~${BOOK}`, true)] }),
  faction: async ({ data }: { data: { catalogueId: string } }) =>
    data.catalogueId === BOOK ? darkAngels(BOOK, 'dark-angels', false) : null,
  savedRosterPage: async () => [],
  gameReferences: () => new Promise(() => {}),
}))

const roster = {
  id: 'roster-1',
  name: 'Ravenwing Strike',
  automaticName: false,
  catalogueId: BOOK,
  detachmentIds: ['assault-brethren'],
  disposition: null,
  limit: 2_000,
  pointsBudget: null,
  createdAt: 0,
  updatedAt: 0,
  unitCount: 0,
  visibility: 'private',
  source: 'editable',
  waivedRules: [],
  optionalRules: [],
  borrowedDetachmentId: null,
  baseRosterId: null,
  locked: false,
  archived: false,
  sharingDeclined: false,
} satisfies SavedRoster

it('names the army and Detachment of a list saved on a base edition’s bare book ID', async () => {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <RosterChoices rosters={[roster]} selectedId={null} sort="updated-desc" onSelect={() => {}} />
      </QueryClientProvider>,
    ),
  )

  await vi.waitFor(() => expect(container.textContent).toContain('Dark Angels · Assault Brethren'))
  expect(container.querySelector('[data-faction-mark]')).not.toBeNull()
  act(() => root.unmount())
  container.remove()
})
