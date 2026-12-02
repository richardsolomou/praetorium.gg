import { pointsBudgetOf } from '../core/battleFormat'
import { byId, chunks } from '../core/collections'
import type { RosterPick } from '../core/roster'
import { ROSTER_LIBRARY_BATCH_SIZE } from '../core/rosterLibrary'
import { compareText } from '../core/text'
import { hasWarlordToggle } from '../core/unitChoices'
import { type ComparedPick, comparisonRows } from '../core/variantComparison'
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

/** The reader's saved lists with these ids, read in the bounded batches the repository takes, since a group can hold more. */
async function ownedRosters(userId: string, ids: readonly string[]) {
  const service = app().service.rosterService
  const batches = await Promise.all(
    chunks([...new Set(ids)], ROSTER_LIBRARY_BATCH_SIZE).map((batch) => service.savedRostersByIds(userId, batch)),
  )
  return byId(batches.flat())
}

const sorted = (ids: readonly string[]) => ids.toSorted(compareText)

/**
 * Every list in the variant group of a roster the reader owns, base first, each with its points and setup, and one row per
 * datasheet across them; null for a roster they do not own. A list the current data cannot fully build is not `compared`
 * and has no points and no units in the rows.
 */
export async function variantGroupComparison(userId: string, id: string) {
  const service = app().service.rosterService
  const roster = (await ownedRosters(userId, [id])).get(id)
  if (!roster) return null
  const members = (await service.rosterGroup(userId, roster)).map((member) => member.id)
  const saved = await ownedRosters(userId, members)
  // Priced as the editor prices them, with the translations their owner is served, which the price cache assumes.
  const lists = members.flatMap((member) => saved.get(member) ?? []).map((list) => servedRoster(list))
  if (!lists.length) return null
  const prices = await Promise.all(lists.map((list) => cachedRosterPrice(list)))
  const picks = lists.map((list, index) => comparedPicks(list, prices[index] ?? null))
  return {
    members: lists.map((list, index) => ({
      id: list.id,
      name: list.name,
      // A list the data cannot build in full would total only the units it could, so it has no total.
      points: picks[index] ? (prices[index]?.points ?? null) : null,
      budget: pointsBudgetOf(list),
      compared: picks[index] !== null,
      detachments: prices[index]?.detachments.map((detachment) => detachment.name) ?? [],
      detachmentIds: sorted(list.detachmentIds),
      disposition: list.disposition,
      // Every format rule the list changes, and the detachment it borrows, which the rules decide it may.
      rules: sorted([
        ...(list.waivedRules ?? []),
        ...(list.optionalRules ?? []),
        ...(list.borrowedDetachmentId ? [list.borrowedDetachmentId] : []),
      ]),
    })),
    rows: comparisonRows(picks.map((units) => units ?? [])),
  }
}
