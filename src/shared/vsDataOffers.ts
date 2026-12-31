import { groupBy, remember, uniqueBy } from '../core/collections'
import { bareBookId } from '../core/bareBookId'
import type { LoadedCatalogue } from './catalogueIndex'
import type { Definition, VsDataDefinitions } from '../core/vsDataConstruction'
import type { TextFacts } from '../core/textFacts'
import { unitCostRows } from '../core/vsDataPoints'
import { ARMY_REFUSAL, vsDataBook, vsDataChecks, vsDataWithoutDetachments, vsRecordFactsOf } from './vsDataLegality'
import { abilityKey } from './vsDataAbilities'
import { inBook, isVsOnlyEntry } from './vsDataPoints'
import { compareText, plainDashes } from '../core/text'
import { unitNameKey } from '../core/name'
import type { VsCurrent } from './vsCurrent'
import { frozenDatasheetName } from './frozenNames'
import rawBookDatasheets from '../../catalogue/legacy-ids/book-datasheets.json' with { type: 'json' }

/**
 * The catalogue still decides every datasheet VS Data cannot place, so a saved or imported list
 * keeps a unit or Detachment VS Data refuses.
 */
type VsDataOffer = {
  /** Another faction's that no ally entry offers, or one the book's faction excludes. */
  refused: ReadonlySet<string>
  /** By the book an allied one is borrowed from, null for the army's own. */
  allies: ReadonlyMap<string, string | null>
  /** In the order the faction record lists its ally entries. */
  alliedOrder: ReadonlyMap<string, number>
  /**
   * Datasheets the catalogue borrows as allies that the record leaves out, which VS Data's checks
   * would leave to the catalogue; they are among `refused`.
   */
  unofferedAllies: ReadonlySet<string>
  units: ReadonlyMap<string, string>
  /** Another faction's, one the book's faction excludes, or one its release lacks. */
  refusedDetachments: ReadonlySet<string>
}

const offers = new WeakMap<LoadedCatalogue, Map<string, VsDataOffer | null>>()

/** Null where VS Data cannot place the book's lists, which leaves them all to the catalogue. */
export function vsDataOffer(loaded: LoadedCatalogue, catalogueId: string): VsDataOffer | null {
  const byBook = remember(offers, loaded, () => new Map<string, VsDataOffer | null>())
  if (!byBook.has(catalogueId)) byBook.set(catalogueId, offerOf(loaded, catalogueId))
  return byBook.get(catalogueId)!
}

function offerOf(loaded: LoadedCatalogue, catalogueId: string): VsDataOffer | null {
  const data = loaded.vsRoster
  const placed = vsDataBook(data, catalogueId)
  if (!data || !placed) return null
  const { definitions, record, own } = placed
  const excluded = new Set(record.excludedUnits ?? [])
  const allied = new Set((record.allies ?? []).flatMap((ally) => ally.units))
  const refused = new Set<string>()
  const allies = new Map<string, string | null>()
  const units = new Map<string, string>()
  const vsOnly = new Map(vsOnlyUnitsIn(loaded, catalogueId).map(({ entryId, unit }) => [entryId, vsUnitName(unit)]))
  for (const [entryId, name] of vsOnly) {
    const id = vsDataChecks(data, catalogueId, { entryId, name })
    const faction = id ? definitions.get('unit', id)?.data.faction : undefined
    if (!id || !faction) continue
    units.set(entryId, id)
    const ownUnit = own.has(faction) && !excluded.has(id)
    if (!ownUnit && !allied.has(id)) refused.add(entryId)
    else allies.set(entryId, own.has(faction) ? null : bookOf(loaded, faction))
  }
  // With no catalogue tree, no book borrows a datasheet the record's ally entries leave out.
  const unofferedAllies = new Set<string>()
  const alliedOrder = new Map<string, number>()
  for (const unit of (record.allies ?? []).flatMap((ally) => ally.units)) {
    const faction = definitions.get('unit', unit)?.data.faction
    const book = faction && !own.has(faction) ? bookOf(loaded, faction) : undefined
    if (book && !alliedOrder.has(book)) alliedOrder.set(book, alliedOrder.size)
  }
  const excludedDetachments = new Set(record.excludedDetachments ?? [])
  const refusedDetachments = new Set(
    (loaded.detachments.get(catalogueId)?.options ?? []).flatMap((option) => {
      const id = data.detachments[option.id]
      const faction = id && definitions.get('detachment', id)?.data.faction
      // A Detachment with no record is one that rules version's app build did not have, as a codex
      // one an MFM 1.4 list predates.
      if (!id || !faction) return [option.id]
      return excludedDetachments.has(id) || !own.has(faction) ? [option.id] : []
    }),
  )
  return { refused, allies, alliedOrder, unofferedAllies, units, refusedDetachments }
}

