/**
 * Why a name in an imported list did not reach the roster the player wrote it into.
 *
 * The import already knows what it could not place. This module is the one place that
 * says why, because a warning that names only what went missing leaves the player to
 * guess between three different mistakes: a name their exporter spells differently, a
 * datasheet that never offered the thing, and an enhancement that belongs to a
 * detachment they did not take. Each of those is fixed somewhere else, so each is
 * worth a sentence of its own.
 */

import { countLabel, plainQuotes, plainDashes } from '../core/text'
import { cachedIn, remember } from '../core/collections'
import type { UnitSize } from '../core/unitShape'
import { cardName } from './cardName'
import type { VsRosterData } from './vsDataLegality'
import { factionDisplayName } from './factionNames'
import type { CatalogueHistoryEntry } from '../core/catalogueHistory'
import { editionFamilyId } from '../core/catalogueEdition'
import { frozenBookNames, frozenNames, NO_IMPORT_NAMES, storedNames, type ImportNames } from './importNames'
import { inBook } from './vsDataPoints'

/**
 * What import reasons and faction inference read of a rules version. The stored IDs each book reaches, its datasheets and
 * every entry beneath them, and its Detachment options are list building's; every name is VS Data's or the frozen names
 * BSData gave an ID. `catalogueName` names an ID where the rules carry no frozen names, as a list read without rules
 * is: an entry by its catalogue definition, a book as its rules version's books name it.
 */
export type ImportReach<Option extends { id: string; name: string } = { id: string; name: string }> = {
  edition?: { id: string }
  factions: readonly { id: string }[]
  detachments: ReadonlyMap<string, { options: readonly Option[] }>
  vsRoster?: VsRosterData
  datasheets: ReadonlyMap<string, Iterable<string>>
  entriesOf: (catalogueId: string) => readonly string[]
  catalogueName: (id: string) => string | undefined
}

/** The catalogue's own name of an ID as a list of names, none where it has no name. */
const catalogueNames = (reach: ImportReach, id: string): readonly string[] => {
  const name = reach.catalogueName(id)
  return name === undefined ? [] : [name]
}

/** What each faction's data updates removed and never brought back, by name: an older list can still name it. */
export type RemovedNames = ReadonlyMap<string, ReadonlyMap<string, { kind: 'datasheet' | 'detachment' | 'enhancement'; at: number }>>

export const NO_REMOVALS: RemovedNames = new Map()

export function removedNamesOf(history: readonly Pick<CatalogueHistoryEntry, 'recordedAt' | 'changes'>[]): RemovedNames {
  const removed = new Map<string, Map<string, { kind: 'datasheet' | 'detachment' | 'enhancement'; at: number }>>()
  for (const entry of history.toSorted((left, right) => left.recordedAt - right.recordedAt))
    for (const faction of entry.changes.factions) {
      const names = remember(removed, faction.catalogueId, () => new Map())
      for (const change of faction.changes) {
        const [kind, outcome] = change.kind.split('-') as [string, string]
        if (kind !== 'datasheet' && kind !== 'detachment' && kind !== 'enhancement') continue
        if (outcome === 'removed') names.set(normalized(change.name), { kind, at: entry.recordedAt })
        else if (outcome === 'added') names.delete(normalized(change.name))
      }
    }
  return removed
}

const updateDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

/** Why a name a list states is gone, where a data update removed something of that kind by that name. */
function removedReason(stated: string, kind: 'datasheet' | 'detachment' | 'enhancement', catalogueId: string, removed: RemovedNames) {
  // A rules version names its books `<version>~<book>`, and the history records the book.
  const found = removed.get(editionFamilyId(catalogueId))?.get(normalized(stated))
  return found?.kind === kind ? `removed in the ${updateDate.format(found.at)} data update` : null
}

/** A name an import could not resolve at all, and what was wrong with it. */
export type UnmatchedName = { name: string; reason: string }

/** A choice a list states that its unit could not be given, and what stopped it. */
export type UnplacedChoice = { name: string; reason: string }

export const normalized = (value: string) =>
  plainQuotes(
    plainDashes(value)
      .trim()
      .toLocaleLowerCase()
      .replace(/\s+/g, ' ')
      .replace(/\[\d+\]$/, ''),
  )

