import rawDetachments from '../../catalogue/legacy-ids/detachments.json' with { type: 'json' }
import rawEnhancements from '../../catalogue/legacy-ids/enhancements.json' with { type: 'json' }
import type { CatalogueIndex } from '../../src/core/catalogue'
import { catalogueEditionId } from '../../src/core/catalogueEdition'
import { battleSizeSelection } from '../../src/core/evaluate'
import { legacyIdsSchema } from '../../src/core/legacyIds'
import { currentCatalogueFamilyId } from '../../src/core/retiredCatalogueIds'
import { loadoutPicks } from '../../src/core/rosterCopies'
import type { RosterPick, VsPick } from '../../src/core/roster'
import {
  type LoadoutConversions,
  loadoutConversionsSchema,
  ROSTER_CONVERSIONS_MAX,
  type RosterConversionRecord,
  rosterConversionsSchema,
} from '../../src/core/rosterConversions'
import { picksAfterSetupChange } from '../../src/core/rosterSetup'
import { type SavedPickTranslations, withVsLoadout } from '../../src/core/savedPicks'
import { hasWarlordToggle } from '../../src/core/unitChoices'
import { type UnitLoadout, unitLoadoutSchema } from '../../src/core/unitLoadouts'
import type { Counts, VsDataDefinitions } from '../../src/core/vsDataConstruction'
import type { AppDatabase } from '../../src/db/database'
import { callProduct } from '../../src/server/product/dispatch'
import type { LoadedCatalogue } from '../../src/shared/catalogueIndex'
import type { calculateRosterPrice, savedRosterPriceInput } from '../../src/shared/pricing'
import { rosterDetachments } from '../../src/shared/rosterDetachments'
import type { Selections } from '../../src/shared/vsDataSolver'
import { ids, listErrorsOf, translate } from './savedPickTranslation'
import { z } from 'zod'

type Price = NonNullable<ReturnType<typeof calculateRosterPrice>>
type PricedUnit = Price['units'][number]

export type StoredList = Parameters<typeof savedRosterPriceInput>[0]

/** A stored Enhancement option, by rules version and option ID, to the VS Data Enhancement it is. */
const vsEnhancementOf = new Map(
  Object.entries(legacyIdsSchema.parse(rawEnhancements).ids).map(([key, vsId]) => {
    const [detachment = '', option = ''] = key.split('/')
    return [`${catalogueEditionId(detachment) ?? ''}/${option}`, vsId]
  }),
)

const vsDetachmentIds = Object.entries(legacyIdsSchema.parse(rawDetachments).ids)
/** Each VS Data Detachment's IDs on the current rules version; a chapter's copy of one shares its ID. */
const currentDetachmentsOf = new Map<string, string[]>()
for (const [id, vsId] of vsDetachmentIds)
  if (!catalogueEditionId(id)) currentDetachmentsOf.set(vsId, [...(currentDetachmentsOf.get(vsId) ?? []), id])

/** The VS Data Detachment a current Detachment ID is, for the gate to show which chapter's copy a list moved to. */
export const vsDetachmentOf = (id: string) => vsDetachmentIds.find(([key]) => key === id)?.[1]

/**
 * A stored Detachment on a retired rules version, read as the one the current book offers that is the same VS Data
 * Detachment; one the map cannot place keeps its stored ID, for pricing to report. The map keys a retired ID under its own
 * rules version, another retired one, or bare, and may name a chapter's Detachment as the Space Marines one there, so every
 * key counts when its own version's places none the book offers.
 */
function currentDetachmentOn(edition: string, id: string, offered: ReadonlySet<string>) {
  const offeredOf = (vsIds: readonly string[]) =>
    new Set(vsIds.flatMap((vsId) => currentDetachmentsOf.get(vsId) ?? []).filter((key) => offered.has(key)))
  const own = vsDetachmentIds.find(([key]) => key === `${edition}~${id}`)?.[1]
  const fromOwn = offeredOf(own ? [own] : [])
  const current = fromOwn.size
    ? fromOwn
    : offeredOf(vsDetachmentIds.flatMap(([key, vsId]) => (key === id || key.endsWith(`~${id}`) ? [vsId] : [])))
  return current.size === 1 ? [...current][0]! : id
}

/**
 * A stored Enhancement whose option ID changed between rules versions, moved to the option the converted unit offers for
 * the same VS Data Enhancement; the rest stay as stored, for pricing to report.
 */