/** A Legends or Crucible unit is marked as the catalogue marks one. */
export const vsUnitName = (unit: Definition<'unit'>) =>
  unit.data.legends ? `${unit.name} [Legends]` : unit.data.crucible ? `${unit.name} [Crucible]` : unit.name

/**
 * Units the book offers come first by frozen entry ID (`unitsWithoutBooks`), then those no
 * datasheet stands for by `vs:` ID, then the Legends units the catalogue hid (`hiddenLegendsOf`);
 * none where VS Data cannot place the book.
 */
export function vsOnlyUnitsIn(loaded: LoadedCatalogue, catalogueId: string): readonly VsOnlyUnit[] {
  const byBook = remember(vsOnly, loaded, () => new Map<string, readonly VsOnlyUnit[]>())
  return remember(byBook, catalogueId, () => {
    const offered = [...unitsWithoutBooks(loaded, catalogueId), ...vsOnlyOf(loaded, catalogueId)]
    return [...offered, ...hiddenLegendsOf(loaded, catalogueId, new Set(offered.map(({ unit }) => unit.id)))]
  })
}

/**
 * Adds the Legends units VS Data defines but gives no points, as the Castellum Stronghold, which
 * only a reference prints since the builder never offers a unit it can't price.
 */
export function vsPageUnitsIn(loaded: LoadedCatalogue, catalogueId: string): readonly VsOnlyUnit[] {
  const byBook = remember(vsPages, loaded, () => new Map<string, readonly VsOnlyUnit[]>())
  return remember(byBook, catalogueId, () => [
    ...vsOnlyUnitsIn(loaded, catalogueId),
    ...unitsWithoutBooks(loaded, catalogueId, 'unpriced legends'),
  ])
}

/**
 * Frozen page IDs (`frozenBookPages`) keep the pages lists open by them, which records alone can't
 * place: Chaos Space Marines' own Rubric Marines reads as a unit Thousand Sons prints under its own
 * ID.
 */
export function vsReferenceUnitsIn(loaded: LoadedCatalogue, catalogueId: string): readonly VsOnlyUnit[] {
  const byBook = remember(vsReferenceUnits, loaded, () => new Map<string, readonly VsOnlyUnit[]>())
  return remember(byBook, catalogueId, () => {
    const own = ({ entryId, unit }: VsOnlyUnit) => Number(loaded.vsRoster?.units[entryId] === unit.id)
    const offered = vsPageUnitsIn(loaded, catalogueId).toSorted((left, right) => own(right) - own(left))
    const pages = new Set(frozenBookPages(catalogueId))
    const printed = new Set([
      ...uniqueBy(
        offered.filter(({ unit }) => printsPageIn(loaded, catalogueId, unit)),
        ({ unit }) => unit.id,
      ),
      ...offered.filter(({ entryId }) => pages.has(entryId)),
    ])
    return offered.filter((offer) => printed.has(offer))
  })
}

const vsReferenceUnits = new WeakMap<LoadedCatalogue, Map<string, readonly VsOnlyUnit[]>>()

const listedUnits = new WeakMap<LoadedCatalogue, Map<string, ReadonlyMap<string, string>>>()

/**
 * A book can offer one unit under two saved entry IDs, as Wolf Guard Headtakers; it is listed by
 * the datasheet whose page the book prints, then by the one named as the unit, then by the first.
 */
