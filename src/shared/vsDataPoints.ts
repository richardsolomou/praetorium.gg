import type { PointsCost, VsDataConstruction, VsDataDefinitions } from '../core/vsDataConstruction'
import { circumstance, costRowFor, freeDefaultWargear, pointsAt, sameName } from '../core/vsDataPoints'
import { modelLine } from './vsDataUnitLines'
import type { MfmUnit } from './mfm'

type Tier = {
  copies: { from: number; to?: number }
  costs: {
    models: number
    points: number
    composition?: string
    mix?: Readonly<Record<string, number>>
    /** The models a `mix` holds, as a datasheet's composition writes them: "3 × Wolf Guard Headtaker, 3 × Hunting Wolf". */
    mixNames?: string
  }[]
}

/**
 * A rules version's VS Data prices, by the BSData IDs its saved lists hold: each datasheet VS Data defines with the
 * cost rows of the unit it is (by `<book>/<ID>` where it is another unit in that book, null where VS Data cannot price
 * that unit, read through `inBook`), each
 * Detachment with its Detachment points and its Enhancements under their BSData names, and each book's faction, which
 * decides the cost row a unit fielded in another faction's army takes.
 */
export type VsPointsIndex = {
  books: Record<string, string>
  factions: Record<string, { name: string; parent?: string }>
  units: Record<string, { faction: string; tiers: Tier[]; wargear: { item: string; points: number; free?: number }[] } | null>
  detachments: Record<
    string,
    {
      faction: string
      name: string
      dp: number | null
      enhancements: { name: string; points: number; id: string }[]
      /** The VS Data ID of each of its Enhancement options, by BSData option ID; a download saved before them has none. */
      enhancementIds?: Record<string, string>
    }
  >
}

/** The frozen maps from BSData IDs to VS Data's (`catalogue/legacy-ids/`). */
export type VsDataIds = Record<'books' | 'detachments' | 'units' | 'enhancements', Readonly<Record<string, string>>> & {
  /** The BSData Enhancements whose VS Data record the base rules version retires, as `enhancements.json` files them under `retired`. */
  retiredEnhancements?: Readonly<Record<string, string>>
}

const priced = (points: PointsCost['points']) => (typeof points === 'number' ? points : null)

/**
 * The IDs a rules version's saved lists hold, each with the VS Data ID it reads as there: its own key first, then the
 * bare one. A datasheet one ID stands for in several factions is also held as `<book>/<ID>`, read through `inBook`.
 */
export function idsIn<T = string>(map: Readonly<Record<string, T>>, edition: string | null) {
  const read = new Map<string, T>()
  for (const [key, id] of Object.entries(map)) if (!key.includes('~')) read.set(key, id)
  const prefix = edition ? `${edition}~` : null
  if (prefix) for (const [key, id] of Object.entries(map)) if (key.startsWith(prefix)) read.set(key.slice(prefix.length), id)
  return read
}

/** The `entryId` a saved pick names a unit by that VS Data defines and no catalogue datasheet stands for. */
export const VS_ONLY_ENTRY = 'vs:'
export const isVsOnlyEntry = (entryId: string) => entryId.startsWith(VS_ONLY_ENTRY)

/**
 * A datasheet's entry in what is keyed as `idsIn` keys units, for a list of the book `catalogueId`: the book's own key
 * first. A book key held as null reads as none, never as the datasheet's unit in other books.
 */
export function inBook<T>(
  held: ReadonlyMap<string, T | null> | Readonly<Record<string, T | null>> | undefined,
  catalogueId: string,
  entryId: string,
): T | undefined {
  const get = (key: string) => (held instanceof Map ? held.get(key) : (held as Readonly<Record<string, T | null>> | undefined)?.[key])
  const scoped = get(bookKey(catalogueId, entryId))
  if (scoped !== undefined) return scoped ?? undefined
  const plain = get(entryId)
  // A book named with a rules version's prefix reads, last, the datasheets only that version's keys map (`retiredUnitKeys`).
  return (plain === undefined && catalogueId.includes('~') ? get(`${catalogueId}/${entryId}`) : plain) ?? undefined
}

/**
 * The units a list of a book named with another rules version's prefix (`<version>~<book>`) holds by a datasheet that
 * only that version's keys map (`<version>~<datasheet>`), none plainly or by book: each keyed as the list names the
 * book with the datasheet (`<version>~<book>/<datasheet>`), for every book of the unit's faction, which `inBook` reads
 * only where nothing else reads the datasheet. A list of the Adeptus Custodes saved under a retired version keeps its
 * Aquilon Custodians, a datasheet the current codex replaced. A unit `definitions` doesn't define or offers none is
 * left out.
 */
