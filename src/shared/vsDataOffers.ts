import { groupBy, remember, uniqueBy } from '../core/collections'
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
 * What a book's lists may take under its rules version's VS Data release, as the app has it. The catalogue still
 * decides every datasheet VS Data cannot place, and holds what a saved or imported list names, so a list keeps a unit or
 * Detachment VS Data refuses.
 */
type VsDataOffer = {
  /** The book's datasheets VS Data refuses its lists: another faction's that no ally entry offers, or one it excludes. */
  refused: ReadonlySet<string>
  /** Each datasheet VS Data places, with the book an allied one is borrowed from, or null for the army's own. */
  allies: ReadonlyMap<string, string | null>
  /** Each allied book's place in the order the faction record lists them, as its ally entries alone decide the allies. */
  alliedOrder: ReadonlyMap<string, number>
  /**
   * The datasheets the catalogue borrows as allies that the record's ally entries leave out, which VS Data's checks would
   * leave to the catalogue; they are among `refused`.
   */
  unofferedAllies: ReadonlySet<string>
  /** The VS Data unit each datasheet VS Data checks is read as. */
  units: ReadonlyMap<string, string>
  /** The book's Detachments VS Data refuses its lists: another faction's, one it excludes, or one its release lacks. */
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
  // The record's ally entries are the whole of what the current rules version allies; with no catalogue tree, no book
  // borrows a datasheet they leave out.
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
      // One the release has no record of is one that rules version's app build did not have, as a codex Detachment an
      // MFM 1.4 list predates.
      if (!id || !faction) return [option.id]
      return excludedDetachments.has(id) || !own.has(faction) ? [option.id] : []
    }),
  )
  return { refused, allies, alliedOrder, unofferedAllies, units, refusedDetachments }
}

/** A VS Data unit's name as a list shows it, a Warhammer Legends or Crucible unit's marked as the catalogue marks one. */
export const vsUnitName = (unit: Definition<'unit'>) =>
  unit.data.legends ? `${unit.name} [Legends]` : unit.data.crucible ? `${unit.name} [Crucible]` : unit.name

/**
 * The units VS Data defines and prices for a book's own faction that no catalogue datasheet stands for, and the allies
 * its faction record names that none of the book's datasheets reads as, each by the `vs:` entry
 * ID a list holds it by; none where VS Data cannot place the book. No catalogue holds a datasheet for any unit, so every
 * unit the book offers comes first, by its frozen entry ID (`unitsWithoutBooks`), and the Legends units that catalogue hid
 * come last, by theirs (`hiddenLegendsOf`).
 */
export function vsOnlyUnitsIn(loaded: LoadedCatalogue, catalogueId: string): readonly VsOnlyUnit[] {
  const byBook = remember(vsOnly, loaded, () => new Map<string, readonly VsOnlyUnit[]>())
  return remember(byBook, catalogueId, () => {
    const offered = [...unitsWithoutBooks(loaded, catalogueId), ...vsOnlyOf(loaded, catalogueId)]
    return [...offered, ...hiddenLegendsOf(loaded, catalogueId, new Set(offered.map(({ unit }) => unit.id)))]
  })
}

/**
 * The units a book's reference pages print where the catalogue holds no BSData books: those it offers (`vsOnlyUnitsIn`),
 * and each Legends unit the book offered that VS Data defines but gives no points, such as the Castellum Stronghold, which
 * the tree printed a page for. Only its reference reads them; the builder never offers a unit VS Data can't price.
 */
export function vsPageUnitsIn(loaded: LoadedCatalogue, catalogueId: string): readonly VsOnlyUnit[] {
  const byBook = remember(vsPages, loaded, () => new Map<string, readonly VsOnlyUnit[]>())
  return remember(byBook, catalogueId, () => [
    ...vsOnlyUnitsIn(loaded, catalogueId),
    ...unitsWithoutBooks(loaded, catalogueId, 'unpriced legends'),
  ])
}