export function listedAsIn(loaded: LoadedCatalogue, catalogueId: string): ReadonlyMap<string, string> {
  const byBook = remember(listedUnits, loaded, () => new Map<string, ReadonlyMap<string, string>>())
  return remember(byBook, catalogueId, () => {
    const shared = [...groupBy(vsOnlyUnitsIn(loaded, catalogueId), ({ unit }) => unit.id).values()].filter((copies) => copies.length > 1)
    if (!shared.length) return new Map()
    const pages = new Set(vsReferenceUnitsIn(loaded, catalogueId).map(({ entryId }) => entryId))
    const rulesVersion = loaded.edition?.id ?? loaded.servedEdition?.id
    const named = ({ entryId, unit }: VsOnlyUnit) =>
      unitNameKey(frozenDatasheetName(rulesVersion, entryId) ?? '') === unitNameKey(vsUnitName(unit))
    const rank = (offer: VsOnlyUnit) => Number(pages.has(offer.entryId)) * 2 + Number(named(offer))
    return new Map(
      shared.flatMap((copies) => {
        const [listed, ...others] = copies.toSorted((left, right) => rank(right) - rank(left))
        return others.map(({ entryId }) => [entryId, listed!.entryId] as const)
      }),
    )
  })
}

const bookFactions = new WeakMap<LoadedCatalogue, Map<string, { faction: string; keyword: string }>>()

function bookFactionsOf(loaded: LoadedCatalogue) {
  return remember(
    bookFactions,
    loaded,
    () =>
      new Map(
        loaded.factions.flatMap(({ id }) => {
          const faction = loaded.vs?.saved.faction(id)
          const record = faction ? loaded.vs?.definitions.get('faction', faction) : undefined
          return faction && record ? [[id, { faction, keyword: armyFactionKey(record.name) }] as const] : []
        }),
      ),
  )
}

/**
 * A unit whose Faction keywords name several books' armies has a page in each book offering it, one
 * naming a single army in that book alone, and one naming none in its own faction's book, or every
 * book offering it where no book is its faction's.
 */
function printsPageIn(loaded: LoadedCatalogue, catalogueId: string, unit: Definition<'unit'>) {
  const books = bookFactionsOf(loaded)
  const book = books.get(catalogueId)
  const armies = new Set([...books.values()].map((each) => each.keyword))
  const named = new Set((unit.data.factionKeywords ?? []).map(armyFactionKey).filter((keyword) => armies.has(keyword)))
  if (named.size > 1) return true
  if (named.size === 1) return Boolean(book && named.has(book.keyword))
  return unit.data.faction === book?.faction || ![...books.values()].some((each) => each.faction === unit.data.faction)
}

/**
 * As the base rules version's catalogue offered them, held them unoffered (`unoffered`) and printed
 * pages for them, frozen when the BSData tree still built catalogues.
 */
const {
  books: bookDatasheets,
  unoffered: unofferedDatasheets,
  pages: bookPages,
} = rawBookDatasheets as {
  books: Record<string, readonly string[]>
  unoffered: Record<string, readonly string[]>
  pages: Record<string, readonly string[]>
}

const frozenBookPages = (catalogueId: string): readonly string[] => bookPages[bareBookId(catalogueId)] ?? []

/**
 * Each a list may name though VS Data reads none of them: offered, or held and named by a frozen
 * name, as a retired Tactical Squad.
 */
export const frozenBookDatasheets = (catalogueId: string): readonly string[] => {
  const book = bareBookId(catalogueId)
  return [...(bookDatasheets[book] ?? []), ...(unofferedDatasheets[book] ?? [])]
}

/**
 * The picker offers the entry IDs it always did where the frozen maps read them as units VS Data
 * defines and prices; `unpriced legends` reads the Legends units left out only for want of points.
 */
function unitsWithoutBooks(loaded: LoadedCatalogue, catalogueId: string, read: 'priced' | 'unpriced legends' = 'priced'): VsOnlyUnit[] {
  const data = loaded.vsRoster
  const placed = vsDataBook(data, catalogueId)
  if (!data || !placed) return []
  const { definitions, record, own } = placed
  const allied = new Set((record.allies ?? []).flatMap((ally) => ally.units))
  return (bookDatasheets[bareBookId(catalogueId)] ?? []).flatMap((entryId) => {
    const id = inBook(data.units, catalogueId, entryId)
    const unit = id ? definitions.get('unit', id) : undefined
    if (!unit || !(own.has(unit.data.faction) || allied.has(unit.id)) || !isBuildable(definitions, unit)) return []
    const priced = hasPoints(definitions, unit)
    const wanted = read === 'priced' ? priced : !priced && unit.data.legends
    return wanted ? [{ entryId, unit }] : []
  })
}