export function retiredUnitKeys(
  definitions: VsDataDefinitions,
  map: Readonly<Record<string, string>>,
  edition: string | null,
  books: Readonly<Record<string, string>>,
) {
  const held = new Set([...idsIn(map, edition).keys()].map(datasheetOf))
  const keys: (readonly [key: string, saved: string])[] = []
  for (const [key, saved] of Object.entries(map)) {
    const version = key.slice(0, Math.max(key.indexOf('~'), 0))
    const entryId = key.slice(version.length + 1)
    if (!version || version === edition || entryId.includes('/') || held.has(entryId)) continue
    const faction = vsUnitFaction(definitions, saved)
    if (faction)
      for (const [book, owner] of Object.entries(books)) if (owner === faction) keys.push([`${version}~${book}/${entryId}`, saved])
  }
  return keys
}

/**
 * The book a list of `catalogueId` reads a pick of its own book by: the pick's own `catalogueId` where it names that
 * book with a rules version's prefix, which reads every datasheet as the bare book does save the ones only that
 * version's keys map (`retiredUnitKeys`); the list's otherwise.
 */
export const pickBookOf = (catalogueId: string, own: string | undefined) =>
  own && own.slice(own.indexOf('~') + 1) === catalogueId.slice(catalogueId.indexOf('~') + 1) ? own : catalogueId

/** The key `idsIn` keys a datasheet's unit under for the book `catalogueId` alone, which `inBook` reads first. */
export const bookKey = (catalogueId: string, entryId: string) => `${catalogueId.slice(catalogueId.indexOf('~') + 1)}/${entryId}`

/** The book a book's own key (`bookKey`) names, or none for a bare datasheet ID. */
export const bookOfKey = (key: string) => (key.includes('/') ? key.slice(0, key.indexOf('/')) : undefined)

/** The datasheet ID a key of `idsIn`'s units names, without its book. */
export const datasheetOf = (key: string) => key.slice(key.indexOf('/') + 1)

/**
 * The price index of one rules version. `nameOf` names a BSData entry: an Enhancement option, so a Detachment's
 * Enhancements are priced under the names the builder shows, with the "(Upgrade)" mark the field manual gives an
 * upgrade; and a datasheet.
 */
export function vsPointsIndex(
  definitions: VsDataDefinitions,
  ids: VsDataIds,
  edition: string | null,
  nameOf: (id: string) => string | undefined,
): VsPointsIndex {
  const units: VsPointsIndex['units'] = {}
  const unitPrice = (entryId: string, saved: string) =>
    nameOf(datasheetOf(entryId)) ? vsUnitPrice(definitions, definitions.current(saved)) : null
  for (const [entryId, saved] of idsIn(ids.units, edition)) {
    const found = unitPrice(entryId, saved)
    if (found || entryId.includes('/')) units[entryId] = found
  }
  const books = Object.fromEntries(idsIn(ids.books, edition))
  for (const [key, saved] of retiredUnitKeys(definitions, ids.units, edition, books))
    units[key] = vsUnitPrice(definitions, definitions.current(saved))
  const enhancementIds = [...idsIn(ids.enhancements, edition)]
  const detachments: VsPointsIndex['detachments'] = {}
  for (const [optionId, id] of idsIn(ids.detachments, edition)) {
    const detachment = definitions.get('detachment', id)
    if (!detachment) continue
    const found = pointsAt(definitions.points, { kind: 'detachment', faction: detachment.data.faction, detachment: id })
    const owned = enhancementIds.flatMap(([key, enhancement]) => {
      const [owner, option] = key.split('/') as [string, string]
      return owner === id ? [[option, enhancement] as const] : []
    })
    const enhancements = owned.flatMap(([option, enhancement]) => {
      const points = pointsAt(definitions.points, { kind: 'enhancement', faction: detachment.data.faction, detachment: id, enhancement })
      const name = nameOf(option)
      if (!points.ok || !name) return []
      const upgrade = definitions.points.some((snapshot) =>
        snapshot.factions.some((faction) =>
          faction.detachments.some(
            (candidate) => candidate.id === id && candidate.enhancements.some((entry) => entry.id === enhancement && entry.upgrade),
          ),
        ),
      )
      return [{ name: upgrade && !/\(upgrade\)$/i.test(name) ? `${name} (Upgrade)` : name, points: points.points, id: enhancement }]
    })
    // Several BSData options can name one Enhancement; the builder looks it up by name, once.
    const named = [...new Map(enhancements.map((entry) => [entry.name, entry])).values()]
    detachments[optionId] = {
      faction: detachment.data.faction,
      name: detachment.name,
      dp: found.ok ? found.points : null,
      enhancements: named,
      enhancementIds: Object.fromEntries(owned),
    }
  }
  const factions = Object.fromEntries(
    definitions
      .all('faction')
      .map((faction) => [faction.id, { name: faction.name, ...(faction.data.parent ? { parent: faction.data.parent } : {}) }]),
  )
  return { books, factions, units, detachments }
}