function bridgedEnhancements(pick: RosterPick, edition: string, unit: PricedUnit | undefined): RosterPick {
  if (!pick.choices || !unit) return pick
  const offered = new Map(
    unit.choices
      .filter((choice) => choice.kind === 'enhancement')
      .flatMap((choice) =>
        choice.options.flatMap((option) =>
          'vsDataId' in option && option.vsDataId ? [[option.vsDataId, { key: choice.key, id: option.id }] as const] : [],
        ),
      ),
  )
  let changed = false
  const choices = Object.fromEntries(
    Object.entries(pick.choices).map(([key, id]) => {
      const vsId = vsEnhancementOf.get(`${edition}/${id}`)
      const moved = vsId ? offered.get(vsId) : undefined
      if (!moved || (moved.key === key && moved.id === id)) return [key, id]
      changed = true
      return [moved.key, moved.id]
    }),
  )
  return changed ? { ...pick, choices } : pick
}

/** Each pick the current rules cannot field as converted, and whether its unit is gone or only a saved choice on it. */
function unavailablePicks(price: Price, picks: readonly RosterPick[]) {
  const built = new Set(price.units.map((unit) => unit.key))
  const changed = new Set(
    price.errors.flatMap((error) =>
      'unavailable' in error && Array.isArray(error.unavailable) ? error.unavailable.map((problem) => problem.pickIndex) : [],
    ),
  )
  return new Map(
    picks.flatMap((_pick, index): [number, 'unit-retired' | 'choice-retired'][] =>
      !built.has(index) ? [[index, 'unit-retired']] : changed.has(index) ? [[index, 'choice-retired']] : [],
    ),
  )
}

/**
 * The wargear a VS Data unit carries by wargear ID: a release may rename an item it keeps the ID of (Close combat weapon
 * to Ceramite Fists), which is no change to what the unit holds.
 */
function wargearIds(definitions: VsDataDefinitions, unit: string, models: Counts, selections: Selections) {
  const held = new Map<string, number>()
  const add = (id: string, n: number) => held.set(id, (held.get(id) ?? 0) + n)
  for (const model of definitions.modelsOf(unit))
    for (const [id, n] of Object.entries(model.data.wargear)) add(id, n * (models[model.id] ?? 0))
  for (const [id, n] of Object.entries(definitions.get('unit', unit)?.data.wargear ?? {})) add(id, n)
  for (const [option, chosen] of Object.entries(selections))
    for (const [id, n] of Object.entries(chosen)) {
      add(id, n)
      for (const [replaced, m] of Object.entries(definitions.get('roster-option', option)?.data.replaces ?? {})) add(replaced, -m * n)
    }
  return JSON.stringify([...held].filter(([, n]) => n !== 0).toSorted(([a], [b]) => a.localeCompare(b)))
}

/**
 * Whether an item the unit was built with is still one an option of the current datasheet offers, from the translator's
 * `changes` (each `<item> +<n>` the pick holds beyond the defaults, with the options that give it). An item the datasheet
 * no longer has at all, as a renamed weapon, leaves nothing to choose; an outcome without `changes` cannot tell, so counts.
 */
function stillOffered(detail: Record<string, unknown> | undefined) {
  const changes = detail?.changes as Record<string, readonly string[]> | undefined
  return !changes || Object.entries(changes).some(([change, options]) => / \+\d+$/.test(change) && options.length > 0)
}

export type DefaultCarry = {
  /** Each rules version's VS Data definitions, and the current version with its catalogue. */
  definitionsOf: (edition: string) => VsDataDefinitions | null
  base: { edition: string; index: CatalogueIndex }
  /** The retired rules version's catalogue the list is built in. */
  loaded: LoadedCatalogue
}

/**
 * A pick that stored no choice fields its rules version's default loadout, which the current rules may have changed. Where
 * the VS Data loadout it is read as gives other wargear on the current rules, it keeps the wargear it was built with when
 * the saved-pick translator matches that once, and VS Data's checker accepts it, on the current rules, its index then in
 * `carried`; otherwise, where something it held is still offered, its index is in `changed`, for the player to choose
 * again. `underChoices` are picks that stored a choice on such a unit.
 */
