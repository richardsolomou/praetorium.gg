import { pointsBudgetOf } from '../core/battleFormat'
import { setImmediate as yieldToEventLoop } from 'node:timers/promises'
import { chunks } from '../core/collections'
import { setupChanges } from '../core/rosterDifferences'
import { ROSTER_LIBRARY_BATCH_SIZE } from '../core/rosterLibrary'
import { comparedDatasheets, comparedMembers, unitsByDatasheet } from '../core/variantComparison'
import { comparedPicks } from '../shared/comparedPicks'
import { app } from './app'
import { cachedServedRosterPrice } from './rosterPrices'
import { servedRoster } from './savedPicks'

type SavedRoster = Parameters<typeof cachedServedRosterPrice>[0]

/** Within the batch the repository reads at once. */
const COMPARED_LISTS = ROSTER_LIBRARY_BATCH_SIZE
/** A cold price runs synchronously, so the server turns to other requests between batches. */
const PRICED_AT_ONCE = 5

/** None when the current data cannot build the list in full as saved, which pricing would build as something else. */
async function pricedList(list: SavedRoster) {
  const price = await cachedServedRosterPrice(list)
  return { list, price, picks: price?.builtAsSaved ? comparedPicks(list.picks, price.units, list.catalogueId) : null }
}

/** The base, the open list and `against` are always among those compared; null for a roster the reader does not own. */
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
    /** `members` are only those compared. */
    total: group.length,
    datasheets: comparedDatasheets(priced.map(({ picks }) => picks ?? [])),
    members: priced.map(({ list, price, picks }) => ({
      id: list.id,
      // A list the data cannot build in full would total only the units it could, so it has no total.
      points: picks ? (price?.points ?? null) : null,
      budget: pointsBudgetOf(list),
      // A borrowed detachment is named as borrowed, so a change to either names it.
      detachments: [
        ...(price?.detachments.map((detachment) => detachment.name) ?? []),
        ...(price?.borrowedDetachment ? [`${price.borrowedDetachment} (borrowed)`] : []),
      ],
      setup: setupChanges(base, list),
      units: picks ? unitsByDatasheet(picks) : null,
    })),
  }
}
