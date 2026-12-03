import path from 'node:path'
import { parseArgs } from 'node:util'
import { catalogueEditionId } from '../src/core/catalogueEdition'
import { currentCatalogueFamilyId } from '../src/core/retiredCatalogueIds'
import { catalogueEditionLoaders } from '../src/server/catalogueEditions'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { calculateRosterPrice, savedRosterPriceInput } from '../src/shared/pricing'
import { vsDataBook, vsDataWithoutDetachments, vsRosterDefinitions } from '../src/shared/vsDataLegality'
import { offeredDetachments } from '../src/shared/vsDataOffers'
import { loadSnapshot } from './lib/catalogueSnapshotLoad'
import { currentDetachmentOn } from './lib/retiredRosterConversion'
import { type SavedList, savedLists } from './lib/vsDataRosterParity'

/**
 * Report-only: how many saved lists hold a Detachment their book's offer (`offeredDetachments`) leaves out while the
 * catalogue still prices it, as a Titan army holding a Chaos Daemons Detachment, so pricing would stop buying it. For
 * every saved roster in a production copy (`scripts/fetchProductionCopy.ts`), variants and archived lists included:
 *
 * - (a) lists on the current rules version holding such a Detachment, or such a borrowed one, by why the offer leaves it
 *   out: a Titan army takes none, it is another faction's, the faction excludes it, or the release has no record of it;
 * - (b) of those, how many hold an Enhancement it gives, change points or detachment points, or change problems other
 *   than its refusal once priced without it, as pricing would then read them;
 * - (c) lists on a retired rules version whose move to the current one would keep such a Detachment today and, once
 *   pricing stops buying it, list it to choose again;
 * - (d) lists on a retained rules version (released or preview, not current), counted as (a) and (b) are.
 *
 * Battles and sealed entries freeze their lists and are not read. Prints counts only; it writes nothing and prints no list,
 * player or roster ID, nor a Detachment.
 *
 *   pnpm exec tsx scripts/measureUnofferedDetachments.ts [catalogue directory] <production copy>
 */
const { positionals } = parseArgs({ allowPositionals: true })
const [directoryArgument, copyArgument] = positionals.length > 1 ? positionals : ['catalogue-data', positionals[0]]
if (!copyArgument) throw new Error('Usage: measureUnofferedDetachments.ts [catalogue directory] <production copy>')
const directory = path.resolve(directoryArgument)
const { catalogue, rules } = loadSnapshot(directory)
const editions = catalogueEditionLoaders(
  directory,
  () => catalogue,
  () => rules,
)

const counts = new Map<string, number>()
const count = (label: string, by = 1) => counts.set(label, (counts.get(label) ?? 0) + by)

/** Why a book's offer leaves out a Detachment its catalogue options hold. */
function reasonFor(loaded: LoadedCatalogue, catalogueId: string, id: string) {
  const data = loaded.vsRoster
  if (vsDataWithoutDetachments(data, catalogueId)) return 'Titan army'
  const placed = vsDataBook(data, catalogueId)
  const vs = data?.detachments[id]
  const faction = vs && data ? vsRosterDefinitions(data).get('detachment', vs)?.data.faction : undefined
  if (!placed || !vs || !faction) return 'no record'
  if (placed.record.excludedDetachments?.includes(vs)) return 'excluded'
  return placed.own.has(faction) ? 'other' : "another faction's"
}

/** The stored Detachments, borrowed one included, that the catalogue prices and the offer leaves out. */
function unofferedIn(loaded: LoadedCatalogue, catalogueId: string, ids: readonly string[]) {
  const options = new Set((loaded.detachments.get(catalogueId)?.options ?? []).map((option) => option.id))
  const offered = new Set(offeredDetachments(loaded, catalogueId).map((option) => option.id))
  return ids.filter((id) => options.has(id) && !offered.has(id))
}

const enhancementsOf = (price: ReturnType<typeof calculateRosterPrice>) =>
  price?.units.reduce((sum, unit) => sum + (unit.enhancements?.length ?? 0), 0) ?? 0
const detachmentPointsOf = (price: ReturnType<typeof calculateRosterPrice>) =>
  price?.detachments.reduce((sum, detachment) => sum + (detachment.points ?? 0), 0) ?? 0
