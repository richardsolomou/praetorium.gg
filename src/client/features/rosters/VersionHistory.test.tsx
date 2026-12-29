// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { toast } from 'sonner'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { LOCKED_ROSTER_MESSAGE } from '../../../core/rosterLock'
import { useVersionHistory } from './useVersionHistory'
import { HistoryButton, RestoreVersionDialog, VersionHistoryPane, VersionStrip } from './VersionHistory'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// The service: each read of the history or a version takes the next answer queued for it.
const server = vi.hoisted(() => ({
  history: [] as (() => Promise<unknown>)[],
  comparison: [] as (() => Promise<unknown>)[],
  restore: vi.fn(),
}))
vi.mock('posthog-js', () => ({ posthog: { capture: () => {}, captureException: () => {} } }))
vi.mock('@tanstack/react-router', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-router')>()),
  useNavigate: () => async () => {},
}))
vi.mock('../../offline/localRuntime', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../offline/localRuntime')>()),
  localEngine: () => null,
}))
vi.mock('../../functions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../functions')>()),
  rosterHistory: () => server.history.shift()!(),
  rosterRevisionComparison: () => server.comparison.shift()!(),
  restoreRosterRevision: server.restore,
}))

const at = new Date().setHours(12, 0, 0, 0)
const versions = [
  { id: 'list:2', position: 2, kind: 'edit', name: null, startedAt: at, endedAt: at, current: true, points: 990, budget: 1000 },
  { id: 'list:1', position: 1, kind: 'edit', name: 'Before the event', startedAt: at - 60_000, endedAt: at - 60_000, current: false },
].map((version) => ({ points: 950, budget: 1000, differences: null, ...version }))
const page = (locked: boolean) => async () => ({ locked, updatedAt: at, versions, olderBefore: null })
const failed = async () => {
  throw new Error('Network error')
}

/** The editor's history as it lays it out: its button, the pane, the strip over the roster, and the restore question. */
function Editor({ locked }: { locked: boolean }) {
  const history = useVersionHistory({
    savedId: 'list',
    offered: true,
    locked,
    saving: false,
    picks: [],
    takenIn: 0,
    annotated: [],
    units: null,
    builtAsSaved: true,
    listBook: 'faction',
    priceFailed: false,
    retryPrice: () => {},
    savedAt: () => at,
    endSession: () => {},
    adoptRestored: () => {},
  })
  return (
    <>
      <HistoryButton history={history} shown onShow={() => {}} />
      <VersionStrip history={history} historyShown onShowHistory={() => {}} />
      {history.open ? <VersionHistoryPane history={history} setup={{ detachmentName: () => undefined, disposition: null }} /> : null}
      <RestoreVersionDialog history={history} />
    </>
  )
}

let root: ReturnType<typeof createRoot>
async function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, networkMode: 'always' } } })
  const container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <Editor locked={false} />
      </QueryClientProvider>,
    ),
  )
}

const screenText = () => document.body.textContent?.replace(/\s+/g, ' ').slice(0, 2000)
async function until(done: () => unknown, what: string) {
  for (let wait = 0; wait < 100 && !done(); wait++) await act(() => new Promise((resolve) => setTimeout(resolve, 10)))
  if (!done()) throw new Error(`Never ${what}. The page read: ${screenText()}`)
}
const dialog = () => document.body.querySelector('[role="alertdialog"]')
const buttons = (within: ParentNode = document.body) => [...within.querySelectorAll('button')]
const named = (name: string, within?: ParentNode) => buttons(within).find((button) => button.textContent?.trim() === name)
const entry = (name: string) => buttons().find((button) => button.textContent?.includes(name))
const click = (element: Element | undefined) => act(async () => (element as HTMLElement).click())
const shows = (text: string) => document.body.textContent.includes(text)

async function openOlderVersion() {
  await click(named('History'))
  await until(() => entry('Before the event'), 'listed the versions')
  await click(entry('Before the event'))
  await until(() => shows('Changes since'), 'showed the changes since the version')
}

beforeEach(() => {
  server.history = []
  server.comparison = []
  server.restore.mockReset()
})
afterEach(() => {
  act(() => root.unmount())
  document.body.replaceChildren()
})

it('reads the history and a version again when the player tries again after either read failed', async () => {
  server.history.push(failed, page(false))
  server.comparison.push(failed, async () => ({ id: 'list:1', rosterId: 'list', datasheets: [], units: [], points: 950, budget: 1000 }))
  await mount()
  await click(named('History'))
  await until(() => shows("Couldn't read the list's history."), 'said the history could not be read')
  await click(named('Try again'))
  await until(() => entry('Before the event'), 'listed the versions after trying again')

  await click(entry('Before the event'))
  await until(() => shows("Couldn't read the version."), 'said the version could not be read')
  await click(named('Try again'))
  await until(() => !shows("Couldn't read the version."), 'read the version after trying again')
  expect([server.history.length, server.comparison.length]).toEqual([0, 0])
})

it('says a restore of a list locked since the editor read it was refused, and offers no restore once the history reads it locked', async () => {
  const said = vi.spyOn(toast, 'error').mockReturnValue('said')
  server.history.push(page(false), page(true))
  server.comparison.push(async () => ({ id: 'list:1', rosterId: 'list', datasheets: [], units: [], points: 950, budget: 1000 }))
  server.restore.mockRejectedValue(new Error(LOCKED_ROSTER_MESSAGE))
  await mount()
  await openOlderVersion()
  await click(named('Restore this version'))
  await until(dialog, 'asked before restoring')
  await click(named('Restore this version', dialog()!))
  await until(() => !dialog(), 'closed the restore question')
  expect(said).toHaveBeenCalledWith(LOCKED_ROSTER_MESSAGE)
  // The editor still read the list unlocked; the history's own read after the refusal stops the next try.
  await until(() => !named('Restore this version'), 'stopped offering the restore')
  expect({ restores: server.restore.mock.calls.length, reads: server.history.length, still: shows('Changes since') }).toEqual({
    restores: 1,
    reads: 0,
    still: true,
  })
})
