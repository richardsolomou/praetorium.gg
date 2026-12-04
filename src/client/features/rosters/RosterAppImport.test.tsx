// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { newRecruitShareId } from '../../../core/newRecruit'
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
  // The importer places no unit for a faction it does not know.
  units: matchedFaction ? [{ entryId: 'boyz', name: 'Boyz' }] : [],
  sourceUnitCount: 1 + unknown.length,
  currentPoints: null,
  unknown,
  unplaced: [],
})
const missing = [{ name: 'Unit', reason: 'not in the army' }]

const share = (id: string) => `https://www.newrecruit.eu/app/list/${id}`
const links = [...['whole', 'short', 'unmatched', 'unopened'].map(share), 'https://www.newrecruit.eu/app']
/** New Recruit as the server reads it; `opened` is whether the link that opened nothing has since been shared. */
const shares = { opened: false }
const read = (link: string) => {
  const id = newRecruitShareId(link)
  if (!id) return { kind: 'unread', key: link, problem: 'This is not a New Recruit share link.' }
  if (id === 'whole') return { kind: 'read', key: id, imported: imported('Whole', true) }
  if (id === 'short') return { kind: 'read', key: id, imported: imported('Short', true, missing) }
  if (id === 'unmatched')
    return { kind: 'read', key: id, imported: imported('Unmatched', false, [{ name: 'Army', reason: 'unknown faction' }]) }
  if (id === 'unopened' && shares.opened) return { kind: 'read', key: id, imported: imported('Opened', true, missing) }
  return { kind: 'unread', key: id, problem: 'This link does not open a list.' }
}

it('counts every New Recruit list it cannot import whole when found, once, and reports one only on review', async () => {
  vi.useFakeTimers()
  find.mockImplementation(async ({ data }: { data: { source: string; links: string[] } }) => ({
    found: true,
    rosters: data.links.map((link) => Promise.resolve(read(link))),
  }))
  const onReview = vi.fn()
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  // An edit of the pasted text mounts a new picker, as the import dialog keys it by the text.
  const mount = (key: string) =>
    act(async () =>
      root.render(
        <QueryClientProvider client={new QueryClient()}>
          <RosterAppImport
            key={key}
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
  const search = async () => {
    await act(async () => container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
    await act(async () => vi.advanceTimersByTimeAsync(0))
  }
  const reviewList = async (name: string) => {
    const row = [...container.querySelectorAll('li')].find((item) => item.textContent?.includes(name))!
    await act(async () => row.querySelector('button')!.click())
  }
  const diagnostics = () => capture.mock.calls.filter(([event]) => event !== 'roster_app_import_found')
  const failed = (reason: string) => ['roster_import_failed', { reason, source: 'newrecruit', input: 'text', format: 'newrecruit' }]
  const needsReview = ['roster_import_review_required', { source: 'newrecruit', missing_count: 1, unplaced_count: 0 }]

  await mount('pasted')
  await search()
  expect(container.textContent).toContain('Unmatched: unknown faction')
  expect(diagnostics()).toEqual([needsReview, failed('catalogue_unmatched'), failed('share_link'), failed('share_link')])
  expect(send).not.toHaveBeenCalled()

  // The same links searched again after an edit of the text count nothing again.
  await mount('pasted, edited')
  await search()
  expect(container.textContent).toContain('Unmatched: unknown faction')
  expect(diagnostics()).toHaveLength(4)

  // Once the dead link opens a list to review, only that link counts again, under its new outcome.
  shares.opened = true
  await search()
  expect(container.textContent).toContain('Opened')
  expect(diagnostics()).toEqual([needsReview, failed('catalogue_unmatched'), failed('share_link'), failed('share_link'), needsReview])
  expect(find.mock.calls.map(([{ data }]) => data)).toEqual(Array.from({ length: 3 }, () => ({ source: 'newrecruit', links })))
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
