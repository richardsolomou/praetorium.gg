import { pointsBudgetOf } from '../core/battleFormat'
import { setImmediate as yieldToEventLoop } from 'node:timers/promises'
import { editionFamilyId } from '../core/catalogueEdition'
import { chunks } from '../core/collections'
import type { RosterPick } from '../core/roster'
import { setupChanges } from '../core/rosterDifferences'
import { ROSTER_LIBRARY_BATCH_SIZE } from '../core/rosterLibrary'
import { withHeldVs } from '../core/savedPicks'
import { hasWarlordToggle } from '../core/unitChoices'
import { type ComparedPick, comparedDatasheets, comparedMembers, unitsByDatasheet } from '../core/variantComparison'
import { app } from './app'
import { cachedHeldRosterPrice, cachedRosterPrice } from './rosterPrices'
import { servedRoster } from './savedPicks'

type SavedRoster = Parameters<typeof cachedHeldRosterPrice>[0] & { picks: readonly RosterPick[] }
type Price = NonNullable<Awaited<ReturnType<typeof cachedHeldRosterPrice>>>

/**
 * Each unit a priced list fields, named as the roster names it; null when the current data cannot build every one as saved,
 * including a saved choice it no longer offers, which it would otherwise build as the datasheet's default.
 */
function comparedPicks(roster: SavedRoster, price: Price | null): ComparedPick[] | null {
  if (!price || price.errors.some((error) => 'unavailable' in error && Array.isArray(error.unavailable) && error.unavailable.length))
    return null
  const built = new Map(price.units.map((unit) => [unit.key, unit]))
  if (roster.picks.some((_, position) => !built.has(position))) return null
  const nameAt = (position: number | undefined) => (position === undefined ? null : (built.get(position)?.name ?? null))
  return roster.picks.map((pick, position) => {
    const unit = built.get(position)!
    return {
      // An allied book is named by its family, since converting a list to another rules version renames its edition.
      datasheet: `${pick.catalogueId ? editionFamilyId(pick.catalogueId) : ''}:${pick.entryId}`,
      name: unit.name,
      group: unit.group,
      models: unit.size.models,
      points: unit.points,
      wargear: unit.wargear.map(({ name, count }) => ({ name, count })),
      warlord: hasWarlordToggle(unit.toggles),
      enhancement: unit.enhancements[0] ?? null,
      upgrades: unit.upgrades,
      joins: nameAt(pick.attachedTo),
      rides: nameAt(pick.embarkedIn),
      position,
    }
  })
}

/** At most how many lists of a group are compared, within the batch the repository reads at once. */
const COMPARED_LISTS = ROSTER_LIBRARY_BATCH_SIZE
/** How many lists are priced together before the server turns to other requests, since a cold price runs synchronously. */
const PRICED_AT_ONCE = 5

/** A list priced as the editor prices it, with the units it fields; none when the current data cannot build it in full. */
async function pricedList(list: SavedRoster) {
  // Only a list served a translation prices apart from its stored price, so only that one is priced again.
  const picks: readonly RosterPick[] = list.picks
  const translated = picks.some((pick) => pick.translatedVs && !pick.vs)
  const price = translated ? await cachedHeldRosterPrice({ ...list, picks: picks.map(withHeldVs) }) : await cachedRosterPrice(list)
  return { list, price, picks: comparedPicks(list, price) }
}

/**
 * The variant group of a roster the reader owns, base first, as many lists as are compared: each with its points, what its
 * setup changes from the base's and its units by datasheet, and every datasheet they field; null for a roster they do not
 * own. The base, the open list and `against` are always among them. A list the current data cannot fully build has no
 * points and no units.
 */
export async function variantGroupComparison(userId: string, id: string, against: string | undefined) {
  const service = app().service.rosterService
  const [roster] = await service.savedRostersByIds(userId, [id])
  if (!roster) return null
  const group = (await service.rosterGroup(userId, roster)).map((member) => member.id)
  const chosen = comparedMembers(group, id, against, COMPARED_LISTS)
  // The repository returns an owner's rows in the order asked for and leaves out the rest, so the base comes first.
  const lists = chosen.length ? (await service.savedRostersByIds(userId, chosen)).map((list) => servedRoster(list)) : []
  const base = lists[0]
  if (!base) return null
  const priced: Awaited<ReturnType<typeof pricedList>>[] = []
  for (const batch of chunks(lists, PRICED_AT_ONCE)) {
    priced.push(...(await Promise.all(batch.map(pricedList))))
    await yieldToEventLoop()
  }
  return {
    /** How many lists the group holds, of which `members` are compared. */
    total: group.length,
    datasheets: comparedDatasheets(priced.map(({ picks }) => picks ?? [])),
    members: priced.map(({ list, price, picks }) => ({
      id: list.id,
      // A list the data cannot build in full would total only the units it could, so it has no total.
      points: picks ? (price?.points ?? null) : null,
      budget: pointsBudgetOf(list),
      detachments: price?.detachments.map((detachment) => detachment.name) ?? [],
      setup: setupChanges(base, list),
      units: picks ? unitsByDatasheet(picks) : null,
    })),
  }
}
