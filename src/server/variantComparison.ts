import { pointsBudgetOf } from '../core/battleFormat'
import { byId, chunks } from '../core/collections'
import type { RosterPick } from '../core/roster'
import { ROSTER_LIBRARY_BATCH_SIZE } from '../core/rosterLibrary'
import { compareText } from '../core/text'
import { hasWarlordToggle } from '../core/unitChoices'
import { type ComparedPick, comparisonRows } from '../core/variantComparison'
import { app } from './app'
import { cachedRosterPrice } from './rosterPrices'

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
      joins: nameAt(pick.attachedTo),
      rides: nameAt(pick.embarkedIn),
    }
  })
}

/** The reader's saved lists with these ids, read in the bounded batches the repository takes. */
async function ownedRosters(userId: string, ids: readonly string[]) {
  const service = app().service.rosterService
  const batches = await Promise.all(
    chunks([...new Set(ids)], ROSTER_LIBRARY_BATCH_SIZE).map((batch) => service.savedRostersByIds(userId, batch)),
  )
  return byId(batches.flat())
}

const sorted = (ids: readonly string[]) => ids.toSorted(compareText)

/**
 * For each roster the reader owns, every list in its variant group, base first, each with its points and setup, and one row
 * per datasheet across them; null for a roster they do not own. A list the current data cannot fully build is not
 * `compared` and has no units in the rows. Each group's lists are read and priced once, however many of the asked-for
 * rosters share it.
 */
export async function variantGroupComparisons(userId: string, ids: readonly string[]) {
  const service = app().service.rosterService
  const owned = await ownedRosters(userId, ids)
  const baseIds = [...new Set([...owned.values()].map((roster) => roster.baseRosterId ?? roster.id))]
  const groups = new Map(
    await Promise.all(
      baseIds.map(
        async (baseId) =>
          [baseId, (await service.rosterGroup(userId, { id: baseId, baseRosterId: null })).map((member) => member.id)] as const,
      ),
    ),
  )
  const unread = [...new Set([...groups.values()].flat())].filter((id) => !owned.has(id))
  const saved = new Map([...owned, ...(unread.length ? await ownedRosters(userId, unread) : [])])
  const prices = new Map(await Promise.all([...saved.values()].map(async (list) => [list.id, await cachedRosterPrice(list)] as const)))
  const compared = new Map(
    [...groups].map(([baseId, members]) => {
      const lists = members.flatMap((member) => saved.get(member) ?? [])
      const picks = lists.map((list) => comparedPicks(list, prices.get(list.id) ?? null))
      return [
        baseId,
        {
          members: lists.map((list, index) => ({
            id: list.id,
            name: list.name,
            points: prices.get(list.id)?.points ?? null,
            budget: pointsBudgetOf(list),
            compared: picks[index] !== null,
            detachments: prices.get(list.id)?.detachments.map((detachment) => detachment.name) ?? [],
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
        },
      ] as const
    }),
  )
  return ids.map((id) => {
    const roster = owned.get(id)
    const comparison = roster ? compared.get(roster.baseRosterId ?? roster.id) : undefined
    return { id, comparison: comparison?.members.length ? comparison : null }
  })
}