const isBuildable = (definitions: VsDataDefinitions, unit: Definition<'unit'>) =>
  !definitions.unavailable.has(unit.id) && definitions.modelsOf(unit.id).length > 0

const hasPoints = (definitions: VsDataDefinitions, unit: Definition<'unit'>) =>
  Boolean(unitCostRows(definitions.points, unit.data.faction, unit.id)?.length)

const isPriced = (definitions: VsDataDefinitions, unit: Definition<'unit'>) =>
  isBuildable(definitions, unit) && hasPoints(definitions, unit)

/**
 * As Space Marines' Land Raider Achilles, by frozen entry ID; VS Data's records decide them, so a
 * chapter's exclusion holds, and one the book already offers by another entry ID (`offered`) keeps
 * that one alone.
 */
function hiddenLegendsOf(loaded: LoadedCatalogue, catalogueId: string, offered: ReadonlySet<string>): VsOnlyUnit[] {
  const data = loaded.vsRoster
  const placed = vsDataBook(data, catalogueId)
  if (!data || !placed) return []
  const { definitions, record, own } = placed
  const excluded = new Set(record.excludedUnits ?? [])
  const hidden = (unofferedDatasheets[bareBookId(catalogueId)] ?? []).flatMap((entryId) => {
    const id = inBook(data.units, catalogueId, entryId)
    const unit = id ? definitions.get('unit', id) : undefined
    const wanted =
      unit?.data.legends &&
      unit.data.exact !== false &&
      own.has(unit.data.faction) &&
      !excluded.has(unit.id) &&
      !offered.has(unit.id) &&
      isPriced(definitions, unit)
    return wanted ? [{ entryId, unit }] : []
  })
  return uniqueBy(hidden, ({ unit }) => unit.id)
}

export function vsOnlyUnitOf(loaded: LoadedCatalogue, catalogueId: string, entryId: string) {
  return vsPageUnitsIn(loaded, catalogueId).find((candidate) => candidate.entryId === entryId)?.unit
}

type VsOnlyUnit = { entryId: string; unit: Definition<'unit'> }
const vsOnly = new WeakMap<LoadedCatalogue, Map<string, readonly VsOnlyUnit[]>>()
const vsPages = new WeakMap<LoadedCatalogue, Map<string, readonly VsOnlyUnit[]>>()

function vsOnlyOf(loaded: LoadedCatalogue, catalogueId: string): VsOnlyUnit[] {
  const data = loaded.vsRoster
  const placed = vsDataBook(data, catalogueId)
  if (!data || !placed) return []
  const { definitions, own, record } = placed
  // `vsRosterData` keys every ally, but one a datasheet of the book reads as is offered by that
  // datasheet.
  const scoped = `${bareBookId(catalogueId)}/`
  // `unitsWithoutBooks` already offers the book's frozen datasheets.
  const datasheets = bookDatasheets[bareBookId(catalogueId)] ?? []
  const read = new Set(datasheets.flatMap((entryId) => inBook(data.units, catalogueId, entryId) ?? []))
  const allied = new Set((record.allies ?? []).flatMap((ally) => ally.units).filter((unit) => !read.has(unit)))
  return Object.entries(data.units).flatMap(([key, id]) => {
    const entryId = key.startsWith(scoped) ? key.slice(scoped.length) : key
    const unit = isVsOnlyEntry(entryId) && id ? definitions.get('unit', id) : undefined
    const offered = unit && (key === entryId ? own.has(unit.data.faction) : allied.has(unit.id)) && isPriced(definitions, unit)
    return offered ? [{ entryId, unit }] : []
  })
}

function bookOf(loaded: LoadedCatalogue, faction: string) {
  const books = loaded.vsRoster?.books ?? {}
  const book = loaded.factions.find((candidate) => books[bareBookId(candidate.id)] === faction)
  return book?.name ?? loaded.vsRoster?.construction.definitions.faction?.[faction]?.name ?? faction
}

/** Undefined for one of the book's own, or one VS Data doesn't place. */
export function alliedSource(loaded: LoadedCatalogue, catalogueId: string, entryId: string) {
  return vsDataOffer(loaded, catalogueId)?.allies.get(entryId) ?? undefined
}