export function carriedDefaults(stored: StoredList, before: Price, { definitionsOf, base, loaded }: DefaultCarry) {
  const edition = catalogueEditionId(stored.catalogueId)!
  const old = definitionsOf(edition)
  const current = definitionsOf(base.edition)
  const picks = [...stored.picks]
  const changed: number[] = []
  const carried: number[] = []
  const underChoices: number[] = []
  if (!old || !current) return { picks, changed, carried, underChoices }
  const book = stored.catalogueId.slice(stored.catalogueId.indexOf('~') + 1)
  const keyed = (map: Record<string, string>, id: string) => map[`${edition}~${id}`] ?? map[id]
  const list = {
    base,
    loaded,
    catalogueId: stored.catalogueId,
    edition,
    roster: [
      ...[battleSizeSelection(loaded.index, stored.limit)].flatMap((selection) => (selection ? [selection] : [])),
      ...rosterDetachments(loaded, stored.catalogueId, stored.detachmentIds).selections,
    ],
    faction: keyed(ids.books, book) ?? '',
    detachments: stored.detachmentIds.flatMap((id) => keyed(ids.detachments, id) ?? []),
    loadout: false,
    listErrors: listErrorsOf(before.errors),
  }
  const battleSize = (definitions: VsDataDefinitions) =>
    definitions.all('battle-size').find((size) => size.data.points === stored.limit)?.id
  for (const priced of before.units) {
    const pick = stored.picks[priced.key]!
    const { vs: _vs, ...catalogued } = pick
    const reading: VsPick | undefined =
      pick.vs ?? translate({ ...list, definitions: old, battleSize: battleSize(old), pick: catalogued, priced }).vs
    const unit = reading && old.get('model', Object.keys(reading.models)[0] ?? '')?.data.unit
    if (!reading || !unit) continue
    const options = reading.options ?? {}
    if (wargearIds(old, unit, reading.models, options) === wargearIds(current, unit, reading.models, options)) continue
    if (Object.keys(pick.choices ?? {}).length || Object.keys(pick.spreads ?? {}).length) {
      underChoices.push(priced.key)
      continue
    }
    const held = translate({ ...list, definitions: current, battleSize: battleSize(current), pick: catalogued, priced })
    if (held.outcome === 'translated' && held.vs) {
      if (wargearIds(current, unit, held.vs.models, held.vs.options ?? {}) !== wargearIds(current, unit, reading.models, options)) {
        picks[priced.key] = { ...pick, vs: { ...reading, models: held.vs.models, options: held.vs.options } }
        carried.push(priced.key)
      }
    } else if (stillOffered(held.detail)) changed.push(priced.key)
  }
  return { picks, changed, carried, underChoices }
}

const warlordOf = (price: Price) => price.units.find((unit) => hasWarlordToggle(unit.toggles))

/**
 * Whether a record's per-unit point changes, with the movement of the picks kept as stored (which have no entry, and whose
 * units drop out of the total when retired), add up to the list's total change.
 */
export function unitPointsAddUp(record: RosterConversionRecord, before: Price, after: Price, unavailable: readonly number[]) {
  const pointsOf = (price: Price, index: number) => price.units.find((unit) => unit.key === index)?.points ?? 0
  const change =
    record.points.reduce((sum, unit) => sum + unit.after - unit.before, 0) +
    unavailable.reduce((sum, index) => sum + pointsOf(after, index) - pointsOf(before, index), 0)
  return change === record.pointsAfter - record.pointsBefore
}

/**
 * The Enhancements a unit held before the move and lost, each by the name the price gave it. An option with no name of its
 * own is priced under its ID, which is stored as no name: catalogue IDs are hex, so no real name equals one.
 */
export function lostEnhancementsOf(pick: number, before: PricedUnit | undefined, after: PricedUnit | undefined) {
  const kept = new Set(after?.enhancements ?? [])
  const optionIds = new Set(before?.choices.flatMap((choice) => choice.options.map((option) => option.id)) ?? [])
  return (before?.enhancements ?? []).filter((name) => !kept.has(name)).map((name) => ({ pick, ...(optionIds.has(name) ? {} : { name }) }))
}

/** A Detachment the list has to choose again, named as priced unless the price could name it only by one of its IDs. */
export const detachmentToRepick = (id: string, storedId: string, name: string | undefined) => ({
  id,
  ...(name && name !== id && name !== storedId ? { name } : {}),
})

