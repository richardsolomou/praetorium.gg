import { cachedIn } from '../core/collections'
import type { LoadedCatalogue } from './catalogueIndex'
import type { UnitChoice } from '../core/unitChoices'
import { inBook, type vsMfmDetachment, vsMfmUnit } from './vsDataPoints'
import { type VsRosterData, vsRosterDefinitions } from './vsDataLegality'
import type { Definition, VsDataDefinitions } from '../core/vsDataConstruction'
import { priceVsUnit } from '../core/vsDataRoster'
import { pointsAt } from '../core/vsDataPoints'
import { mfmEnhancementPoints, mfmPrice, type MfmUnit } from './mfm'

const mfmUnits = new WeakMap<LoadedCatalogue, Map<string, MfmUnit | null>>()

/**
 * The price rows a datasheet is priced from in a list of `primaryCatalogueId` with `detachments`: VS Data's, in the field
 * manual's shape (`vsMfmUnit`), or null for a datasheet VS Data does not price, which keeps its catalogue's points.
 */
export const mfmUnitFor = (
  loaded: LoadedCatalogue,
  primaryCatalogueId: string,
  entryId: string,
  detachments: readonly string[] = [],
): MfmUnit | null =>
  cachedIn(mfmUnits, loaded, `${primaryCatalogueId}:${entryId}:${detachments.join(',')}`, () =>
    vsMfmUnit(loaded.vsPoints, primaryCatalogueId, entryId, detachments),
  )

type MfmDetachment = NonNullable<ReturnType<typeof vsMfmDetachment>>

/** A malformed catalogue choice must not make the whole roster impossible to price. */
export const choiceOptionsForPricing = (choice: { options?: UnitChoice['options'] }) => choice.options ?? []

function specialPoints(detachments: readonly MfmDetachment[], name: string) {
  const prices = [...new Set(detachments.flatMap((detachment) => mfmEnhancementPoints(detachment, name) ?? []))]
  return prices.length === 1 ? prices[0]! : null
}

type PricedPick = { choices: readonly UnitChoice[]; size: { models: number } }

/**
 * A datasheet's price as VS Data gives it, for a datasheet VS Data prices: the cost row for its size and copy in the
 * list, and the Enhancements and upgrades it takes. Null for a datasheet or size VS Data does not price. A catalogue pick
 * is read by its size alone, so the wargear it carries adds nothing: only a VS pick's does (`priceVsRoster`).
 *
 * The current rules version prices it by VS Data's one calculation (`currentVsUnitPoints`). An earlier one, and the
 * conversion of lists saved in one, read its VS Data prices in the field manual's shape until its lists convert, as
 * does a download that holds no VS Data definitions to calculate from.
 */
export function vsDataUnitPoints(
  loaded: LoadedCatalogue,
  primaryCatalogueId: string,
  entryId: string,
  detachmentIds: readonly string[],
  detachments: readonly MfmDetachment[],
  unit: PricedPick,
  copy: number,
): number | null {
  const request = { primaryCatalogueId, entryId, detachmentIds, detachments, unit, copy }
  if (!currentRules(loaded)) return indexedVsUnitPoints(loaded, request)
  const pick = currentVsPick(loaded, primaryCatalogueId, entryId)
  return pick && currentVsUnitPoints(pick, request)
}

type PriceRequest = {
  primaryCatalogueId: string
  entryId: string
  detachmentIds: readonly string[]
  detachments: readonly MfmDetachment[]
  unit: PricedPick
  copy: number
}

/** The current rules version's VS Data, which prices its catalogue picks by ID; none on an earlier one or a bare download. */
const currentRules = (loaded: LoadedCatalogue) => ((!loaded.edition || loaded.edition.default) && loaded.vsRoster) || null

/** A catalogue pick's VS Data unit on the current rules version, where VS Data prices its datasheet. */
type CurrentVsPick = { data: VsRosterData; definitions: VsDataDefinitions; unit: Definition<'unit'> }