/**
 * Records and datasheets spell a keyword differently: TITANICUS TRAITORIS, thousand-sons, T’AU
 * EMPIRE.
 */
export const armyFactionKey = (keyword: string) => keyword.toUpperCase().replaceAll('-', ' ').replaceAll('’', "'")

const armyFactions = new WeakMap<LoadedCatalogue, Map<string, ReadonlySet<string> | null>>()

/**
 * Every Faction keyword the datasheets of its own factions print, as ADEPTUS ASTARTES and BLOOD
 * ANGELS for Blood Angels; null where VS Data places no book.
 */
export function vsArmyFactionKeywords(loaded: LoadedCatalogue, catalogueId: string): ReadonlySet<string> | null {
  const byBook = remember(armyFactions, loaded, () => new Map<string, ReadonlySet<string> | null>())
  return remember(byBook, catalogueId, () => {
    const placed = vsDataBook(loaded.vsRoster, catalogueId)
    return (
      placed &&
      new Set(
        placed.definitions
          .all('unit')
          .flatMap((unit) => (placed.own.has(unit.data.faction) ? (unit.data.factionKeywords ?? []).map(armyFactionKey) : [])),
      )
    )
  })
}

/**
 * Such a rule does nothing in the list, as Brood Brothers Auxilia's outside a GENESTEALER CULTS
 * army; one naming no Army Faction, or a book VS Data places nowhere, holds as it reads.
 */
export function outsideArmyFaction(loaded: LoadedCatalogue, catalogueId: string, facts: Pick<TextFacts, 'armyFaction'> | undefined) {
  const armyFaction = facts?.armyFaction
  if (!armyFaction) return false
  const held = vsArmyFactionKeywords(loaded, catalogueId)
  return Boolean(held && !held.has(armyFactionKey(armyFaction)))
}

/**
 * None the sheet already prints (`printed`), and none that is part of another rule it prints, as
 * Orks' War Cry is of Waaagh!.
 */
export function actingArmyRules(loaded: LoadedCatalogue, catalogueId: string, armyRules: readonly string[], printed: Iterable<string>) {
  const shown = new Set(printed)
  const acting = armyRules.filter((id) => !outsideArmyFaction(loaded, catalogueId, vsRecordFactsOf(loaded, `ability:${id}`)))
  const others = new Set([...shown, ...acting])
  return acting.filter((id) => !shown.has(id) && !partOfPrinted(loaded, id, others))
}

/**
 * As Orks' War Cry names Waaagh!, whose summary words it already: a sheet listing both would alert
 * the same moment twice.
 */
function partOfPrinted(loaded: LoadedCatalogue, id: string, printed: ReadonlySet<string>) {
  const parent = vsRecordFactsOf(loaded, `ability:${id}`)?.partOf
  return parent ? parent !== id && printed.has(parent) : legacyPartOfPrinted(loaded, id, printed)
}

function legacyPartOfPrinted(loaded: LoadedCatalogue, id: string, printed: ReadonlySet<string>) {
  const facts = vsRecordFactsOf(loaded, `ability:${id}`)
  const timings = facts?.reminder?.timings ?? []
  if (!timings.length) return false
  const names = loaded.vsRoster?.abilities?.names ?? {}
  return [...printed].some((record) => {
    if (record === id) return false
    const named = facts?.references?.some((reference) => abilityKey(reference) === abilityKey(names[record] ?? ''))
    const its = new Set((vsRecordFactsOf(loaded, `ability:${record}`)?.reminder?.timings ?? []).map((timing) => JSON.stringify(timing)))
    return named && timings.every((timing) => its.has(JSON.stringify(timing)))
  })
}

/**
 * A Titan army takes none, even one whose book VS Data cannot place; a current book lists its own
 * and its parent faction's, less those the faction excludes, and any other the catalogue's less
 * those VS Data refuses.
 */
export function offeredDetachments(loaded: LoadedCatalogue, catalogueId: string) {
  if (vsDataWithoutDetachments(loaded.vsRoster, catalogueId)) return []
  const offer = vsDataOffer(loaded, catalogueId)
  const recorded = loaded.vs && offer ? recordedDetachments(loaded, loaded.vs, catalogueId) : undefined
  if (recorded) return recorded
  return (loaded.detachments.get(catalogueId)?.options ?? []).filter((option) => !offer?.refusedDetachments.has(option.id))
}