/** The stored Warlord moved onto the current rules' own Warlord toggle when its key changed. */
function withWarlord(pick: RosterPick, before: PricedUnit | undefined, unit: PricedUnit | undefined): RosterPick {
  const stored = before?.toggles.find((candidate) => candidate.name === 'Warlord' && candidate.selected)
  const toggle = unit?.toggles.find((candidate) => candidate.name === 'Warlord')
  if (!stored || !toggle || toggle.key === stored.key) return pick
  const { [stored.key]: _stored, ...toggles } = pick.toggles ?? {}
  return { ...pick, toggles: { ...toggles, [toggle.key]: 1 } }
}

/**
 * One stored list on a retired rules version moved to the current one. It keeps its faction, Detachments, Warlord and
 * force disposition where the current rules still offer them, and any pick that ends unavailable keeps exactly what was
 * stored, so the player can see and choose again what the move could not carry. `price` prices a list on whichever rules
 * version its book ID names. `defaults` are `carriedDefaults`' for this list: the move starts from its picks, while the
 * record's before reads the list as stored.
 */
export function convertRetiredList<T extends StoredList>(
  stored: T,
  price: (list: StoredList) => Price | null,
  detachmentsOffered: (catalogueId: string) => readonly string[],
  defaults: { picks: readonly RosterPick[]; changed: readonly number[]; carried: readonly number[] } = {
    picks: stored.picks,
    changed: [],
    carried: [],
  },
) {
  const edition = catalogueEditionId(stored.catalogueId)
  if (!edition) throw new Error('Only a list on a retired rules version converts')
  const before = price(stored)
  if (!before) throw new Error('The retired rules version could not price this list')
  const catalogueId = currentCatalogueFamilyId(stored.catalogueId)
  const offered = new Set(detachmentsOffered(catalogueId))
  const detachmentIds = stored.detachmentIds.map((id) => currentDetachmentOn(edition, id, offered))
  const borrowedDetachmentId = stored.borrowedDetachmentId ? currentDetachmentOn(edition, stored.borrowedDetachmentId, offered) : null
  const beforeUnits = stored.picks.map((_pick, index) => before.units.find((unit) => unit.key === index))
  // The Detachments compare as the current ones they became, so a renamed ID does not strip the Enhancements under it.
  const moved = picksAfterSetupChange(defaults.picks, beforeUnits, { ...stored, detachmentIds }, { catalogueId, detachmentIds })
  const first = { ...stored, catalogueId, detachmentIds, borrowedDetachmentId, picks: moved }
  const firstPrice = price(first)
  if (!firstPrice) throw new Error('The current rules could not price the converted list')
  const warlordKey = warlordOf(before)?.key
  const bridged = moved.map((pick, index) => {
    const unit = firstPrice.units.find((candidate) => candidate.key === index)
    const kept = bridgedEnhancements(pick, edition, unit)
    return index === warlordKey ? withWarlord(kept, beforeUnits[index], unit) : kept
  })
  const bridgedPrice = price({ ...first, picks: bridged })!
  const unavailable = unavailablePicks(bridgedPrice, bridged)
  const picks = bridged.map((pick, index) => (unavailable.has(index) ? stored.picks[index]! : pick))
  const settled = { ...first, picks }
  const after = price(settled)!
  const disposition = stored.disposition && after.dispositions.includes(stored.disposition) ? stored.disposition : null
  const converted = { ...stored, ...settled, disposition }
  const final = disposition === stored.disposition ? after : price(converted)!

  const unitAfter = (index: number) => final.units.find((unit) => unit.key === index)
  const lostEnhancements = stored.picks.flatMap((_pick, index) => lostEnhancementsOf(index, beforeUnits[index], unitAfter(index)))
  const purchased = new Set(final.detachments.map((detachment) => detachment.id))
  const warlord = warlordOf(before)
  // A name the retired rules cannot give is left out rather than stood in for by an ID, which the notice would print;
  // the notice names such a unit from the list's current price instead.
  const named = (name: string | undefined) => (name ? { name } : {})
  // A unit the price could only name by its entry ID has no name to store.
  const unitNamed = (unit: PricedUnit | undefined) => named(unit && !unit.unnamed ? unit.name : undefined)
  const atPicks = (indices: readonly number[]) =>
    indices.flatMap((index) => (unavailable.has(index) ? [] : [{ pick: index, ...unitNamed(beforeUnits[index]) }]))
  const record: RosterConversionRecord = {
    pointsBefore: before.points,
    pointsAfter: final.points,
    dispositionBefore: stored.disposition,
    dispositionAfter: converted.disposition,
    repick: {
      units: [...unavailable.keys()].map((index) => ({ entryId: stored.picks[index]!.entryId, ...unitNamed(beforeUnits[index]) })),
      enhancements: lostEnhancements,
      wargear: atPicks(defaults.changed),
      detachments: [
        ...detachmentIds.flatMap((id, at) =>
          purchased.has(id)
            ? []
            : [
                detachmentToRepick(
                  id,
                  stored.detachmentIds[at]!,
                  before.detachments.find((detachment) => detachment.id === stored.detachmentIds[at])?.name,
                ),
              ],
        ),
        ...(borrowedDetachmentId && before.borrowedDetachment && !final.borrowedDetachment
          ? [detachmentToRepick(borrowedDetachmentId, stored.borrowedDetachmentId!, before.borrowedDetachment)]
          : []),
      ],
      warlord:
        warlord && !warlordOf(final)
          ? { pick: warlord.key, ...unitNamed(warlord), cause: unavailable.get(warlord.key) ?? 'not-eligible' }
          : null,
    },
    points: stored.picks.flatMap((_pick, index) => {
      const was = beforeUnits[index]
      const now = unitAfter(index)
      return was && now && !unavailable.has(index) && was.points !== now.points
        ? [{ pick: index, ...unitNamed(was), models: now.size.models, before: was.points, after: now.points }]
        : []
    }),
    carried: atPicks(defaults.carried),
  }
  return { list: converted, record, unavailable: [...unavailable.keys()] }
}

