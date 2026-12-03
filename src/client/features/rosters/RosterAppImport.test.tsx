// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { RosterAppImport } from './RosterAppImport'

const { capture, find, report } = vi.hoisted(() => ({ capture: vi.fn(), find: vi.fn(), report: vi.fn() }))
vi.mock('posthog-js', () => ({ posthog: { capture } }))
vi.mock('../../functions', () => ({ findImportableRosters: find }))
vi.mock('./RosterImport', () => ({ reportImportFailure: report }))

;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const imported = (name: string, matchedFaction: boolean, unknown: { name: string; reason: string }[] = []) => ({
  name,
  catalogueId: matchedFaction ? 'faction' : null,
  catalogueName: 'Faction',
  source: matchedFaction ? 'newrecruit' : null,
  units: [],
  sourceUnitCount: 1,
  currentPoints: null,
  unknown,
  unplaced: [],
})

const share = (id: string) => `https://www.newrecruit.eu/app/list/${id}`
const links = [...['whole', 'short', 'unmatched', 'unopened'].map(share), 'https://www.newrecruit.eu/app']

it('counts every New Recruit list it cannot import whole when found, once, without a review', async () => {
  find.mockImplementation(async () => ({
    found: true,
    rosters: [
      { kind: 'read', key: 'whole', imported: imported('Whole', true) },
      { kind: 'read', key: 'short', imported: imported('Short', true, [{ name: 'Unit', reason: 'not in the army' }]) },
      { kind: 'read', key: 'unmatched', imported: imported('Unmatched', false, [{ name: 'Army', reason: 'unknown faction' }]) },
      { kind: 'unread', key: 'unopened', problem: 'This link does not open a list.' },
      { kind: 'unread', key: 'https://www.newrecruit.eu/app', problem: 'This is not a New Recruit share link.' },
    ].map((found) => Promise.resolve(found)),
  }))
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
          onReview={() => {}}
          onImport={() => {}}
        />
      </QueryClientProvider>,
    ),
  )
  // The search settles over timers, so the second one starts only after the first has finished.
  const submit = () =>
    act(async () => {
      container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
      await new Promise((resolve) => setTimeout(resolve, 10))
    })

  await submit()
  await submit()

  expect(find).toHaveBeenCalledTimes(2)
  expect(find).toHaveBeenCalledWith({ data: { source: 'newrecruit', links } })
  expect(capture.mock.calls.filter(([event]) => event !== 'roster_app_import_found')).toEqual([
    ['roster_import_review_required', { source: 'newrecruit', missing_count: 1, unplaced_count: 0 }],
    ['roster_import_failed', { reason: 'catalogue_unmatched', source: 'newrecruit', input: 'text', format: 'newrecruit' }],
    ['roster_import_failed', { reason: 'share_link', source: 'newrecruit', input: 'text', format: 'newrecruit' }],
    ['roster_import_failed', { reason: 'share_link', source: 'newrecruit', input: 'text', format: 'newrecruit' }],
  ])
  // Only a list that was read can be reproduced from its link, as for a pasted one.
  expect(report.mock.calls.map(([{ reason, input, unknown }]) => [reason, input, unknown.length])).toEqual([
    ['review_required', 'https://www.newrecruit.eu/app/list/short', 1],
    ['catalogue_unmatched', 'https://www.newrecruit.eu/app/list/unmatched', 1],
  ])
  await act(async () => root.unmount())
})
