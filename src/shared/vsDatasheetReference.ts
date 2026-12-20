import { type Attachment, attachmentRoles, type BesideAnother, referenceAttachmentOf } from '../core/attach'
import { type Definition, nameOf } from '../core/catalogue'
import { cachedIn, remember, uniqueBy } from '../core/collections'
import { normalizedName } from '../core/name'
import { compareText } from '../core/text'
import { type PrintedTransport, vsTransport } from '../core/transport'
import { datasheetsOf, type LoadedCatalogue } from './catalogueIndex'
import { listsEveryHost } from './vsAttachmentView'
import { vsUnitName } from './vsDataOffers'
import { transportLines } from './vsDataUnitLines'

const ROLE = { leads: 'leader', supports: 'support' } as const

const namesCache = new WeakMap<LoadedCatalogue, Map<string, ReadonlyMap<string, readonly string[]>>>()
const everyNameCache = new WeakMap<LoadedCatalogue, ReadonlyMap<string, readonly string[]>>()

/** Each VS Data unit's datasheet names in one book, as the book's own keys name its datasheets (`vs.saved.unit`). */
const bookNamesOf = (loaded: LoadedCatalogue, catalogueId: string) =>
  cachedIn(namesCache, loaded, catalogueId, () => {
    const names = new Map<string, string[]>()
    for (const entryId of datasheetsOf(loaded.index, catalogueId)) {
      const unit = loaded.vs?.saved.unit(catalogueId, entryId)
      const definition = loaded.index.definitions.get(entryId)
      if (unit && definition) names.set(unit, [...(names.get(unit) ?? []), nameOf(definition, loaded.index.definitions)])
    }
    return names
  })

/**
 * Each VS Data unit's datasheet names in every book, as the served attachment index names a host: by the catalogue's
 * datasheets keyed without a book, Legends and Crucible marks included.
 */
const everyNameOf = (loaded: LoadedCatalogue) =>
  remember(everyNameCache, loaded, () => {
    const names = new Map<string, string[]>()
    for (const [key, unit] of Object.entries(loaded.vsRoster?.units ?? {})) {
      const definition = !key.includes('/') && unit ? loaded.index.definitions.get(key) : undefined
      if (definition) names.set(unit!, [...(names.get(unit!) ?? []), nameOf(definition, loaded.index.definitions)])
    }
    return names
  })

/** Who a datasheet page says a unit joins: the hosts of each role it takes, and the bodyguards it leads beside another leader. */
export type DatasheetJoining = { roles: { kind: Attachment['kind']; targets: string[] }[]; besideAnother?: BesideAnother[] }

/**
 * The VS Data attachment record that decides who a datasheet joins, if any, as it decides a list's (`listsEveryHost`): a
 * record with a gap where it names hosts, of a unit VS Data has no roster definition for yet, that both leads and supports,
 * or that names no host is left to the catalogue's reading.
 */
function vsJoiningOf(loaded: LoadedCatalogue, catalogueId: string, entryId: string) {
  const unit = loaded.vs?.saved.unit(catalogueId, entryId)
  const read = unit ? loaded.vs!.attachment(unit) : undefined
  return read && listsEveryHost(read) ? read : undefined
}

/** Whether VS Data alone names who a datasheet joins and who joins it (`datasheetAttachmentOf`). */
export const vsDecidesJoining = (loaded: LoadedCatalogue, catalogueId: string, entryId: string) =>
  Boolean(vsJoiningOf(loaded, catalogueId, entryId))

/**
 * Who a datasheet page says a unit joins, read from its VS Data unit's attachment record as its book names the unit,
 * with each host named as the datasheets of that unit are (`named`): the hosts of the role it takes in any army and those
 * only some armies give it, in the role they give, and the units it joins as part of them, which a page lists as those it
 * supports. A host the record takes by keyword is listed by the units holding it, not by the keyword. VS Data alone
 * decides them, as it does a list's (`withVsData`). Where no record decides (`vsJoiningOf`), the catalogue's reading of
 * its `definition` stands, as it does for a list; with no catalogue definition, as once BSData is gone, it joins no one.
 */
