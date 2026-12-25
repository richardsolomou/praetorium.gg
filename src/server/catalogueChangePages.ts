import { decodeHistoryCursor, encodeHistoryCursor, historyPage } from '../core/catalogueHistory'
import { app } from './app'
import { factionByVsName } from '../shared/factionNames'
import { factionHistory, indexedUpdate, listedHistory } from './catalogueChangeLog'
import { historyAnchor, updateId } from './catalogueHistory'

// Kept apart from catalogueChangeLog, which the catalogue refresh script bundles: app() would pull the photo pipeline's native modules into it.
export const installedHistory = async () => listedHistory((await app().catalogueHistoryFor()) ?? [])

const CHANGE_LOG_PAGE = 20

/**
 * Newest first, across every faction or for the one a slug names; a cursor naming no page this history has starts again
 * from the newest.
 */
export async function changeLogPage({ before, faction: named }: { before?: string; faction?: string }) {
  const cursor = before ? decodeHistoryCursor(before) : null
  // An agent can name the faction by its VS Data faction's keyword name or ID, as "Asuryani" for Aeldari.
  const factions = named ? ((await app().factionsFor())?.factions ?? []) : []
  const faction = named && (factions.some(({ slug }) => slug === named) ? named : (factionByVsName(named, factions)?.slug ?? named))
  const history = await installedHistory()
  const canonical = history.length ? await app().canonicalCatalogueFor(faction) : null
  const scoped = faction ? (canonical ? factionHistory(history, canonical, faction) : []) : history
  const page = historyPage(scoped, CHANGE_LOG_PAGE, cursor ?? undefined)
  return {
    faction,
    updates: page.entries.map((entry) => indexedUpdate(entry, canonical)),
    older: page.next ? encodeHistoryCursor(page.next) : null,
  }
}

/** Update pages once had addresses of their own. */
export async function changeLogAddress(id: string) {
  const history = await installedHistory()
  let cursor: Parameters<typeof historyPage>[2]
  for (;;) {
    const page = historyPage(history, CHANGE_LOG_PAGE, cursor)
    const entry = page.entries.find((candidate) => updateId(candidate) === id)
    if (entry) return { before: cursor ? encodeHistoryCursor(cursor) : null, anchor: historyAnchor(entry) }
    if (!page.next) return null
    cursor = page.next
  }
}
