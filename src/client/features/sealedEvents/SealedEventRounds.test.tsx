// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router'
import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { parseCsv } from '../../../core/csv'
import type { SwissTable } from '../../../core/swiss'
import { sampleTournament } from './sampleTournament'
import type { SealedEvent } from './sealedEvent'
import { SealedEventRounds } from './SealedEventRounds'

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

type Results = { meetings: never[]; tables: readonly SwissTable[] | null; partial: boolean }
type Entrant = { userId: string; name: string; dropped: boolean; team: string | null }

const { server } = vi.hoisted(() => ({
  // The service: the event's tables and who sits at them as they stand now.
  server: { tables: [] as unknown[], entrants: [] as unknown[] },
}))
vi.mock('posthog-js', () => ({ posthog: { capture: () => {}, captureException: () => {} } }))
vi.mock('../../functions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../functions')>()),
  sealedEventResults: async ({ data }: { data: { token: string; eventToken: string } }) =>
    data.token === 'tournament' && data.eventToken === 'event'
      ? { meetings: [], tables: server.tables, entrants: server.entrants, teamByes: null, partial: false }
      : null,
}))

/** Every file the browser was handed: the anchor's name, and the blob its link points at. */
const downloads: { name: string; blob: Blob | undefined }[] = []
beforeEach(() => {
  const blobs = new Map<string, Blob>()
  vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
    const url = `blob:download-${blobs.size}`
    blobs.set(url, blob as Blob)
    return url
  })
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    downloads.push({ name: this.download, blob: blobs.get(this.getAttribute('href') ?? '') })
  })
})
afterEach(() => {
  downloads.length = 0
  vi.restoreAllMocks()
})

const base = sampleTournament('rounds')
const player = (userId: string, name: string) => ({ ...base.entries[0]!, userId, name })
const event: SealedEvent = {
  ...base,
  token: 'tournament',
  eventToken: 'event',
  entries: [player('ada', 'Ada'), player('bo', 'Bo')],
  pairings: [{ key: '1-1', round: 1, table: 1, aId: 'ada', bId: 'bo', battleToken: 'battle' }],
}
const playing: SwissTable = { round: 1, table: 1, a: 'ada', b: 'bo', status: 'playing', outcome: null, vp: [0, 0] }
const finished: SwissTable = { round: 1, table: 1, a: 'ada', b: 'bo', status: 'finished', outcome: 'a', vp: [80, 65] }
const entrant = (userId: string, name: string): Entrant => ({ userId, name, dropped: false, team: null })

/** The Swiss rounds of a one-round tournament as a reader on the web sees them, given the results the page has read. */
async function rounds(initial: Results) {
  let showResults: (results: Results) => void = () => {}
  function Page() {
    const [results, setResults] = useState(initial)
    showResults = setResults
    return (
      <TooltipProvider>
        <SealedEventRounds
          sealedEvent={event}
          token="tournament"
          battles={[{ token: 'battle', status: 'playing', playerIds: ['ada', 'bo'], scores: [0, 0] }]}
          viewerId={null}
          isOrganizer={false}
          entries={event.entries}
          label={(entry) => entry.name}
          onPlay={() => {}}
          playing={false}
          results={results}
        />
      </TooltipProvider>
    )
  }
  const router = createRouter({ routeTree: createRootRoute({ component: Page }), history: createMemoryHistory({ initialEntries: ['/'] }) })
  await router.load()
  const container = document.createElement('div')
  const root = createRoot(container)
  await act(async () =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    ),
  )
  return {
    container,
    exportButton: () => [...container.querySelectorAll('button')].find((button) => button.textContent?.includes('Export rounds')),
    show: (results: Results) => act(() => showResults(results)),
    unmount: () => act(() => root.unmount()),
  }
}

it('offers the export only once the results carry every table, which a server from before the export leaves out', async () => {
  const page = await rounds({ meetings: [], tables: undefined as never, partial: false })
  expect(page.exportButton()).toBeUndefined()
  expect(page.container.querySelector('[role="alert"]')).toBeNull()

  page.show({ meetings: [], tables: [playing], partial: false })
  expect(page.exportButton()).toBeDefined()
  page.unmount()
})

/** Taps the export and lets the fresh read and the download run to their end, with no timers involved; the file's rows. */
async function exported(page: Awaited<ReturnType<typeof rounds>>) {
  await act(async () => {
    page.exportButton()!.click()
    for (let turn = 0; turn < 50; turn++) await Promise.resolve()
  })
  expect(downloads).toHaveLength(1)
  return parseCsv(await downloads[0]!.blob!.text())
}

it('exports a table that has just finished with its result, though the page’s results still have it playing', async () => {
  server.tables = [finished]
  server.entrants = [entrant('ada', 'Ada'), entrant('bo', 'Bo')]
  const page = await rounds({ meetings: [], tables: [playing], partial: false })
  const records = await exported(page)
  expect(downloads[0]!.name).toBe('Autumn Open-rounds.csv')
  expect(records.at(-1)).toEqual(['1', '1', 'Ada', '80', 'Bo', '65', 'Win — Ada'])
  page.unmount()
})

it('tells apart the players the fresh read names alike, though the page still has them apart', async () => {
  server.tables = [finished]
  // Bo has since renamed themselves Ada.
  server.entrants = [entrant('ada', 'Ada'), entrant('bo', 'Ada')]
  const page = await rounds({ meetings: [], tables: [playing], partial: false })
  const records = await exported(page)
  expect(records.at(-1)).toEqual(['1', '1', 'Ada · ada', '80', 'Ada · bo', '65', 'Win — Ada · ada'])
  page.unmount()
})