/** The faction of the unit `saved` reads as now (`current`), where the release defines and offers it. */
function vsUnitFaction(definitions: VsDataDefinitions, saved: string) {
  const id = definitions.current(saved)
  return definitions.unavailable.has(id) ? undefined : definitions.get('unit', id)?.data.faction
}

/**
 * A current VS Data unit's price as the points index holds a datasheet's (`VsPointsIndex['units']`), by its own ID, as
 * a unit only VS Data defines (`vs:<unit>`) is held; null where the release prices it nowhere or its sizes need mixes no
 * row names.
 */
export function vsUnitPrice(definitions: VsDataDefinitions, id: string): VsPointsIndex['units'][string] {
  const unit = definitions.get('unit', id)
  if (!unit || definitions.unavailable.has(id)) return null
  const row = definitions.points
    .flatMap((snapshot) => snapshot.factions.find((faction) => faction.id === unit.data.faction)?.units ?? [])
    .find((candidate) => candidate.id === id)
  if (!row) return null
  // In the order VS Data writes the mix, as its composition reads.
  const mixNames = (mix: Readonly<Record<string, number>>) =>
    Object.entries(mix)
      .flatMap(([model, n]) => (n ? [modelLine(definitions.get('model', model)?.name ?? model, n)] : []))
      .join(', ')
  const tiers = row.tiers.map((tier) => ({
    copies: tier.copies,
    costs: tier.costs.flatMap((cost) => {
      const points = priced(cost.points)
      return points === null
        ? []
        : [
            {
              models: cost.models,
              points,
              ...(cost.composition ? { composition: cost.composition } : {}),
              ...(cost.mix ? { mix: cost.mix, mixNames: mixNames(cost.mix) } : {}),
            },
          ]
    }),
  }))
  const wargear = (row.wargear ?? []).flatMap((item) => {
    const points = priced(item.points)
    const free = freeDefaultWargear(definitions.points, id, item.item)
    return points === null ? [] : [{ item: definitions.get('wargear', item.item)?.name ?? item.item, points, ...(free ? { free } : {}) }]
  })
  // A size priced by a mix of models no `mix` names, which the field manual's shape cannot say, leaves the datasheet to
  // it; one whose rows give their mixes leaves only that size unpriced, for a pick read by its size alone.
  if (
    tiers.some((tier) =>
      tier.costs.some(
        (cost) =>
          !circumstance(cost.composition) &&
          tier.costs.some(
            (other) =>
              other !== cost &&
              other.models === cost.models &&
              !circumstance(other.composition) &&
              other.points !== cost.points &&
              !(cost.mix && other.mix),
          ),
      ),
    )
  )
    return null
  return { faction: unit.data.faction, tiers, wargear }
}

const rangeOf = ({ from, to }: Tier['copies']) => (to === undefined ? `[${from},)` : `[${from},${to}]`)

/**
 * A datasheet's VS Data prices in the field manual's shape, for a list of the book `catalogueId` with `detachments`:
 * at each size, the cost row `costRowFor` takes there. A size whose rows leave the price open is `unpriced`.
 */
export function vsMfmUnit(
  index: VsPointsIndex | undefined,
  catalogueId: string,
  entryId: string,
  detachments: readonly string[] = [],
): MfmUnit | null {
  const unit = inBook(index?.units, catalogueId, entryId)
  if (!index || !unit) return null
  const faction = index.books[catalogueId.slice(catalogueId.indexOf('~') + 1)]
  const parent = faction ? index.factions[faction]?.parent : undefined
  const armies = [faction, parent].flatMap((id) => (id ? [id.replaceAll('-', ' '), index.factions[id]?.name ?? id] : []))
  const context = { detachments: detachments.flatMap((id) => index.detachments[id]?.name ?? []), armies }
  return {
    name: entryId,
    pricing: unit.tiers.map((tier) => {
      const sizes = [...new Set(tier.costs.map((cost) => cost.models))].map((models) => {
        const rows = tier.costs.filter((cost) => cost.models === models)
        const row = rows.length === 1 ? rows[0] : costRowFor(rows, context)
        return { models, points: typeof row?.points === 'number' ? row.points : null }
      })
      const unpriced = sizes.flatMap(({ models, points }) => (points === null ? [models] : []))
      return {
        range: rangeOf(tier.copies),
        costs: sizes.flatMap(({ models, points }) => (points === null ? [] : [{ models, points }])),
        // A size its rows leave open stays in the table, so no count is charged between the sizes either side of it.
        ...(unpriced.length ? { unpriced } : {}),
      }
    }),
    wargear: unit.wargear,
  }
}

