import type { Selection } from '../core/roster'
import { cachedIn } from '../core/collections'
import type { NonMatchedPlayKind } from '../core/name'
import type { LoadedCatalogue } from './catalogueIndex'
import { mfmUnitFor } from './unitPoints'
import { vsDetachmentPriced } from './vsDataPoints'
import { vsDefinitionsOf, vsPickPrices, vsUnitIdOf } from './vsDataBuild'
import { vsArmyOf, vsFirstPickOf } from './vsDataPicks'
import type { VsLoaded } from './vsLoaded'
import { vsBuiltUnit } from '../core/vsDataBuild'

/**
 * Whether a book's datasheet is a Legends or Crucible copy, and which, as matched-play lists leave both out: by the current
 * rules version's VS Data record alone. Every surface reads it here, so the picker, its filters, the reference pages and VS
 * Data's checks agree, never by the suffix the community data names the datasheet with.
 */
export function nonMatchedPlayKindIn(loaded: VsLoaded, catalogueId: string, entryId: string): NonMatchedPlayKind | null {
  const record = vsUnitRecordOf(loaded, catalogueId, entryId)
  return record?.data.legends ? 'legends' : record?.data.crucible ? 'crucible' : null
}

const vsUnitRecordOf = (loaded: VsLoaded, catalogueId: string, entryId: string) => {
  const unit = loaded.vs?.saved.unit(catalogueId, entryId)
  return unit ? loaded.vs?.definitions.get('unit', unit) : undefined
}

export const isNonMatchedPlayIn = (loaded: VsLoaded, catalogueId: string, entryId: string) =>
  nonMatchedPlayKindIn(loaded, catalogueId, entryId) !== null

const listPriceCache = new WeakMap<LoadedCatalogue, Map<string, number | null>>()

/** `priceOf` outside any roster, which a book's datasheet pages and its lists without a battle size or detachment all show. */
export const listPriceOf = (loaded: LoadedCatalogue, catalogueId: string, entryId: string) =>
  cachedIn(listPriceCache, loaded, `${catalogueId}:${entryId}`, () => priceOf(loaded, catalogueId, entryId))

export const seedListPrice = (loaded: LoadedCatalogue, catalogueId: string, entryId: string, points: number | null) =>
  cachedIn(listPriceCache, loaded, `${catalogueId}:${entryId}`, () => points)

/** What the smallest legal version of one datasheet costs as the list's `copy`th of it, or null if it cannot be built. */
export const priceOf = (loaded: LoadedCatalogue, catalogueId: string, entryId: string, roster: readonly Selection[] = [], copy = 1) =>
  copyPrices(loaded, catalogueId, entryId, roster, [copy])?.[0] ?? null

const MAX_PRICED_COPY = 6
const pricedCopies = Array.from({ length: MAX_PRICED_COPY }, (_, index) => index + 1)
const bookPrices = new WeakMap<LoadedCatalogue, Map<string, ReturnType<typeof copyPrices>>>()

/**
 * What the datasheet costs in a roster, and its second and later copies' prices when its points table charges copies
 * differently.
 */
export function rosterPrices(loaded: LoadedCatalogue, catalogueId: string, entryId: string, detachments: readonly Selection[]) {
  const tiered = (mfmUnitFor(loaded, catalogueId, entryId)?.pricing.length ?? 0) >= 2
  const copies = tiered ? pricedCopies : [1]
  // The Detachments a list takes may price the pick VS Data fields for it apart from the book's price.
  const changesWithDetachment = detachments.length > 0 || vsDetachmentPriced(loaded.vsPoints, catalogueId, entryId)
  if (!changesWithDetachment && !tiered) return { points: listPriceOf(loaded, catalogueId, entryId), laterCopyPoints: undefined }
  const prices = changesWithDetachment
    ? copyPrices(loaded, catalogueId, entryId, detachments, copies)
    : cachedIn(bookPrices, loaded, JSON.stringify([catalogueId, entryId]), () => copyPrices(loaded, catalogueId, entryId, [], copies))
  return { points: prices?.[0] ?? null, laterCopyPoints: tiered ? prices?.slice(1) : undefined }
}

/** `priceOf` for each copy, by the VS pick the builder adds under the Detachments the roster holds (`vsFirstPrices`). */
function copyPrices(
  loaded: LoadedCatalogue,
  catalogueId: string,
  entryId: string,
  roster: readonly Selection[],
  copies: readonly number[],
) {
  return vsFirstPrices(loaded, catalogueId, entryId, detachmentIdsIn(loaded, catalogueId, roster), copies)
}

/**
 * For a datasheet the builder adds as a VS pick, what that first pick costs as each copy, priced by VS Data alone; none
 * for one VS Data fields no pick for, or where it leaves the pick unpriced.
 */
function vsFirstPrices(
  loaded: LoadedCatalogue,
  catalogueId: string,
  entryId: string,
  detachmentIds: readonly string[],
  copies: readonly number[],
) {
  const pick = vsFirstPickOf(loaded, { catalogueId, detachmentIds }, entryId)
  const definitions = pick && vsDefinitionsOf(loaded)
  const unit = definitions && vsUnitIdOf(loaded, catalogueId, entryId)
  if (!pick || !definitions || !unit) return null
  const vs = vsBuiltUnit(definitions, unit, pick, vsArmyOf(loaded, catalogueId))
  // Copies are counted across the list, so the nth copy's price is the nth of n alike.
  const units = Array.from({ length: Math.max(...copies) }, () => ({ entryId, vs }))
  const prices = vsPickPrices(loaded, { catalogueId, detachmentIds, limit: 0 }, units)
  const found = copies.map((copy) => prices.get(copy - 1))
  return found.every((price): price is number => price !== undefined) ? found : null
}

/** The Detachment options a list's roster selections hold. */
function detachmentIdsIn(loaded: LoadedCatalogue, catalogueId: string, roster: readonly Selection[]) {
  const options = new Set(loaded.detachments.get(catalogueId)?.options.map((option) => option.id))
  const found: string[] = []
  const walk = (selection: Selection) => {
    if (options.has(selection.id)) found.push(selection.id)
    selection.selections?.forEach(walk)
  }
  roster.forEach(walk)
  return found
}