/**
 * The units a book prints reference pages for where the catalogue holds no BSData books, as the compiled catalogue and
 * search both list them: each unit it offers (`vsOnlyUnitsIn`) whose page is the book's (`printsPageIn`), once, and each
 * it offers by an entry ID the base rules version's tree printed a page for in the book (`frozenBookPages`), so a list
 * keeps the page it opened by that ID. VS Data's records can't place those alone: Chaos Space Marines' own Rubric Marines
 * reads as a unit Thousand Sons prints under its own ID, and Black Templars' second Emperor's Champion datasheet as the
 * unit its first prints. A unit placed once prints under the ID the frozen map reads as the unit in every book, as a
 * Ministorum Priest's own, rather than one it reads so only in this book, as another army's copy of it.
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
 * The entry ID a book's picker lists a unit by, for each other entry ID the book offers the same VS Data unit under, as
 * Space Wolves hold Wolf Guard Headtakers by two frozen datasheets. Saved lists and links hold either, so both stay offered;
 * the unit has one row, and its copies count together. It is listed by the datasheet whose page the book prints, then by
 * the one named as the unit, as Black Templars' Emperor's Champion rather than its "(Anointed)" copy, then by the first.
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

/** The VS Data faction of each book, and the Faction keyword its army is named by, as a unit's records spell it. */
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
 * Whether a unit a book offers has its page there, as a catalogue tree files one (`isReferenceDatasheet`): where its
 * Faction keywords name two or more books' armies, as a Deathwatch unit's ADEPTUS ASTARTES and DEATHWATCH, in each book
 * offering it; where they name one, in that army's book alone; where they name none, in its own faction's book, and in
 * each book offering it where no book is its faction's, as an Unaligned Forces fortification's.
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
 * Each book's datasheet entry IDs as the base rules version's catalogue offered them, held them without offering them
 * (`unoffered`, of which `hiddenLegendsOf` offers the Legends units VS Data has) and printed pages for, frozen when the
 * BSData tree still built catalogues.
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

/** A book's datasheet entry IDs, frozen, that the base rules version's tree printed a reference page for in it. */
const frozenBookPages = (catalogueId: string): readonly string[] => bookPages[catalogueId.slice(catalogueId.indexOf('~') + 1)] ?? []

/**
 * A book's datasheet entry IDs, frozen, that a list may name though VS Data reads none of them: each the base rules
 * version's catalogue offered, and each other one it held that a frozen name names, as a retired Tactical Squad.
 */
export const frozenBookDatasheets = (catalogueId: string): readonly string[] => {
  const book = catalogueId.slice(catalogueId.indexOf('~') + 1)
  return [...(bookDatasheets[book] ?? []), ...(unofferedDatasheets[book] ?? [])]
}

/**
 * A book's units for a catalogue that holds no BSData books: each datasheet the book offered, by the entry ID saved lists
 * hold it by, where the frozen maps read it as a unit VS Data defines, offers the book's faction and prices, so the picker
 * offers the IDs it always did, allies included; a datasheet VS Data doesn't read stays out. Read for `unpriced legends`,
 * the Legends units of those it leaves out only for want of points, which its reference alone prints (`vsPageUnitsIn`).
 */
function unitsWithoutBooks(loaded: LoadedCatalogue, catalogueId: string, read: 'priced' | 'unpriced legends' = 'priced'): VsOnlyUnit[] {
  const data = loaded.vsRoster
  const placed = vsDataBook(data, catalogueId)
  if (!data || !placed) return []
  const { definitions, record, own } = placed
  // A book's allies are offered beside its own units, as the catalogue offered them, and marked allied as ever.
  const allied = new Set((record.allies ?? []).flatMap((ally) => ally.units))
  return (bookDatasheets[catalogueId.slice(catalogueId.indexOf('~') + 1)] ?? []).flatMap((entryId) => {
    const id = inBook(data.units, catalogueId, entryId)
    const unit = id ? definitions.get('unit', id) : undefined
    const placedHere =
      unit &&
      (own.has(unit.data.faction) || allied.has(unit.id)) &&
      !definitions.unavailable.has(unit.id) &&
      definitions.modelsOf(unit.id).length
    if (!placedHere) return []
    const priced = Boolean(unitCostRows(definitions.points, unit.data.faction, unit.id)?.length)
    const wanted = read === 'priced' ? priced : !priced && unit.data.legends
    return wanted ? [{ entryId, unit }] : []
  })
}

/** Whether a release holds a unit available, fields models for it and prices it, so a list can take it. */
const isPriced = (definitions: VsDataDefinitions, unit: Definition<'unit'>) =>
  !definitions.unavailable.has(unit.id) &&
  definitions.modelsOf(unit.id).length > 0 &&
  Boolean(unitCostRows(definitions.points, unit.data.faction, unit.id)?.length)

/**
 * The Legends units of a book's own faction that the base rules version's catalogue held but hid from its picker, as Space
 * Marines' Land Raider Achilles: each VS Data holds available, prices and doesn't mark inexact, by the frozen entry ID saved
 * lists hold it by. VS Data's records decide them, so one a chapter excludes stays out of its book, as Chaplain Cassius
 * does of every book but Ultramarines', and one a later release defines or drops follows it. A unit the book offers by
 * another entry ID (`offered`) keeps that one alone, as Captain on Bike [Legends] does its `vs:` one.
 */
