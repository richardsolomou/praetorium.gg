import type { PointsCost, VsDataConstruction, VsDataDefinitions } from '../core/vsDataConstruction'
import { circumstance, costRowFor, pointsAt, sameName } from '../core/vsDataPoints'
import { groupBy } from '../core/collections'
import { modelLine } from './vsDataUnitLines'
import type { MfmUnit } from './mfm'

type Tier = {
  copies: { from: number; to?: number }
  costs: {
    models: number
    points: number
    composition?: string
    mix?: Readonly<Record<string, number>>
    /** As a datasheet's composition writes them: "3 × Wolf Guard Headtaker, 3 × Hunting Wolf". */
    mixNames?: string
  }[]
}

/**
 * By the BSData IDs saved lists hold, a unit null where VS Data cannot price it, and each book's
 * faction deciding the cost row a unit fielded in another faction's army takes.
 */
export type VsPointsIndex = {
  books: Record<string, string>
  factions: Record<string, { name: string; parent?: string }>
  units: Record<string, { faction: string; tiers: Tier[] } | null>
  detachments: Record<
    string,
    {
      faction: string
      name: string
      dp: number | null
      enhancements: { name: string; points: number; id: string }[]
      /** By BSData option ID; a download saved before them has none. */
      enhancementIds?: Record<string, string>
    }
  >
}

/** Frozen from BSData IDs to VS Data's (`catalogue/legacy-ids/`). */
export type VsDataIds = Record<'books' | 'detachments' | 'units' | 'enhancements', Readonly<Record<string, string>>> & {
  /** As `enhancements.json` files them under `retired`. */
  retiredEnhancements?: Readonly<Record<string, string>>
}

const priced = (points: PointsCost['points']) => (typeof points === 'number' ? points : null)

/**
 * A rules version's own key wins over the bare one, and a datasheet one ID stands for in several
 * factions is also held as `<book>/<ID>`, read through `inBook`.
 */
export function idsIn<T = string>(map: Readonly<Record<string, T>>, edition: string | null) {
  const read = new Map<string, T>()
  for (const [key, id] of Object.entries(map)) if (!key.includes('~')) read.set(key, id)
  const prefix = edition ? `${edition}~` : null
  if (prefix) for (const [key, id] of Object.entries(map)) if (key.startsWith(prefix)) read.set(key.slice(prefix.length), id)
  return read
}

/** The prefix of an `entryId` for a unit VS Data defines and no catalogue datasheet stands for. */
export const VS_ONLY_ENTRY = 'vs:'
export const isVsOnlyEntry = (entryId: string) => entryId.startsWith(VS_ONLY_ENTRY)

/**
 * The book's own key comes first, and one held as null reads as none, never as the datasheet's unit
 * in other books.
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
  // A book named with a rules version's prefix reads, last, the datasheets only that version's keys
  // map (`retiredUnitKeys`).
  return (plain === undefined && catalogueId.includes('~') ? get(`${catalogueId}/${entryId}`) : plain) ?? undefined
}

/**
 * Keyed as such a list names the book with the datasheet (`<version>~<book>/<datasheet>`), so a
 * list saved under a retired version keeps a datasheet the current codex replaced, as Aquilon
 * Custodians.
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
 * The pick's own `catalogueId` where it names the list's book with a rules version's prefix, which
 * alone reads the datasheets only that version's keys map (`retiredUnitKeys`).
 */
export const pickBookOf = (catalogueId: string, own: string | undefined) =>
  own && own.slice(own.indexOf('~') + 1) === catalogueId.slice(catalogueId.indexOf('~') + 1) ? own : catalogueId

/** `inBook` reads this key first. */
export const bookKey = (catalogueId: string, entryId: string) => `${catalogueId.slice(catalogueId.indexOf('~') + 1)}/${entryId}`

/** None for a bare datasheet ID. */
export const bookOfKey = (key: string) => (key.includes('/') ? key.slice(0, key.indexOf('/')) : undefined)

export const datasheetOf = (key: string) => key.slice(key.indexOf('/') + 1)

