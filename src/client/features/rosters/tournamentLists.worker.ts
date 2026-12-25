import '../../polyfills'
import {
  type TournamentList,
  tournamentListsPage,
  type TournamentListsAsked,
  type TournamentListsIndex,
  type TournamentListsPage,
} from '../../../shared/tournamentListsPage'

/** `url` is absolute, because an inline worker resolves relative addresses against its `blob:` URL. */
export type TournamentListsRequest =
  | { kind: 'load'; url: string; index: TournamentListsIndex }
  | { kind: 'page'; id: number; asked: TournamentListsAsked; now: number }
export type TournamentListsAnswer =
  | { kind: 'loaded'; changed: boolean }
  | { kind: 'failed' }
  | { kind: 'page'; id: number; page: TournamentListsPage }

let held: { etag: string | null; index: TournamentListsIndex; served: { lists: TournamentList[]; checking: false } } | undefined

const post = (answer: TournamentListsAnswer) => self.postMessage(answer)

/** Reads the lists, which the browser downloads again only where its own copy no longer stands, and counts them once ahead of the first filter. */
async function load(url: string, index: TournamentListsIndex) {
  const response = await fetch(url, { cache: 'no-cache' })
  if (!response.ok) throw new Error(`The tournament lists answered ${response.status}`)
  const etag = response.headers.get('etag')
  const same = held && etag !== null && held.etag === etag
  if (same) await response.body?.cancel()
  const served = same ? held!.served : { ...((await response.json()) as { lists: TournamentList[] }), checking: false as const }
  const changed = !same || held!.index.revision !== index.revision
  held = { etag, index, served }
  if (changed) tournamentListsPage(served, index, { after: null }, Date.now())
  post({ kind: 'loaded', changed })
}

self.onmessage = ({ data }: MessageEvent<TournamentListsRequest>) => {
  if (data.kind === 'load') void load(data.url, data.index).catch(() => post({ kind: 'failed' }))
  else if (held) post({ kind: 'page', id: data.id, page: tournamentListsPage(held.served, held.index, data.asked, data.now) })
}