function hiddenLegendsOf(loaded: LoadedCatalogue, catalogueId: string, offered: ReadonlySet<string>): VsOnlyUnit[] {
  const data = loaded.vsRoster
  const placed = vsDataBook(data, catalogueId)
  if (!data || !placed) return []
  const { definitions, record, own } = placed
  const excluded = new Set(record.excludedUnits ?? [])
  const hidden = (unofferedDatasheets[catalogueId.slice(catalogueId.indexOf('~') + 1)] ?? []).flatMap((entryId) => {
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

/** The unit only VS Data defines that a `vs:` entry ID names in a book, or that a page only its reference prints stands for. */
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
  // An ally the faction record names that none of the book's datasheets reads as is offered
  // under its own ID in the book, as `vsRosterData` keys every ally; one a datasheet reads as is offered by that datasheet.
  const scoped = `${catalogueId.slice(catalogueId.indexOf('~') + 1)}/`
  // The book's datasheets are its frozen ones, which `unitsWithoutBooks` already offers.
  const datasheets = bookDatasheets[catalogueId.slice(catalogueId.indexOf('~') + 1)] ?? []
  const read = new Set(datasheets.flatMap((entryId) => inBook(data.units, catalogueId, entryId) ?? []))
  const allied = new Set((record.allies ?? []).flatMap((ally) => ally.units).filter((unit) => !read.has(unit)))
  return Object.entries(data.units).flatMap(([key, id]) => {
    const entryId = key.startsWith(scoped) ? key.slice(scoped.length) : key
    const unit = isVsOnlyEntry(entryId) && id ? definitions.get('unit', id) : undefined
    // The faction's own unit a datasheet of the book reads as is offered by that datasheet too, though a list may hold its ID.
    const offered =
      unit && (key === entryId ? own.has(unit.data.faction) && !read.has(unit.id) : allied.has(unit.id)) && isPriced(definitions, unit)
    return offered ? [{ entryId, unit }] : []
  })
}

/** The name of the book whose lists are a VS Data faction's, which names an allied datasheet's source. */
function bookOf(loaded: LoadedCatalogue, faction: string) {
  const books = loaded.vsRoster?.books ?? {}
  const book = loaded.factions.find((candidate) => books[candidate.id.slice(candidate.id.indexOf('~') + 1)] === faction)
  return book?.name ?? loaded.vsRoster?.construction.definitions.faction?.[faction]?.name ?? faction
}

/**
 * The book an allied datasheet of a book's list is borrowed from, or undefined for one of its own: allied where VS Data
 * files it under another faction, and named by the book of that faction; one VS Data doesn't place has none.
 */
export function alliedSource(loaded: LoadedCatalogue, catalogueId: string, entryId: string) {
  return vsDataOffer(loaded, catalogueId)?.allies.get(entryId) ?? undefined
}

/** A Faction keyword as records and datasheets spell it alike: TITANICUS TRAITORIS, thousand-sons, T’AU EMPIRE. */
export const armyFactionKey = (keyword: string) => keyword.toUpperCase().replaceAll('-', ' ').replaceAll('’', "'")

const armyFactions = new WeakMap<LoadedCatalogue, Map<string, ReadonlySet<string> | null>>()

/**
 * The Faction keywords a book's list can hold as its Army Faction (`armyFactionKey`): every one the datasheets of its own
 * factions print, as ADEPTUS ASTARTES and BLOOD ANGELS for Blood Angels, and TITANICUS TRAITORIS alone for Titanicus
 * Traitoris. Null where VS Data places no book.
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
 * Whether a rule's VS Data facts hold it under an Army Faction a book's list cannot hold (`vsArmyFactionKeywords`), as
 * Brood Brothers Auxilia's rule holds only in a GENESTEALER CULTS army: the rule then does nothing in that list. A rule
 * naming no Army Faction, or a book VS Data places nowhere, holds as it reads.
 */
export function outsideArmyFaction(loaded: LoadedCatalogue, catalogueId: string, facts: Pick<TextFacts, 'armyFaction'> | undefined) {
  const armyFaction = facts?.armyFaction
  if (!armyFaction) return false
  const held = vsArmyFactionKeywords(loaded, catalogueId)
  return Boolean(held && !held.has(armyFactionKey(armyFaction)))
}

/**
 * The army rules a datasheet prints (`armyRules`, vs-data#359) that act in a book's list, for its BSData-backed and its
 * VS-only sheet alike: none held under another Army Faction (`outsideArmyFaction`), as Code Chivalric on an Armiger in an
 * Adepta Sororitas list, none the sheet already prints (`printed`, by VS Data record), and none that is part of another
 * rule it prints or of another of these, as Orks' War Cry is of Waaagh!.
 */
export function actingArmyRules(loaded: LoadedCatalogue, catalogueId: string, armyRules: readonly string[], printed: Iterable<string>) {
  const shown = new Set(printed)
  const acting = armyRules.filter((id) => !outsideArmyFaction(loaded, catalogueId, vsRecordFactsOf(loaded, `ability:${id}`)))
  const others = new Set([...shown, ...acting])
  return acting.filter((id) => !shown.has(id) && !partOfPrinted(loaded, id, others))
}

/**
 * Whether a rule's VS Data facts name another of the `printed` records and remind only when that record does, as Orks'
 * War Cry names Waaagh!, whose summary words it already: a sheet listing both would alert the same moment twice.
 */
function partOfPrinted(loaded: LoadedCatalogue, id: string, printed: ReadonlySet<string>) {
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
 * The Detachments a book's lists may take, and none for a Titan army, even one whose book VS Data cannot otherwise
 * place, as Titanicus Traitoris's. A current book whose lists VS Data places lists its own and its parent faction's
 * Detachments from the release's records, less those the faction excludes, each by the option ID its lists store with
 * the record's first force disposition, sorted by name as the catalogue sorts its own. Any other book, as one on a
 * retained rules version until those leave, offers the catalogue's options but those VS Data refuses it.
 */
export function offeredDetachments(loaded: LoadedCatalogue, catalogueId: string) {
  if (vsDataWithoutDetachments(loaded.vsRoster, catalogueId)) return []
  const offer = vsDataOffer(loaded, catalogueId)
  const recorded = loaded.vs && offer ? recordedDetachments(loaded, loaded.vs, catalogueId) : undefined
  if (recorded) return recorded
  return (loaded.detachments.get(catalogueId)?.options ?? []).filter((option) => !offer?.refusedDetachments.has(option.id))
}

/**
 * A current book's Detachments from VS Data's records (`offeredDetachments`), named as `loaded.detachments` names them where
 * it holds them, else by the record; a catalogue with no BSData books takes its Detachments from it (`vsOnlyBooks`).
 */
export function recordedDetachments(loaded: Pick<LoadedCatalogue, 'detachments'>, vs: VsCurrent, catalogueId: string) {
  // Names stay the catalogue's until the switch: a record's spelling can differ, and pages, links, search and battles
  // still find a Detachment by the name lists were built with (P12 adds the aliases a rename needs).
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
          // With plain hyphens, as a VS Data sheet's name prints (`vsSheet`): VS Data writes Grav‑Assault Force with a
          // non-breaking one, which search, a copied name and a link's name read as another word.
          name: listed?.name ?? plainDashes(detachment.name),
          disposition: disposition ? disposition.slice(disposition.lastIndexOf('.') + 1) : (listed?.disposition ?? null),
        },
      ]
    })
    .toSorted((left, right) => compareText(left.name, right.name))
}