export function unmatchedFactionReason(stated: string, availableNames: readonly string[]): string {
  const near = closestName(
    stated,
    availableNames.map((name) => factionDisplayName(name)),
  )
  return near ? `no faction is called that; the closest is "${near}"` : 'no faction in the catalogue is called that'
}

/**
 * A unit a list names that its faction has no datasheet for.
 *
 * A name another faction holds is the common half of it — a list pasted against the
 * wrong book, or an exporter that writes the subfaction a unit was bought from.
 */
export function unmatchedDatasheetReason(
  stated: string,
  catalogueId: string,
  reach: ImportReach,
  names: ImportNames,
  removed: RemovedNames = NO_REMOVALS,
): string {
  const faction = factionOf(reach, catalogueId, names)
  const other = otherFaction(stated, catalogueId, reach, names)
  if (other) return `a ${other} datasheet, not ${faction}`
  const gone = removedReason(stated, 'datasheet', catalogueId, removed)
  if (gone) return gone
  const near = closestName(stated, datasheetNames(reach, catalogueId, names))
  if (near) return `no ${faction} datasheet is called that; the closest is "${near}"`
  if (factionNames(reach, catalogueId, names).has(normalized(stated))) return `${faction} has this, but not as a datasheet`
  return `no ${faction} datasheet is called that`
}

export function unmatchedDetachmentReason(
  stated: string,
  catalogueId: string,
  reach: ImportReach,
  names: ImportNames,
  removed: RemovedNames = NO_REMOVALS,
): string {
  const gone = removedReason(stated, 'detachment', catalogueId, removed)
  if (gone) return gone
  const options = reach.detachments.get(catalogueId)?.options ?? []
  const near = closestName(
    stated,
    options.flatMap((option) => storedNames(names.detachmentNames, reach, option.id) ?? [option.name]),
  )
  const faction = factionOf(reach, catalogueId, names)
  return near ? `no ${faction} detachment is called that; the closest is "${near}"` : `no ${faction} detachment is called that`
}

/**
 * A name the list states against a unit that the built unit has nowhere to put.
 *
 * The catalogue knowing the name at all is what separates a list this instance reads
 * differently from a list asking for something the datasheet does not offer.
 */
export function unplacedChoiceReason(
  stated: string,
  where: { reach: ImportReach; catalogueId: string; detachmentIds: readonly string[]; names: ImportNames; removed?: RemovedNames },
): string {
  const { reach, catalogueId, detachmentIds, names, removed = NO_REMOVALS } = where
  const detachment = enhancementDetachment(stated, reach, catalogueId, names)
  if (detachment) {
    return detachmentIds.includes(detachment.id)
      ? 'this datasheet cannot take that enhancement'
      : `an enhancement of the ${detachment.name} detachment`
  }
  if (factionNames(reach, catalogueId, names).has(normalized(stated))) return 'this datasheet does not offer it'
  return (
    removedReason(stated, 'enhancement', catalogueId, removed) ??
    `nothing in the ${factionOf(reach, catalogueId, names)} catalogue is called that`
  )
}

export const WARLORD_REASON = 'this datasheet has no Warlord option'

/** An option the datasheet offers that the imported unit still holds none of, such as a heavy weapon whose model is not in the squad. */
export const DROPPED_REASON = 'no model in the imported unit carries it'

export function squadSizeReason(size: UnitSize): string {
  if (size.options?.length) return `this datasheet fields ${size.options.join(' or ')} models`
  if (size.min === size.max) return `this datasheet fields ${countLabel(size.min, 'model')}`
  return `this datasheet fields ${size.min} to ${size.max} models`
}

export const attachmentReason = (target: string, imported: boolean) =>
  imported ? `every ${target} in this list is already led` : `this list has no ${target}`

/** A book's name in a reason: its newest frozen name, or the catalogue's where the rules carry none. */
const factionOf = (reach: ImportReach, catalogueId: string, names: ImportNames) =>
  factionDisplayName(frozenBookNames(names.bookNames, catalogueId, () => catalogueNames(reach, catalogueId)).at(-1) ?? catalogueId)

/**
 * The factions whose datasheets hold this name, when they are not the one being
 * imported into. Two are named where two have it, because a Plague Marine bought from
 * the wrong book is as likely to belong to either. Books holding it under a name BSData gave it answer first, since a
 * VS Data name can also reach the Legends copy a book holds of another faction's unit.
 */