/** A catalogue with no BSData books takes its Detachments from this (`vsOnlyBooks`). */
export function recordedDetachments(loaded: Pick<LoadedCatalogue, 'detachments'>, vs: VsCurrent, catalogueId: string) {
  // A record's spelling can differ, and pages, links, search and battles still find a Detachment by
  // the name lists were built with.
  const catalogue = new Map((loaded.detachments.get(catalogueId)?.options ?? []).map((option) => [option.id, option]))
  const faction = vs.saved.faction(catalogueId)
  const record = faction ? vs.definitions.get('faction', faction)?.data : undefined
  if (!faction || !record) return undefined
  const own = new Set([faction, record.parent])
  const excluded = new Set(record.excludedDetachments ?? [])
  return vs.definitions
    .all('detachment')
    .flatMap((detachment) => {
      if (!own.has(detachment.data.faction) || excluded.has(detachment.id)) return []
      const id = vs.saved.detachmentOption(catalogueId, detachment.id)
      if (!id) return []
      const listed = catalogue.get(id)
      const disposition = detachment.data.dispositions?.[0]
      return [
        {
          id,
          // VS Data writes Grav‑Assault Force with a non-breaking hyphen, which search, a copied
          // name and a link's name read as another word.
          name: listed?.name ?? plainDashes(detachment.name),
          disposition: disposition ? disposition.slice(disposition.lastIndexOf('.') + 1) : (listed?.disposition ?? null),
        },
      ]
    })
    .toSorted((left, right) => compareText(left.name, right.name))
}

const offeredIds = new WeakMap<LoadedCatalogue, Map<string, ReadonlySet<string>>>()

export function offeredDetachmentIds(loaded: LoadedCatalogue, catalogueId: string): ReadonlySet<string> {
  const byBook = remember(offeredIds, loaded, () => new Map<string, ReadonlySet<string>>())
  if (!byBook.has(catalogueId)) byBook.set(catalogueId, new Set(offeredDetachments(loaded, catalogueId).map((option) => option.id)))
  return byBook.get(catalogueId)!
}

/**
 * One of the list's Detachments can exclude a datasheet too, as Shadow Legion excludes a Daemon
 * Prince.
 */
export function vsDataRefused(loaded: LoadedCatalogue, catalogueId: string, detachmentIds: readonly string[]): ReadonlySet<string> {
  const offer = vsDataOffer(loaded, catalogueId)
  const data = loaded.vsRoster
  if (!offer || !data) return new Set()
  const definitions = vsDataBook(data, catalogueId)!.definitions
  const excluded = new Set(
    detachmentIds.flatMap((id) => {
      const vs = data.detachments[id]
      return (vs && definitions.get('detachment', vs)?.data.excludedUnits) || []
    }),
  )
  if (!excluded.size) return offer.refused
  return new Set([...offer.refused, ...[...offer.units].flatMap(([entryId, unit]) => (excluded.has(unit) ? [entryId] : []))])
}

/** For a list VS Data's checker cannot check whole, in the words that checker gives. */
export function vsDataRefusedUnits(
  loaded: LoadedCatalogue,
  list: { catalogueId: string; detachmentIds: readonly string[] },
  units: readonly { entryId: string; name: string }[],
) {
  const refused = vsDataRefused(loaded, list.catalogueId, list.detachmentIds)
  return units.flatMap((unit) =>
    refused.has(unit.entryId) ? [{ entryId: unit.entryId, entryName: unit.name, message: ARMY_REFUSAL }] : [],
  )
}

/**
 * For a list VS Data's checker checks whole, in its words: it leaves a datasheet the faction record
 * leaves out to the catalogue, which still borrows it.
 */
export function vsDataUnofferedAllies(loaded: LoadedCatalogue, catalogueId: string, units: readonly { entryId: string; name: string }[]) {
  const unoffered = vsDataOffer(loaded, catalogueId)?.unofferedAllies
  return units.flatMap((unit) =>
    unoffered?.has(unit.entryId) ? [{ entryId: unit.entryId, entryName: unit.name, message: ARMY_REFUSAL }] : [],
  )
}