function currentVsPick(loaded: LoadedCatalogue, catalogueId: string, entryId: string): CurrentVsPick | null {
  const data = currentRules(loaded)
  if (!data) return null
  const definitions = vsRosterDefinitions(data)
  const id = inBook(data.units, catalogueId, entryId)
  const unit = id ? definitions.get('unit', id) : undefined
  // The points index leaves out a datasheet VS Data cannot price by its size alone, which keeps its catalogue's points.
  return unit && inBook(loaded.vsPoints?.units, catalogueId, entryId) ? { data, definitions, unit } : null
}

/**
 * The VS Data Enhancement an option stands for in a list with `detachmentIds`, with its price: the record the frozen map
 * files the option as under the one list Detachment that files it, where VS Data settles both record and price. The map
 * can file one option under several Detachments that print its name, so only one filing says which record it is, as the
 * list reads it (`vsDataEnhancement` in `src/shared/pricing.ts`); any other keeps the price it lists, as the saved-pick
 * translator leaves a filed one VS Data can't price yet.
 */
function filedEnhancement({ data, definitions }: CurrentVsPick, detachmentIds: readonly string[], optionId: string) {
  const found = detachmentIds.flatMap((detachment) => {
    const vsDetachment = data.detachments[detachment]
    return (vsDetachment && data.enhancements[`${vsDetachment}/${optionId}`]) || []
  })
  const enhancement = found.length === 1 ? definitions.get('enhancement', found[0]!) : undefined
  const detachment = enhancement && definitions.get('detachment', enhancement.data.detachment)
  if (!enhancement || !detachment) return undefined
  const ref = { kind: 'enhancement' as const, faction: detachment.data.faction, detachment: detachment.id, enhancement: enhancement.id }
  const price = pointsAt(definitions.points, ref)
  return price.ok ? { id: enhancement.id, points: price.points } : undefined
}

/** The Enhancement and upgrade options a catalogue pick takes, each as many times as it takes it. */
const specialsOf = (unit: PricedPick) =>
  unit.choices
    .filter((choice) => /enhancement|upgrade/i.test(choice.name))
    .flatMap((choice) => choiceOptionsForPricing(choice).filter((option) => option.count > 0))

/**
 * A catalogue pick on the current rules version, read into VS Data IDs and priced by `priceVsUnit`, as a VS pick is: by
 * its size alone, so a size VS Data prices by its mix of models stays unpriced, and each Enhancement or upgrade by its
 * filed record (`filedEnhancement`). Any other keeps the price it is listed at.
 */
function currentVsUnitPoints(pick: CurrentVsPick, { primaryCatalogueId, detachmentIds, detachments, unit, copy }: PriceRequest) {
  const { data, definitions } = pick
  const specials = specialsOf(unit).map((option) => ({ option, enhancement: filedEnhancement(pick, detachmentIds, option.id)?.id }))
  const enhancements = specials.flatMap(({ option, enhancement }) =>
    enhancement ? Array.from({ length: option.count }, () => enhancement) : [],
  )
  const listed = specials
    .filter(({ enhancement }) => !enhancement)
    .reduce((total, { option }) => total + (specialPoints(detachments, option.name) ?? option.points) * option.count, 0)
  const priced = priceVsUnit(
    definitions,
    {
      faction: data.books[primaryCatalogueId.slice(primaryCatalogueId.indexOf('~') + 1)] ?? '',
      detachments: detachmentIds.flatMap((detachment) => data.detachments[detachment] ?? []),
    },
    { unit: pick.unit.id, models: unit.size.models, copy, enhancements, carried: [] },
  )
  return priced.unpriced.length ? null : priced.points + listed
}

/** `vsDataUnitPoints` from the rules version's VS Data prices in the field manual's shape (`vsMfmUnit`). */
function indexedVsUnitPoints(
  loaded: LoadedCatalogue,
  { primaryCatalogueId, entryId, detachmentIds, detachments, unit, copy }: PriceRequest,
) {
  const priced = vsMfmUnit(loaded.vsPoints, primaryCatalogueId, entryId, detachmentIds)
  const base = priced && mfmPrice(priced, unit.size.models, copy)
  if (!priced || base === null) return null
  const specials = specialsOf(unit).map((option) => ({
    name: option.name,
    points: (specialPoints(detachments, option.name) ?? option.points) * option.count,
  }))
  return base + specials.reduce((total, special) => total + special.points, 0)
}
