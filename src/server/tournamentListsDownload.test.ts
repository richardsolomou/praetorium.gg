import { expect, it } from 'vitest'
import { tournamentListsDownload } from './tournamentListsDownload'
import type { WinningList } from './winningLists'

const list = (id: string) =>
  ({
    id,
    name: id,
    datasheets: [{ id: 'boyz', name: 'Boyz', models: [20] }],
    fielded: [{ entryId: 'boyz', models: 20, wargear: {}, enhancements: [], unit: 0 }],
  }) as unknown as WinningList
const asked = (held?: string) =>
  new Request('https://praetorium.test/api/tournament-lists', held ? { headers: { 'If-None-Match': held } } : {})

it('sends the lists once, and again only after they changed', async () => {
  const lists = [list('One')]
  const first = tournamentListsDownload(asked(), { lists, checking: false })
  expect(await first.json()).toEqual({ lists: [{ id: 'One', name: 'One', datasheets: [{ id: 'boyz', name: 'Boyz' }] }] })
  const held = first.headers.get('etag')!
  // An edge that compresses the answer marks its tag weak.
  expect(tournamentListsDownload(asked(`W/${held}`), { lists, checking: false }).status).toBe(304)
  // A restarted server reads the same lists anew, and their copies still stand.
  expect(tournamentListsDownload(asked(held), { lists: [list('One')], checking: false }).status).toBe(304)
  expect(tournamentListsDownload(asked(held), { lists: [list('Two')], checking: false }).status).toBe(200)
})

it('offers no lists while they are still being checked', () => {
  expect(tournamentListsDownload(asked(), { lists: [list('One')], checking: true }).status).toBe(503)
  expect(tournamentListsDownload(asked(), { lists: null, checking: true }).status).toBe(503)
})
