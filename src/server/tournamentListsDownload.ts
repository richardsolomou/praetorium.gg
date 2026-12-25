import { hash } from 'node:crypto'
import { cachedIn } from '../core/collections'
import type { TournamentList } from '../shared/tournamentListsPage'
import { ifNoneMatch } from './ifNoneMatch'
import type { WinningList, WinningListsStore } from './winningLists'

const bodies = new WeakMap<readonly WinningList[], Map<string, { body: string; etag: string }>>()

/** Every list as the Tournament lists tab reads it, without the loadouts only Discover's filters use, which are most of its size. */
function download(lists: readonly WinningList[]) {
  const read = lists.map(({ fielded: _fielded, datasheets, ...list }): TournamentList => ({
    ...list,
    datasheets: datasheets.map(({ id, name }) => ({ id, name })),
  }))
  const body = JSON.stringify({ lists: read })
  return { body, etag: `"${hash('sha256', body)}"` }
}

/**
 * `winningLists` for a device to keep, so it filters them itself. The browser asks each time whether its copy still
 * stands and downloads the lists again only once they have changed. Lists still being checked are not offered.
 */
export function tournamentListsDownload(request: Request, { lists, checking }: ReturnType<WinningListsStore['lists']>) {
  if (!lists || checking) return new Response(null, { status: 503, headers: { 'Cache-Control': 'no-store' } })
  const { body, etag } = cachedIn(bodies, lists, '', () => download(lists))
  const headers = { 'Cache-Control': 'public, no-cache', ETag: etag }
  if (ifNoneMatch(request, etag)) return new Response(null, { status: 304, headers })
  return new Response(body, { headers: { ...headers, 'Content-Type': 'application/json' } })
}