/**
 * `nameOf` names a BSData entry, so a Detachment's Enhancements are priced under the names the
 * builder shows, with the field manual's "(Upgrade)" mark.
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
  const enhancementsOf = groupBy(
    [...idsIn(ids.enhancements, edition)].map(([key, id]) => {
      const [owner, option] = key.split('/') as [string, string]
      return { owner, option, id }
    }),
    ({ owner }) => owner,
  )
  const detachments: VsPointsIndex['detachments'] = {}
  for (const [optionId, id] of idsIn(ids.detachments, edition)) {
    const detachment = definitions.get('detachment', id)
    if (!detachment) continue
    const found = pointsAt(definitions.points, { kind: 'detachment', faction: detachment.data.faction, detachment: id })
    const owned = enhancementsOf.get(id) ?? []
    const enhancements = owned.flatMap(({ option, id: enhancement }) => {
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
      enhancementIds: Object.fromEntries(owned.map(({ option, id: enhancement }) => [option, enhancement])),
    }
  }
  const factions = Object.fromEntries(
    definitions
      .all('faction')
      .map((faction) => [faction.id, { name: faction.name, ...(faction.data.parent ? { parent: faction.data.parent } : {}) }]),
  )
  return { books, factions, units, detachments }
}

function vsUnitFaction(definitions: VsDataDefinitions, saved: string) {
  const id = definitions.current(saved)
  return definitions.unavailable.has(id) ? undefined : definitions.get('unit', id)?.data.faction
}

/** Null where the release prices it nowhere or its sizes need mixes no row names. */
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
  // The field manual's shape can't say a size priced by an unnamed mix of models, which leaves the
  // datasheet to it, while rows that give their mixes leave only that size unpriced.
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
  return { faction: unit.data.faction, tiers }
}

const rangeOf = ({ from, to }: Tier['copies']) => (to === undefined ? `[${from},)` : `[${from},${to}]`)

/**
 * Each size takes the cost row `costRowFor` picks for the list; one whose rows leave the price open
 * is `unpriced`.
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
        // A size its rows leave open stays in the table, so no count is charged between the sizes
        // either side of it.
        ...(unpriced.length ? { unpriced } : {}),
      }
    }),
  }
}

/**
 * A row for another army, a Detachment or a mix of models is labelled with its circumstance; a unit
 * only VS Data defines, which the index holds no key for, passes its own price (`vsUnitPrice`).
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
  // Its own army's row, or one naming no circumstance.
  const ownRow = (composition?: string) => {
    const named = inArmy(composition)
    return named ? army(named) === null : !circumstance(composition)
  }
  const labelled = (composition: string | undefined, siblings: readonly { composition?: string }[]) => {
    const inDetachment = /^in the (.+) Detachment$/.exec(composition ?? '')
    if (inDetachment) return { faction: null, detachment: detachment(inDetachment[1]!) }
    const named = inArmy(composition)
    if (named) return { faction: army(named), detachment: null }
    // A row for other armies is the one its own list pays where no row is its own army's, as for an
    // Assassin.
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
  // Rows told apart only by the models their composition names, which `vsPointsIndex` keeps one
  // price of, print once.
  return [...new Map(rows.map((row) => [JSON.stringify(row), row])).values()]
}

export const vsMfmDetachment = (index: VsPointsIndex | undefined, detachmentId: string) => {
  const detachment = index?.detachments[detachmentId]
  return detachment && detachment.dp !== null ? { name: detachment.name, dp: detachment.dp, enhancements: detachment.enhancements } : null
}

export const vsDetachmentPriced = (index: VsPointsIndex | undefined, catalogueId: string, entryId: string) =>
  Boolean(
    inBook(index?.units, catalogueId, entryId)?.tiers.some((tier) =>
      tier.costs.some((cost) => cost.composition && /^in the .+ Detachment$/.test(cost.composition)),
    ),
  )

/**
 * None where a field manual amends the build's points ("data build 995, rules site release 1.7"),
 * so no app export prints them.
 */
export function pointsAppBuild(construction: Pick<VsDataConstruction, 'points'> | undefined): number | undefined {
  const source = construction?.points[0]?.source as { revision?: unknown } | undefined
  const build = typeof source?.revision === 'string' ? /^data build (\d+)$/.exec(source.revision)?.[1] : undefined
  return build ? Number(build) : undefined
}