export type RosterConversions = z.input<typeof rosterConversionsSchema>

const sentSchema = z.object({ converted: z.number().int().min(0), skipped: z.number().int().min(0) })

/** Writes converted lists as the operator, 20 a transaction; a list saved since it was read is skipped and stays as it is. */
export async function sendRosterConversions(database: AppDatabase, conversions: RosterConversions) {
  const totals = { converted: 0, skipped: 0 }
  for (let offset = 0; offset < conversions.length; offset += ROSTER_CONVERSIONS_MAX) {
    const rows = rosterConversionsSchema.parse(conversions.slice(offset, offset + ROSTER_CONVERSIONS_MAX))
    // A one-off operator run: open tabs pick the converted lists up on their next read rather than live.
    const sent = sentSchema.parse(await callProduct(database, () => {}, 'convert_retired_rosters', [JSON.stringify(rows)]))
    totals.converted += sent.converted
    totals.skipped += sent.skipped
  }
  return totals
}

type MovedLoadout = Pick<UnitLoadout, 'catalogueId' | 'pick' | 'joined'>
const movedLoadoutSchema = unitLoadoutSchema.pick({ catalogueId: true, pick: true, joined: true }).strict()

/**
 * A saved unit loadout on a retired rules version moved to the current one as a list it is added to moves it
 * (`loadoutPicks`), so what it adds does not change: its book becomes its family's current one, its IDs move through the
 * maps, and a unit with VS Data wargear keeps the version it was chosen on. `translationOf`, for a loadout saved before the
 * copy the translations read, gives each unit the translation its owner is served as its own `vs`, as a converted list's
 * picks take theirs.
 */
export function convertedLoadout(loadout: MovedLoadout, translationOf?: SavedPickTranslations): MovedLoadout {
  const rulesVersion = catalogueEditionId(loadout.catalogueId)
  if (!rulesVersion) throw new Error('Only a loadout on a retired rules version converts')
  const served = translationOf ? withVsLoadout(loadout, rulesVersion, translationOf) : loadout
  const catalogueId = currentCatalogueFamilyId(loadout.catalogueId)
  const [pick, ...joined] = (loadoutPicks(served, catalogueId) ?? []).map(({ catalogueId: _book, ...moved }) => moved)
  return movedLoadoutSchema.parse({ catalogueId, pick, ...(loadout.joined ? { joined } : {}) })
}

/** Writes moved loadouts as the operator, 20 a transaction; a loadout changed since it was read is skipped and stays as it is. */
export async function sendLoadoutConversions(database: AppDatabase, conversions: LoadoutConversions) {
  const totals = { converted: 0, skipped: 0 }
  for (let offset = 0; offset < conversions.length; offset += ROSTER_CONVERSIONS_MAX) {
    const rows = loadoutConversionsSchema.parse(conversions.slice(offset, offset + ROSTER_CONVERSIONS_MAX))
    const sent = sentSchema.parse(await callProduct(database, () => {}, 'convert_retired_loadouts', [JSON.stringify(rows)]))
    totals.converted += sent.converted
    totals.skipped += sent.skipped
  }
  return totals
}