// The refusal itself, which the list keeps until the player removes the Detachment.
const REFUSALS = new Set(['takes no Detachment', 'cannot be taken by this army'])
const problemsOf = (price: ReturnType<typeof calculateRosterPrice>) =>
  new Set(price?.errors.filter((error) => !REFUSALS.has(error.message)).map((error) => `${error.entryId}:${error.message}`) ?? [])

/** (a) and (b), or (d), for a list read on its own rules version. */
function measureHeld(saved: SavedList, state: 'current' | 'retained', loaded: LoadedCatalogue) {
  const held = [...saved.detachmentIds, ...(saved.borrowedDetachmentId ? [saved.borrowedDetachmentId] : [])]
  const unoffered = unofferedIn(loaded, saved.catalogueId, held)
  if (!unoffered.length) return
  count(`${state}: lists holding an unoffered Detachment`)
  for (const reason of new Set(unoffered.map((id) => reasonFor(loaded, saved.catalogueId, id))))
    count(`${state}: lists holding an unoffered Detachment: ${reason}`)
  if (saved.borrowedDetachmentId && unoffered.includes(saved.borrowedDetachmentId))
    count(`${state}: lists borrowing an unoffered Detachment`)
  const kept = new Set(unoffered)
  const rulesOf = editions.rulesFor(saved.catalogueId)
  let before = null
  let after = null
  try {
    before = calculateRosterPrice(savedRosterPriceInput(saved), loaded, rulesOf)
    after = calculateRosterPrice(
      savedRosterPriceInput({
        ...saved,
        detachmentIds: saved.detachmentIds.filter((id) => !kept.has(id)),
        borrowedDetachmentId: saved.borrowedDetachmentId && kept.has(saved.borrowedDetachmentId) ? null : saved.borrowedDetachmentId,
      }),
      loaded,
      rulesOf,
    )
  } catch {
    count(`${state}: lists that could not be priced`)
    return
  }
  if (!before || !after) {
    count(`${state}: lists that could not be priced`)
    return
  }
  if (enhancementsOf(after) < enhancementsOf(before)) count(`${state}: would lose an Enhancement`)
  if (after.points !== before.points) count(`${state}: points change`)
  if (detachmentPointsOf(after) !== detachmentPointsOf(before)) count(`${state}: detachment points change`)
  const was = problemsOf(before)
  const is = problemsOf(after)
  if (was.size !== is.size || [...is].some((problem) => !was.has(problem))) count(`${state}: other problems change`)
}

for (const saved of await savedLists(path.resolve(copyArgument))) {
  if (saved.kind !== 'roster') {
    count(`not read (frozen): ${saved.kind}`)
    continue
  }
  const edition = catalogueEditionId(saved.catalogueId)
  const loaded = editions.catalogueFor(saved.catalogueId)
  if (!loaded) {
    count('lists on a book that does not load')
    continue
  }
  const status = edition ? loaded.edition?.status : undefined
  if (!edition) {
    count('lists: current')
    measureHeld(saved, 'current', loaded)
  } else if (status !== 'retired') {
    count('lists: retained')
    measureHeld(saved, 'retained', loaded)
  } else {
    count('lists: retired')
    // (c): the move reads each stored Detachment as the current book's, among the catalogue's options it prices today.
    const current = currentCatalogueFamilyId(saved.catalogueId)
    const target = editions.catalogueFor(current)
    if (!target) {
      count('retired: lists whose current book does not load')
      continue
    }
    const options = new Set((target.detachments.get(current)?.options ?? []).map((option) => option.id))
    const moved = [...saved.detachmentIds, ...(saved.borrowedDetachmentId ? [saved.borrowedDetachmentId] : [])].map((id) =>
      currentDetachmentOn(edition, id, options),
    )
    const unoffered = unofferedIn(target, current, moved)
    if (!unoffered.length) continue
    count('retired: lists whose move would newly re-pick a Detachment')
    for (const reason of new Set(unoffered.map((id) => reasonFor(target, current, id))))
      count(`retired: lists whose move would newly re-pick a Detachment: ${reason}`)
  }
}

console.log(JSON.stringify(Object.fromEntries([...counts].toSorted(([left], [right]) => left.localeCompare(right))), null, 2))
