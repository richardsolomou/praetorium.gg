// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { rosterAccessQuery } from '../../queries'
import { RosterHeaderNotices } from './RosterHeaderNotices'
import { useRosterActions } from './useRosterActions'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// The server: the copy is made once `copy` is let go, or refused once `refuse` is; the open list is read once, and any
// read after it never answers, as a slow refresh of the page being left.
const server = vi.hoisted(() => ({ copy: () => {}, refuse: () => {}, reads: 0 }))
const navigate = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('posthog-js', () => ({ posthog: { capture: () => {}, captureException: () => {} } }))
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  useNavigate: () => navigate,
}))
vi.mock('../../functions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../functions')>()),
  copyRoster: () =>
    new Promise((resolve, reject) => {
      server.copy = () => resolve({ id: 'copy' })
      server.refuse = () => reject(new Error('The roster could not be copied.'))
    }),
  rosterAccess: () => (server.reads++ === 0 ? Promise.resolve({ roster: { id: 'original' } }) : new Promise(() => {})),
}))

/** The open list's header: the page's own read of the list, its actions, and the notices under its name. */
function OpenRoster({ onActions }: { onActions: (actions: ReturnType<typeof useRosterActions>) => void }) {
  useQuery(rosterAccessQuery('original'))
  const actions = useRosterActions({
    savedId: 'original',
    fielded: false,
    signedIn: true,
    setup: {
      catalogueId: 'faction',
      detachmentIds: [],
      disposition: null,
      limit: 1000,
      pointsBudget: null,
      waivedRules: [],
      optionalRules: [],
      borrowedDetachmentId: null,
      visibility: 'private',
    },
    setSetup: () => {},
    listName: 'Plague Company',
    shownName: 'Plague Company',
    points: 1000,
    picks: [],
    annotated: [],
    storedPrep: null,
    source: 'praetorium',
    workspacePath: '/rosters/original',
    editable: true,
    applied: () => true,
    saveDraft: async () => {},
  })
  onActions(actions)
  return (
    <RosterHeaderNotices
      editable
      locked={false}
      frozen
      savedId="original"
      actions={actions}
      requestRefusal={null}
      lentBy={null}
      edition={null}
      currentRules={null}
      onSetup={() => {}}
      conversion={{ unitName: () => undefined, hasCard: () => false, dispositionName: () => undefined, retiredName: () => undefined }}
      onSelectUnit={() => {}}
    />
  )
}

// React Query tells the page about a mutation on a zero-delay timer, so each step runs the clock out before reading it.
beforeEach(() => {
  vi.useFakeTimers()
  server.reads = 0
  navigate.mockClear()
})
afterEach(() => vi.useRealTimers())

async function openRoster() {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const client = new QueryClient()
  let actions!: ReturnType<typeof useRosterActions>
  const step = (work: () => void) =>
    act(async () => {
      work()
      await vi.runAllTimersAsync()
    })
  await step(() =>
    root.render(
      <QueryClientProvider client={client}>
        <OpenRoster onActions={(next) => (actions = next)} />
      </QueryClientProvider>,
    ),
  )
  return {
    container,
    step,
    duplicate: () => step(() => actions.duplicateRoster.mutate()),
    close: async () => {
      await act(async () => root.unmount())
      client.clear()
      container.remove()
    },
  }
}

it('says a duplicate is under way until the copy opens, and opens it without waiting on the lists to refresh', async () => {
  const page = await openRoster()
  try {
    expect(page.container.textContent).not.toContain('Duplicating')

    await page.duplicate()
    expect.soft(page.container.textContent).toContain('Duplicating roster…')

    // The page's refresh starts and hangs, yet the copy opens and the duplicate is over, so it holds up no save of the copy.
    await page.step(() => server.copy())
    expect(navigate).toHaveBeenCalledWith({ to: '/rosters/$id', params: { id: 'copy' } })
    expect(server.reads).toBe(2)
    expect(page.container.textContent).not.toContain('Duplicating')
  } finally {
    await page.close()
  }
})

it("tells the roster's owner when the copy fails", async () => {
  const page = await openRoster()
  try {
    await page.duplicate()
    await page.step(() => server.refuse())
    expect(page.container.textContent).toContain('That roster could not be duplicated.')
    expect(page.container.textContent).not.toContain('Duplicating')
    expect(navigate).not.toHaveBeenCalled()
  } finally {
    await page.close()
  }
})
