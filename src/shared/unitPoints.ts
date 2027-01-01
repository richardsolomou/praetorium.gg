import { cachedIn } from '../core/collections'
import { bareBookId } from '../core/bareBookId'
import type { LoadedCatalogue } from './catalogueIndex'
import { type UnitChoice, VS_ENHANCEMENT, VS_UPGRADE } from '../core/unitChoices'
import { inBook, type vsMfmDetachment, vsMfmUnit } from './vsDataPoints'
import { type VsRosterData, vsRosterDefinitions } from './vsDataLegality'
import type { Definition, VsDataDefinitions } from '../core/vsDataConstruction'
import { priceVsUnit } from '../core/vsDataRoster'
import { pointsAt } from '../core/vsDataPoints'
import { mfmEnhancementPoints, mfmPrice, type MfmUnit } from './mfm'

const mfmUnits = new WeakMap<LoadedCatalogue, Map<string, MfmUnit | null>>()

/** Null for a datasheet VS Data does not price, which keeps its catalogue's points. */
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
 * Null for a datasheet or size VS Data does not price; an earlier rules version, or a download with
 * no definitions, reads its prices in the field manual's shape (`indexedVsUnitPoints`).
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

/** None on an earlier rules version or a bare download. */
const currentRules = (loaded: LoadedCatalogue) => ((!loaded.edition || loaded.edition.default) && loaded.vsRoster) || null

type CurrentVsPick = { data: VsRosterData; definitions: VsDataDefinitions; unit: Definition<'unit'> }

function currentVsPick(loaded: LoadedCatalogue, catalogueId: string, entryId: string): CurrentVsPick | null {
  const data = currentRules(loaded)
  if (!data) return null
  const definitions = vsRosterDefinitions(data)
  const id = inBook(data.units, catalogueId, entryId)
  const unit = id ? definitions.get('unit', id) : undefined
  // The points index leaves out a datasheet VS Data cannot price by its size alone, which keeps its
  // catalogue's points.
  return unit && inBook(loaded.vsPoints?.units, catalogueId, entryId) ? { data, definitions, unit } : null
}

/**
 * The frozen map can file one option under several Detachments that print its name, so only a
 * single filing says which record it is; any other keeps the price it lists.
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

/** Each as many times as the pick takes it. */
const specialsOf = (unit: PricedPick) =>
  unit.choices
    .filter(({ key }) => key === VS_ENHANCEMENT || key === VS_UPGRADE)
    .flatMap((choice) => choiceOptionsForPricing(choice).filter((option) => option.count > 0))

/** Read by its size alone, so a size VS Data prices by its mix of models stays unpriced. */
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
      faction: data.books[bareBookId(primaryCatalogueId)] ?? '',
      detachments: detachmentIds.flatMap((detachment) => data.detachments[detachment] ?? []),
    },
    { unit: pick.unit.id, models: unit.size.models, copy, enhancements, carried: [] },
  )
  return priced.unpriced.length ? null : priced.points + listed
}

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
