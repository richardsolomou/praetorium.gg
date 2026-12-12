import {
  type Attachment,
  catalogueHostNames,
  looseName,
  referenceAttachmentOf,
  referenceHostsOf,
  referenceReadingOf,
  referenceTargetsOf,
} from '../core/attach'
import { type CatalogueIndex, type Definition, nameOf } from '../core/catalogue'
import { cachedIn, remember, uniqueBy } from '../core/collections'
import { normalizedName } from '../core/name'
import { type PrintedTransport, vsTransport } from '../core/transport'
import { listsEveryHost } from './vsAttachmentView'
import { datasheetsOf, type LoadedCatalogue } from './catalogueIndex'
import { vsUnitName } from './vsDataOffers'

const ROLE = { leads: 'leader', supports: 'support' } as const

const namesCache = new WeakMap<LoadedCatalogue, Map<string, ReadonlyMap<string, readonly string[]>>>()
const everyNameCache = new WeakMap<LoadedCatalogue, ReadonlyMap<string, readonly string[]>>()
const definedHostCache = new WeakMap<LoadedCatalogue, ReadonlySet<string>>()
const catalogueOnlyCache = new WeakMap<CatalogueIndex, CatalogueIndex>()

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

/**
 * Who a datasheet joins in the current rules version, read from its VS Data unit as its book names it, with each host
 * named as the datasheets of that unit are (`named`). Undefined where the catalogue's
 * reading stands: no current rules version, no VS Data unit or record, a record that doesn't say who the unit joins
 * (`listsEveryHost`), and, for now, a unit that joins others as part of them or takes another role in some armies.
 */
function vsDatasheetAttachmentOf(loaded: LoadedCatalogue, catalogueId: string, entryId: string) {
  const vs = loaded.vs
  const unit = vs?.saved.unit(catalogueId, entryId)
  const read = unit ? vs!.attachment(unit) : undefined
  if (!vs || !read || !listsEveryHost(read) || read.joins || !read.role) return undefined
  if (read.conditional.some((entry) => entry.role !== read.role)) return undefined
  const names = bookNamesOf(loaded, catalogueId)
  const everyName = everyNameOf(loaded)
  // A host is named as this book's datasheets of it are, then as every book's are, then as VS Data names it (`vsUnitName`).
  const named = (host: string) => {
    const found = [...(names.get(host) ?? []), ...(everyName.get(host) ?? [])]
    if (found.length) return found
    // A unit no catalogue datasheet stands for is labelled as the picker and search label it, Legends and Crucible marked.
    const definition = vs.definitions.get('unit', host)
    return [definition ? vsUnitName(definition) : host]
  }
  // The hosts it takes in any army, and those only some armies give it, apart, as the served reading orders them.
  return {
    kind: ROLE[read.role],
    plain: uniqueBy(read.hosts.flatMap(named), normalizedName),
    conditional: uniqueBy(read.conditional.flatMap((entry) => entry.units).flatMap(named), normalizedName),
    // Hosts ruled out from the datasheet, which the catalogue's reading never adds back however its text spells them.
    refused: new Set(read.refused.flatMap(named).map(looseName)),
    besideAnother: read.besideAnother.map((entry) => ({
      targets: uniqueBy(entry.units.flatMap(named), normalizedName),
      ...(entry.besideUnits.length ? { besideNames: uniqueBy(entry.besideUnits.flatMap(named), normalizedName) } : {}),
      ...(entry.besideKeywords?.length ? { besideKeywords: entry.besideKeywords } : {}),
    })),
  }
}

/**
 * What a datasheet's transport carries in the current rules version, from its VS Data unit's transport profile as its
 * book names the unit; undefined where it has none, or there is no current rules version.
 */
export function vsDatasheetTransportOf(loaded: LoadedCatalogue, catalogueId: string, entryId: string): PrintedTransport | undefined {
  const definitions = loaded.vs?.definitions
  const unit = loaded.vs?.saved.unit(catalogueId, entryId)
  if (!definitions || !unit || definitions.unavailable.has(unit) || !definitions.get('unit', unit)) return undefined
  const capacity = definitions.get('transport-profile', unit)?.data.capacity
  const named = ({ wargear, model }: { wargear?: string; model?: string }) =>
    wargear ? definitions.get('wargear', wargear)?.name : definitions.get('model', model!)?.name
  return (capacity && vsTransport(capacity, named)) ?? undefined
}

/**
 * Who a datasheet page says a unit joins: in the current rules version, the hosts VS Data defines as its record reads
 * them (`vsDatasheetAttachmentOf`), with the catalogue's reading standing for the hosts VS Data defines no unit for, as a
 * list's legality reads them (`withVsData`); elsewhere, the catalogue's reading alone.
 */
export function datasheetAttachmentOf(loaded: LoadedCatalogue, catalogueId: string, entryId: string, definition: Definition) {
  const read = vsDatasheetAttachmentOf(loaded, catalogueId, entryId)
  if (!read) return referenceAttachmentOf(definition, loaded.index)
  // The catalogue's own reading, its text and associations without the served VS Data index, which holds one record per
  // datasheet and so another book's for one several books share: a host neither it nor the book's record names stays off.
  const catalogueIndex = remember(catalogueOnlyCache, loaded.index, () => ({
    ...loaded.index,
    attachments: undefined,
    attachmentHosts: undefined,
  }))
  const own = referenceReadingOf(definition, catalogueIndex)
  const defined = remember(definedHostCache, loaded, () => new Set((loaded.index.attachmentHosts ?? []).map(normalizedName)))
  const granted = new Set(read.plain.map(normalizedName))
  // In the served reading's order (`withVsData`): the catalogue's hosts as its datasheets print them, those VS Data
  // defines no unit for and those its record grants, then the hosts only VS Data gives, then those only some armies give.
  // Each catalogue host is judged as list legality judges it, by the name it prints and the datasheet that name names
  // (`catalogueHostNames`): VANGUARD VETERAN SQUAD names the Vanguard Veteran Squad [Legends], a unit VS Data defines, so
  // Ferren Areios [Legends]'s complete record, which leaves it out, drops it from the page as from the list.
  const decides = (host: string, names: ReadonlySet<string>) => catalogueHostNames(host, loaded.index).some((name) => names.has(name))
  const kept = own
    ? referenceTargetsOf(
        own,
        referenceHostsOf(own).filter((host) => (!decides(host, defined) || decides(host, granted)) && !read.refused.has(looseName(host))),
        loaded.index,
      )
    : []
  const targets = uniqueBy([...kept, ...read.plain, ...read.conditional], normalizedName)
  return {
    kind: read.kind,
    targets,
    ...(own?.swap ? { swap: own.swap } : {}),
    ...(read.besideAnother.length ? { besideAnother: read.besideAnother } : {}),
  } satisfies Attachment
}