function otherFaction(stated: string, catalogueId: string, reach: ImportReach, names: ImportNames): string | null {
  const holding = (spellings: ImportNames) =>
    (datasheetFactions(reach, spellings).get(normalized(stated)) ?? []).filter((id) => id !== catalogueId)
  const named = holding({ ...names, datasheets: NO_IMPORT_NAMES.datasheets })
  const elsewhere = (named.length ? named : holding(names)).map((id) => factionOf(reach, id, names)).filter(Boolean)
  return elsewhere.length ? elsewhere.slice(0, 2).join(' or ') : null
}

const enhancementNameCache = new WeakMap<VsRosterData, Map<string, ReadonlyMap<string, string>>>()

/** The official app's name for each Enhancement a stored Detachment has in VS Data, by the catalogue option standing for it. */
function vsEnhancementNames(reach: ImportReach, detachmentId: string): ReadonlyMap<string, string> {
  const data = reach.vsRoster
  const detachment = data?.detachments[detachmentId]
  if (!data || !detachment) return new Map()
  return cachedIn(enhancementNameCache, data, detachmentId, () => {
    const names = new Map<string, string>()
    for (const [key, id] of Object.entries(data.enhancements)) {
      const [owner, option] = key.split('/') as [string, string]
      const name = owner === detachment ? data.construction.definitions.enhancement?.[id]?.name : undefined
      if (name) names.set(option, name)
    }
    return names
  })
}

/** The catalogue option of the list's Detachments' Enhancement the official app names so, if any is. */
export function vsEnhancementOption(stated: string, reach: ImportReach, detachmentIds: readonly string[]) {
  const wanted = cardName(stated)
  if (!wanted) return undefined
  for (const detachment of detachmentIds)
    for (const [option, name] of vsEnhancementNames(reach, detachment)) if (cardName(name) === wanted) return option
  return undefined
}

/** Which detachment of this faction has an enhancement by that name, as the official app or BSData spells it, if any does. */
export function enhancementDetachment<Option extends { id: string; name: string }>(
  stated: string,
  reach: ImportReach<Option>,
  catalogueId: string,
  names: ImportNames,
) {
  const options = reach.detachments.get(catalogueId)?.options ?? []
  const wanted = cardName(stated)
  if (!wanted) return null
  return (
    options.find((option) =>
      [...vsEnhancementNames(reach, option.id)].some(
        ([id, name]) => cardName(name) === wanted || entryNames(reach, names, id).some((own) => cardName(own) === wanted),
      ),
    ) ?? null
  )
}

/** BSData's names for an entry, the catalogue's own where the frozen names lack it, as for one an upstream refresh added. */
function entryNames(reach: ImportReach, names: ImportNames, id: string): readonly string[] {
  return storedNames(names.datasheetNames, reach, id) ?? storedNames(names.entryNames, reach, id) ?? catalogueNames(reach, id)
}

const factionNameCache = new WeakMap<ImportNames['entryNames'], WeakMap<ImportReach, Map<string, Set<string>>>>()

/**
 * Every name reachable from the datasheets a faction offers, wargear and enhancements
 * included. Reading the catalogue a definition was declared in would miss both, since
 * a book reaches most of its range through a library it imports.
 */
function factionNames(reach: ImportReach, catalogueId: string, names: ImportNames): ReadonlySet<string> {
  return cachedIn(
    remember(factionNameCache, names.entryNames, () => new WeakMap()),
    reach,
    catalogueId,
    () => new Set(reach.entriesOf(catalogueId).flatMap((id) => entryNames(reach, names, id).map(normalized))),
  )
}

const datasheetFactionCache = new WeakMap<
  ImportReach,
  WeakMap<ImportNames['datasheetNames'], WeakMap<ImportNames['datasheets'], Map<string, string[]>>>
>()

/**
 * Which factions offer a datasheet under each name a list can give it, the names BSData gave it as frozen and VS Data's,
 * for a name this one does not hold.
 */