export function datasheetAttachmentOf(
  loaded: LoadedCatalogue,
  catalogueId: string,
  entryId: string,
  definition?: Definition,
): DatasheetJoining | null {
  const vs = loaded.vs
  const read = vsJoiningOf(loaded, catalogueId, entryId)
  if (!vs || !read) {
    const catalogue = definition ? referenceAttachmentOf(definition, loaded.index) : null
    return (
      catalogue && {
        roles: attachmentRoles(catalogue).map((kind) => ({ kind, targets: catalogue.targets })),
        ...(catalogue.besideAnother?.length ? { besideAnother: catalogue.besideAnother } : {}),
      }
    )
  }
  const names = bookNamesOf(loaded, catalogueId)
  const everyName = everyNameOf(loaded)
  // A host is named as this book's datasheets of it are, then as every book's are, then as VS Data names it (`vsUnitName`).
  const named = (host: string) => {
    const found = [...(names.get(host) ?? []), ...(everyName.get(host) ?? [])]
    if (found.length) return found
    // A unit no catalogue datasheet stands for is labelled as the picker and search label it, Legends and Crucible marked.
    const record = vs.definitions.get('unit', host)
    return [record ? vsUnitName(record) : host]
  }
  const hosts = new Map<Attachment['kind'], string[]>()
  const add = (kind: Attachment['kind'], units: readonly string[]) => hosts.set(kind, [...(hosts.get(kind) ?? []), ...units])
  if (read.role) add(ROLE[read.role], read.hosts)
  for (const entry of read.conditional) add(ROLE[entry.role], entry.units)
  for (const join of read.joins ?? []) add('support', join.units)
  // In name order, as VS Data's follows record IDs, which mean nothing to a player.
  const roles = [...hosts].flatMap(([kind, units]) => {
    const targets = uniqueBy(units.flatMap(named), normalizedName).toSorted((left, right) =>
      compareText(left.toLowerCase(), right.toLowerCase()),
    )
    return targets.length ? [{ kind, targets }] : []
  })
  const besideAnother = read.besideAnother.map((entry) => ({
    targets: uniqueBy(entry.units.flatMap(named), normalizedName),
    ...(entry.besideUnits.length ? { besideNames: uniqueBy(entry.besideUnits.flatMap(named), normalizedName) } : {}),
    ...(entry.besideKeywords?.length ? { besideKeywords: entry.besideKeywords } : {}),
  }))
  return { roles, ...(besideAnother.length ? { besideAnother } : {}) }
}

/**
 * What a datasheet's transport carries in the current rules version, from its VS Data unit's transport profile as its
 * book names the unit; undefined where it has none, or there is no current rules version.
 */
export function vsDatasheetTransportOf(loaded: LoadedCatalogue, catalogueId: string, entryId: string): PrintedTransport | undefined {
  const read = vsDatasheetCapacityOf(loaded, catalogueId, entryId)
  return (read && vsTransport(read.capacity, read.named)) ?? undefined
}

/**
 * What a datasheet's transport carries in the current rules version, as plain lines in Praetorium's words
 * (`transportLines`), for agents and the reference index, which cannot read the printed rule; undefined where VS Data
 * has no capacity for it, as for a record with a capacity gap.
 */
export function vsDatasheetTransportLinesOf(loaded: LoadedCatalogue, catalogueId: string, entryId: string): string[] | undefined {
  const read = vsDatasheetCapacityOf(loaded, catalogueId, entryId)
  const lines = read ? transportLines(read.capacity, read.named).map((runs) => runs.map((run) => run.text).join('')) : []
  return lines.length ? lines : undefined
}

/**
 * Whether a datasheet prints a Transport rule: its VS Data unit, as its book names it, holds the ability VS Data names
 * Transport (on some units TRANSPORT), whether or not VS Data could type what it carries.
 */
export function vsPrintsTransportRule(loaded: LoadedCatalogue, catalogueId: string, entryId: string): boolean {
  const unit = loaded.vs?.saved.unit(catalogueId, entryId)
  const names = loaded.vsRoster?.abilities?.names
  const abilities = unit ? loaded.vs?.definitions.get('unit', unit)?.data.abilities : undefined
  return Boolean(abilities?.some((id) => names?.[id]?.toLowerCase() === 'transport'))
}

function vsDatasheetCapacityOf(loaded: LoadedCatalogue, catalogueId: string, entryId: string) {
  const definitions = loaded.vs?.definitions
  const unit = loaded.vs?.saved.unit(catalogueId, entryId)
  if (!definitions || !unit || definitions.unavailable.has(unit) || !definitions.get('unit', unit)) return undefined
  const capacity = definitions.get('transport-profile', unit)?.data.capacity
  const named = ({ wargear, model }: { wargear?: string; model?: string }) =>
    wargear ? definitions.get('wargear', wargear)?.name : model ? definitions.get('model', model)?.name : undefined
  return capacity ? { capacity, named } : undefined
}
