import { byId } from '../core/collections'
import { discoverListKey, discoverListSchema, type DiscoverList } from '../core/rosterTrending'
import { SAVED_LISTS_MAX, SAVED_LISTS_PAGE_SIZE, type SavedListCursor } from '../core/savedLists'
import type { BattleFaction } from '../shared/battleSummary'
import { app } from './app'
import { captureWrite } from './mutationTelemetry'
import { cachedRosterAssessmentsFor } from './rosterPrices'
import { rosterPricesFor } from './storedRosterPrices'

/**
 * A saved list through the read that opens it from its source, for this reader now: `rosterAccess` for a roster, the
 * public battle feed for a fielded army, the tournament lists for one of theirs. Null when that read refuses it, so a
 * save never shows more than its link would.
 */
async function sourceOf(list: DiscoverList, viewerId: string, factions?: ReadonlyMap<string, BattleFaction>) {
  const instance = app()
  switch (list.source) {
    case 'community': {
      const found = await instance.service.rosterService.savedRoster(list.id, viewerId)
      return found && { source: 'community' as const, found }
    }
    case 'played': {
      const found = await instance.service.battleFeedService.playedArmy(list.id, list.playerId, { viewerId, factions })
      return found && { source: 'played' as const, found }
    }
    case 'tournament': {
      // The lists Discover shows answer at once; the read that opens one stands in while the first import still runs.
      const found =
        instance.winningLists.lists().lists?.find(({ id }) => id === list.id) ?? (await instance.winningLists.list(list.id))?.list
      return found ? { source: 'tournament' as const, found } : null
    }
  }
}

/** A saved list as the Discover row of its source draws it, priced as Discover prices it. */
async function savedRow(list: DiscoverList, viewerId: string, factions: ReadonlyMap<string, BattleFaction> | undefined) {
  const read = await sourceOf(list, viewerId, factions)
  if (!read) return null
  switch (read.source) {
    case 'community': {
      const { summary: roster, owner, priceable } = read.found
      const { points, problem } = (await rosterPricesFor([{ ...priceable, userId: owner.id }], viewerId))[0]!
      return { source: 'community' as const, entry: { roster, owner, points, problem } }
    }
    case 'played': {
      const found = read.found
      const { points, verdict } = (
        await cachedRosterAssessmentsFor([
          {
            ...found,
            ...found.copy,
            id: `${found.battle}:${found.player.id}`,
            updatedAt: found.playedAt,
            optionalRules: [],
            borrowedDetachmentId: null,
          },
        ])
      )[0]!
      const { copied: _copied, copy: _copy, ...army } = found
      return { source: 'played' as const, army: { ...army, points, problem: verdict.problem } }
    }
    case 'tournament':
      return { source: 'tournament' as const, list: read.found }
  }
}

/** Lists read at a time, as Trending reads its ranked lists. */
const READ_BATCH = 8

/**
 * A page of the player's saved lists, newest save first, each as its source shows it now. One its source now refuses,
 * such as a roster made private or deleted, comes back `unavailable` so the player can see it went and remove it.
 */
export async function savedListsPage(viewerId: string, before: SavedListCursor | null) {
  const instance = app()
  const saved = await instance.repository.savedListsByUser(viewerId)
  const start = before
    ? saved.findIndex(({ savedAt, listKey }) => savedAt < before.at || (savedAt === before.at && listKey > before.key))
    : 0
  const page = start < 0 ? [] : saved.slice(start, start + SAVED_LISTS_PAGE_SIZE)
  const lists = page.map((row) => discoverListSchema.parse(JSON.parse(row.list)))
  const factions = lists.some((list) => list.source === 'played') ? byId(await instance.battleFactionsFor()) : undefined
  const rows = []
  for (let index = 0; index < page.length; index += READ_BATCH) {
    const batch = lists.slice(index, index + READ_BATCH)
    const found = await Promise.all(batch.map((list) => savedRow(list, viewerId, factions)))
    for (const [at, row] of found.entries()) {
      const { listKey: key, savedAt } = page[index + at]!
      const list = batch[at]!
      rows.push(row ? { ...row, key, savedAt, saved: list } : { source: 'unavailable' as const, key, savedAt, saved: list })
    }
  }
  const last = page.at(-1)
  return {
    rows,
    nextCursor: last && start + page.length < saved.length ? { at: last.savedAt, key: last.listKey } : null,
  }
}

/** The key of every list the player has saved, which marks each Save button that is on. */
export async function savedListKeys(viewerId: string) {
  return (await app().repository.savedListsByUser(viewerId)).map(({ listKey }) => listKey)
}

/** Saves a list the player can open now and does not own; their own rosters are under Mine already. */
export async function saveList(userId: string, list: DiscoverList) {
  const read = await sourceOf(list, userId)
  if (!read) throw new Response('That list is no longer available.', { status: 404 })
  if (read.source === 'community' && read.found.own) throw new Response('Your own rosters are already under Mine.', { status: 409 })
  const outcome = await app().repository.saveList(userId, list)
  if (outcome === 'full') throw new Response(`You can keep up to ${SAVED_LISTS_MAX} saved lists. Remove one first.`, { status: 409 })
  if (outcome === 'saved') captureWrite(userId, 'list_saved', 'direct', { source: list.source })
  return null
}

/** Removes a saved list, whether or not its source still shows it. */
export async function unsaveList(userId: string, list: DiscoverList) {
  if (await app().repository.unsaveList(userId, discoverListKey(list)))
    captureWrite(userId, 'list_unsaved', 'direct', { source: list.source })
  return null
}