function datasheetFactions(reach: ImportReach, names: ImportNames): ReadonlyMap<string, readonly string[]> {
  const byFrozen = remember(datasheetFactionCache, reach, () => new WeakMap())
  const byPrinted = remember(byFrozen, names.datasheetNames, () => new WeakMap())
  return remember(byPrinted, names.datasheets, () => {
    const found = new Map<string, string[]>()
    for (const [catalogueId, entries] of reach.datasheets) {
      for (const id of entries) {
        const own = frozenNames(names.datasheetNames, reach, id, () => catalogueNames(reach, id))
        for (const name of new Set([...own, ...(inBook(names.datasheets, catalogueId, id) ?? [])].map(normalized))) {
          const factions = found.get(name) ?? []
          if (!factions.includes(catalogueId)) factions.push(catalogueId)
          found.set(name, factions)
        }
      }
    }
    return found
  })
}

/** Each faction offering a unit under any of its candidate names, once. */
const unitFactions = (candidates: readonly string[], byName: ReadonlyMap<string, readonly string[]>) => [
  ...new Set(candidates.flatMap((name) => byName.get(normalized(name)) ?? [])),
]

/**
 * The one faction offering more of these datasheets than any other, and more than half of them.
 *
 * The official app translates the faction's name but prints datasheets in English, so a
 * list whose faction is named in another language still says which army it is. A list typed
 * in that language names its datasheets as the app translates them, so each unit comes with
 * its candidate names, as written and in English; it still counts once for a faction.
 */
export function factionOfDatasheets(units: readonly (readonly string[])[], reach: ImportReach, spellings: ImportNames): string | null {
  const factions = new Set(reach.factions.map((faction) => faction.id))
  const byName = datasheetFactions(reach, spellings)
  const counts = new Map<string, number>()
  for (const candidates of units)
    for (const id of unitFactions(candidates, byName)) if (factions.has(id)) counts.set(id, (counts.get(id) ?? 0) + 1)
  const most = Math.max(0, ...counts.values())
  const leaders = [...counts].filter(([, count]) => count === most)
  return leaders.length === 1 && most * 2 > units.length ? leaders[0]![0] : null
}

/**
 * The one other faction offering every one of these datasheets some faction offers, where the stated one offers some but
 * not all, as the Ultramarines for a list stated as Space Marines that fields Marneus Calgar. A list sharing no datasheet
 * with the faction it states is pasted against the wrong one, not a chapter of it. Each unit comes with its candidate names.
 */
export function chapterOfDatasheets(
  units: readonly (readonly string[])[],
  catalogueId: string,
  reach: ImportReach,
  spellings: ImportNames,
): string | null {
  const byName = datasheetFactions(reach, spellings)
  const offering = units.map((candidates) => unitFactions(candidates, byName)).filter((ids) => ids.length)
  const own = offering.filter((ids) => ids.includes(catalogueId)).length
  if (!own || own === offering.length) return null
  const candidates = reach.factions.filter((faction) => faction.id !== catalogueId && offering.every((ids) => ids.includes(faction.id)))
  return candidates.length === 1 ? candidates[0]!.id : null
}

function datasheetNames(reach: ImportReach, catalogueId: string, names: ImportNames): string[] {
  return [...(reach.datasheets.get(catalogueId) ?? [])].flatMap((id) => entryNames(reach, names, id))
}

/**
 * The nearest candidate, named only when it is near enough to be worth reading.
 *
 * Words rather than letters, because the differences that send an import wrong are
 * whole words: a plural, a "Squad" one exporter prints and another does not.
 */
function closestName(stated: string, candidates: Iterable<string>): string | null {
  let best: { name: string; score: number } | null = null
  for (const candidate of candidates) {
    const score = nameOverlap(stated, candidate)
    if (score > (best?.score ?? 0)) best = { name: candidate, score }
  }
  return best && best.score >= 0.5 ? best.name : null
}

/** The share of two names' words they hold in common, singular and plural read alike. */
export function nameOverlap(left: string, right: string) {
  const wanted = words(left)
  const other = words(right)
  const shared = [...wanted].filter((word) => other.has(word)).length
  return shared ? shared / (wanted.size + other.size - shared) : 0
}

const words = (value: string) =>
  new Set(
    normalized(value)
      .split(/[^a-z0-9]+/)
      .filter(Boolean)
      .map((word) => word.replace(/ies$/, 'y').replace(/s$/, '')),
  )
