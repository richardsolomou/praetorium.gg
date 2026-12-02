import { pointsBudgetOf } from '../core/battleFormat'
import { setImmediate as yieldToEventLoop } from 'node:timers/promises'
import { chunks } from '../core/collections'
import type { RosterPick } from '../core/roster'
import { ROSTER_LIBRARY_BATCH_SIZE } from '../core/rosterLibrary'
import { compareText } from '../core/text'
import { hasWarlordToggle } from '../core/unitChoices'
import { type ComparedPick, comparedDatasheets, comparedMembers, unitsByDatasheet } from '../core/variantComparison'
import { app } from './app'
import { cachedRosterPrice } from './rosterPrices'
import { servedRoster } from './savedPicks'

type SavedRoster = Parameters<typeof cachedRosterPrice>[0] & { picks: readonly RosterPick[] }
type Price = NonNullable<Awaited<ReturnType<typeof cachedRosterPrice>>>

/** Each unit a priced list fields, named as the roster names it; null when the current data cannot build every one. */
function comparedPicks(roster: SavedRoster, price: Price | null): ComparedPick[] | null {
  if (!price) return null
  const built = new Map(price.units.map((unit) => [unit.key, unit]))
  if (roster.picks.some((_, position) => !built.has(position))) return null
  const nameAt = (position: number | undefined) => (position === undefined ? null : (built.get(position)?.name ?? null))
  return roster.picks.map((pick, position) => {
    const unit = built.get(position)!
    return {
      datasheet: `${pick.catalogueId ?? ''}:${pick.entryId}`,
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
      place: { position, attachedTo: pick.attachedTo ?? null, attaches: unit.attachment?.kind ?? null },
    }
  })
}

/** At most how many lists of a group are compared, within the batch the repository reads at once. */
const COMPARED_LISTS = ROSTER_LIBRARY_BATCH_SIZE
/** How many lists are priced together before the server turns to other requests, since a cold price runs synchronously. */
const PRICED_AT_ONCE = 5

const sorted = (ids: readonly string[]) => ids.toSorted(compareText)

/**
 * The variant group of a roster the reader owns, base first, as many lists as are compared: each with its points and setup
 * and its units by datasheet, and every datasheet they field; null for a roster they do not own. The base, the open list and
 * `against` are always among them. A list the current data cannot fully build has no points and no units.
 */
export async function variantGroupComparison(userId: string, id: string, against: string | undefined) {
  const service = app().service.rosterService
  const [roster] = await service.savedRostersByIds(userId, [id])
  if (!roster) return null
  const group = (await service.rosterGroup(userId, roster)).map((member) => member.id)
  const chosen = comparedMembers(group, id, against, COMPARED_LISTS)
  if (!chosen.length) return null
  // The repository returns an owner's rows in the order asked for and leaves out the rest.
  const lists = (await service.savedRostersByIds(userId, chosen)).map((list) => servedRoster(list))
  const prices: Awaited<ReturnType<typeof cachedRosterPrice>>[] = []
  for (const batch of chunks(lists, PRICED_AT_ONCE)) {
    prices.push(...(await Promise.all(batch.map((list) => cachedRosterPrice(list)))))
    await yieldToEventLoop()
  }
  const picks = lists.map((list, index) => comparedPicks(list, prices[index] ?? null))
  return {
    /** How many lists the group holds, of which `members` are compared. */
    total: group.length,
    datasheets: comparedDatasheets(picks.map((units) => units ?? [])),
    members: lists.map((list, index) => ({
      id: list.id,
      name: list.name,
      // A list the data cannot build in full would total only the units it could, so it has no total.
      points: picks[index] ? (prices[index]?.points ?? null) : null,
      budget: pointsBudgetOf(list),
      detachments: prices[index]?.detachments.map((detachment) => detachment.name) ?? [],
      detachmentIds: sorted(list.detachmentIds),
      disposition: list.disposition,
      // Every format rule the list changes, and the detachment it borrows, which the rules decide it may.
      rules: sorted([
        ...(list.waivedRules ?? []),
        ...(list.optionalRules ?? []),
        ...(list.borrowedDetachmentId ? [list.borrowedDetachmentId] : []),
      ]),
      units: picks[index] ? unitsByDatasheet(picks[index]) : null,
    })),
  }
}
