import { expect, test } from 'vitest'
import { libraryCounts, type LibraryCountRow } from './libraryCounts'
import { UNTAGGED } from './rosterSearch'

const row = (id: string, facts: LibraryCountRow['facts'], extra: Partial<LibraryCountRow> = {}): LibraryCountRow => ({
  id,
  baseRosterId: null,
  facts: { limit: ['2000'], tag: [UNTAGGED], ...facts },
  ...extra,
})

test('a tag chip counts the lists it would open beside the other filters, each with its variants once', () => {
  const rows = [
    row('a', { tag: ['gt'] }),
    row('a2', { tag: ['gt'], limit: ['1000'] }, { baseRosterId: 'a' }),
    row('old', { tag: ['casual'], limit: ['1000'] }),
    row('b', { tag: ['gt'], limit: ['1000'] }),
  ]
  // The open tag rules `casual` out and asks for every tag; a chip opens only its own tag, so neither carries over.
  const { tags } = libraryCounts(rows, { limit: { in: ['1000'], out: [] }, tag: { in: ['gt'], out: ['casual'], all: true } })
  expect(tags).toEqual({ all: 3, byTag: { gt: 2, casual: 1 } })
})

test('the open tag narrows what each filter counts', () => {
  const rows = [row('a', { tag: ['gt'] }), row('b', { tag: [UNTAGGED], limit: ['1000'] })]
  expect(libraryCounts(rows, { tag: { in: ['gt'], out: [] } }).filters.limit).toEqual({ '2000': 1 })
})

test('chips and filters wait while a list another filter could let in is still being priced', () => {
  const rows = [row('a', { legality: ['legal'] }), row('b', { limit: ['1000'] })]
  const counts = libraryCounts(rows, { limit: { in: ['2000'], out: [] }, legality: { in: ['legal'], out: [] } })
  expect(counts.filters.limit).toBeUndefined()
  expect(counts.filters.legality).toEqual({ legal: 1 })
  expect(counts.tags).toEqual({ all: 1, byTag: { [UNTAGGED]: 1 } })
  expect(libraryCounts([row('a', {})], { legality: { in: ['legal'], out: [] } }).tags).toEqual({})
})