const offeredIds = new WeakMap<LoadedCatalogue, Map<string, ReadonlySet<string>>>()

/** The option IDs of the Detachments a book's lists may take (`offeredDetachments`), read once per book. */
export function offeredDetachmentIds(loaded: LoadedCatalogue, catalogueId: string): ReadonlySet<string> {
  const byBook = remember(offeredIds, loaded, () => new Map<string, ReadonlySet<string>>())
  if (!byBook.has(catalogueId)) byBook.set(catalogueId, new Set(offeredDetachments(loaded, catalogueId).map((option) => option.id)))
  return byBook.get(catalogueId)!
}

/**
 * The book's datasheets VS Data refuses a list of it holding `detachmentIds`: those it refuses the book, and those one of
 * the list's Detachments excludes, as Shadow Legion excludes a Daemon Prince.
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

/**
 * The list's units VS Data refuses its book or one of its Detachments, in the words VS Data's checker gives, for a list
 * that checker cannot check whole.
 */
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
 * The list's allied units the current rules version's faction record leaves out, in the words VS Data's checker gives, for
 * a list that checker checks whole: it leaves such a datasheet to the catalogue, which still borrows it.
 */
export function vsDataUnofferedAllies(loaded: LoadedCatalogue, catalogueId: string, units: readonly { entryId: string; name: string }[]) {
  const unoffered = vsDataOffer(loaded, catalogueId)?.unofferedAllies
  return units.flatMap((unit) =>
    unoffered?.has(unit.entryId) ? [{ entryId: unit.entryId, entryName: unit.name, message: ARMY_REFUSAL }] : [],
  )
}
