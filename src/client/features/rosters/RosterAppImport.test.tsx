// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { RosterAppImport } from './RosterAppImport'

const { capture, find, send } = vi.hoisted(() => ({ capture: vi.fn(), find: vi.fn(), send: vi.fn(async () => null) }))
vi.mock('posthog-js', () => ({ posthog: { capture, get_session_id: () => 'session' } }))
vi.mock('../../functions', () => ({ findImportableRosters: find, sendImportReport: send }))

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const imported = (name: string, matchedFaction: boolean, unknown: { name: string; reason: string }[] = []) => ({
  name,
  catalogueId: matchedFaction ? 'faction' : null,
  catalogueName: 'Faction',
  source: 'newrecruit',
  units: [],
  sourceUnitCount: 1,
  currentPoints: null,
  unknown,
  unplaced: [],
})
const missing = [{ name: 'Unit', reason: 'not in the army' }]

const share = (id: string) => `https://www.newrecruit.eu/app/list/${id}`
const links = [...['whole', 'short', 'unmatched', 'unopened'].map(share), 'https://www.newrecruit.eu/app']
const found = (opened: boolean) => ({
  found: true,
  rosters: [
    { kind: 'read', key: 'whole', imported: imported('Whole', true) },
    { kind: 'read', key: 'short', imported: imported('Short', true, missing) },
    { kind: 'read', key: 'unmatched', imported: imported('Unmatched', false, [{ name: 'Army', reason: 'unknown faction' }]) },
    opened
      ? { kind: 'read', key: 'unopened', imported: imported('Opened', true, missing) }
      : { kind: 'unread', key: 'unopened', problem: 'This link does not open a list.' },
    { kind: 'unread', key: 'https://www.newrecruit.eu/app', problem: 'This is not a New Recruit share link.' },
  ].map((list) => Promise.resolve(list)),
})

it('counts every New Recruit list it cannot import whole when found, once, and reports one only on review', async () => {
  vi.useFakeTimers()
  // The second search finds the same lists, except that the link which opened nothing now opens a list to review.
  find.mockResolvedValueOnce(found(false)).mockResolvedValueOnce(found(true))
  const onReview = vi.fn()
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <RosterAppImport
          search={{ app: 'newrecruit', links, formId: 'links' }}
          working={false}
          onSearching={() => {}}
          onReview={onReview}
          onImport={() => {}}
        />
      </QueryClientProvider>,
    ),
  )
  // A search's result reaches the picker on a zero-delay timer.
  const settle = () => act(async () => vi.advanceTimersByTimeAsync(0))
  const search = async () => {
    await act(async () => container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
    await settle()
  }
  const reviewList = async (name: string) => {
    const row = [...container.querySelectorAll('li')].find((item) => item.textContent?.includes(name))!
    await act(async () => row.querySelector('button')!.click())
  }
  const diagnostics = () => capture.mock.calls.filter(([event]) => event !== 'roster_app_import_found')
  const failed = (reason: string) => ['roster_import_failed', { reason, source: 'newrecruit', input: 'text', format: 'newrecruit' }]
  const needsReview = ['roster_import_review_required', { source: 'newrecruit', missing_count: 1, unplaced_count: 0 }]

  await search()
  expect(diagnostics()).toEqual([needsReview, failed('catalogue_unmatched'), failed('share_link'), failed('share_link')])
  expect(send).not.toHaveBeenCalled()

  await search()
  expect(capture.mock.calls.filter(([event]) => event === 'roster_app_import_found')).toHaveLength(2)
  expect(find).toHaveBeenCalledWith({ data: { source: 'newrecruit', links } })
  expect(container.textContent).toContain('Opened')
  // Only the link that now opens a list counts again, under its new outcome.
  expect(diagnostics()).toHaveLength(5)
  expect(diagnostics()[4]).toEqual(needsReview)
  expect(send).not.toHaveBeenCalled()

  await reviewList('Short')
  await reviewList('Short')
  expect(onReview).toHaveBeenCalledTimes(2)
  expect(diagnostics()).toHaveLength(5)
  expect(send).toHaveBeenCalledTimes(1)
  expect(send).toHaveBeenCalledWith({
    data: {
      message: expect.stringMatching(
        /^Automatic report: roster import needed review from a New Recruit share link\.[\s\S]*Could not match Unit: not in the army[\s\S]*https:\/\/www\.newrecruit\.eu\/app\/list\/short$/,
      ),
      pageUrl: expect.any(String),
      reason: 'review_required',
      entries: ['Unit'],
      sessionId: 'session',
    },
  })

  await act(async () => root.unmount())
  vi.useRealTimers()
})