/**
 * A datasheet's VS Data cost rows as its page prints them, for a list of the book `catalogueId`: every size of every
 * copy tier, its `copies` as that tier's range, and a row for another army, a Detachment or an army it is taken into
 * labelled with VS Data's name for it, or for one mix of models with their names (`mix`). A unit only VS Data defines,
 * which the index holds no datasheet key for, passes its own price (`vsUnitPrice`).
 */
export function vsCostRows(
  index: VsPointsIndex | undefined,
  catalogueId: string,
  entryId: string,
  price: VsPointsIndex['units'][string] = inBook(index?.units, catalogueId, entryId) ?? null,
) {
  const unit = price
  if (!index || !unit) return null
  const armyOf = (name: string) =>
    Object.entries(index.factions).find(([id, faction]) => sameName(id.replaceAll('-', ' '), name) || sameName(faction.name, name))
  const own = index.books[catalogueId.slice(catalogueId.indexOf('~') + 1)]
  const owners = new Set([own, own ? index.factions[own]?.parent : undefined].filter(Boolean))
  // Only another army is a condition: the datasheet's own army's row is what its list pays.
  const army = (name: string) => {
    const found = armyOf(name)
    return found && owners.has(found[0]) ? null : (found?.[1].name ?? name)
  }
  const detachment = (name: string) => Object.values(index.detachments).find((entry) => sameName(entry.name, name))?.name ?? name
  const inArmy = (composition = '') => (composition.startsWith('in an army of ') ? composition.slice('in an army of '.length) : null)
  // Whether a row is what the datasheet's own list pays at its size: its own army's, or one naming no circumstance.
  const ownRow = (composition?: string) => {
    const named = inArmy(composition)
    return named ? army(named) === null : !circumstance(composition)
  }
  const labelled = (composition: string | undefined, siblings: readonly { composition?: string }[]) => {
    const inDetachment = /^in the (.+) Detachment$/.exec(composition ?? '')
    if (inDetachment) return { faction: null, detachment: detachment(inDetachment[1]!) }
    const named = inArmy(composition)
    if (named) return { faction: army(named), detachment: null }
    // A row for other armies is the one its own list pays where no row is its own army's, as for an Assassin.
    const allied = composition?.startsWith('as ') && siblings.some((other) => ownRow(other.composition))
    return { faction: null, detachment: null, ...(allied ? { allied: composition!.slice('as '.length) } : {}) }
  }
  const rows = unit.tiers.flatMap((tier) =>
    tier.costs.map((cost) => ({
      models: String(cost.models),
      cost: String(cost.points),
      keyword: null,
      ...labelled(
        cost.composition,
        tier.costs.filter((other) => other !== cost && other.models === cost.models),
      ),
      ...(cost.mixNames ? { mix: cost.mixNames } : {}),
      ...(tier.copies.from === 1 && tier.copies.to === undefined ? {} : { copies: rangeOf(tier.copies) }),
    })),
  )
  // Rows a release tells apart only by the models their composition names, which `vsPointsIndex` keeps one price of, print once.
  return [...new Map(rows.map((row) => [JSON.stringify(row), row])).values()]
}

/** A Detachment's VS Data points and Enhancements in the field manual's shape. */
export const vsMfmDetachment = (index: VsPointsIndex | undefined, detachmentId: string) => {
  const detachment = index?.detachments[detachmentId]
  return detachment && detachment.dp !== null ? { name: detachment.name, dp: detachment.dp, enhancements: detachment.enhancements } : null
}

/** Whether VS Data prices the datasheet differently in some Detachment, so a list price must be read in the list's. */
export const vsDetachmentPriced = (index: VsPointsIndex | undefined, catalogueId: string, entryId: string) =>
  Boolean(
    inBook(index?.units, catalogueId, entryId)?.tiers.some((tier) =>
      tier.costs.some((cost) => cost.composition && /^in the .+ Detachment$/.test(cost.composition)),
    ),
  )

/**
 * The official app data build a rules version's prices are copied from unchanged, read from its current update's points
 * snapshot; none where a field manual amends that build's points ("data build 995, rules site release 1.7"), so no app
 * export prints them. Read from the construction file, which a device's download carries too.
 */
export function pointsAppBuild(construction: Pick<VsDataConstruction, 'points'> | undefined): number | undefined {
  const source = construction?.points[0]?.source as { revision?: unknown } | undefined
  const build = typeof source?.revision === 'string' ? /^data build (\d+)$/.exec(source.revision)?.[1] : undefined
  return build ? Number(build) : undefined
}
