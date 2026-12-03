import type { Attachment } from '../core/attach'
import { nameOf } from '../core/catalogue'
import { cachedIn, uniqueBy } from '../core/collections'
import { normalizedName } from '../core/name'
import { type PrintedTransport, vsTransport } from '../core/transport'
import { listsEveryHost } from './vsAttachmentView'
import { datasheetsOf, type LoadedCatalogue } from './catalogueIndex'

const ROLE = { leads: 'leader', supports: 'support' } as const

const namesCache = new WeakMap<LoadedCatalogue, Map<string, ReadonlyMap<string, readonly string[]>>>()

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
 * Who a datasheet joins in the current rules version, read from its VS Data unit as its book names it, with each host
 * named as the book's datasheets of that unit are, or failing that as VS Data names it. Undefined where the catalogue's
 * reading stands: no current rules version, no VS Data unit or record, a record that doesn't say who the unit joins
 * (`listsEveryHost`), and, for now, a unit that joins others as part of them or takes another role in some armies.
 */
export function vsDatasheetAttachmentOf(loaded: LoadedCatalogue, catalogueId: string, entryId: string): Attachment | undefined {
  const vs = loaded.vs
  const unit = vs?.saved.unit(catalogueId, entryId)
  const read = unit ? vs!.attachment(unit) : undefined
  if (!vs || !read || !listsEveryHost(read) || read.joins || !read.role) return undefined
  if (read.conditional.some((entry) => entry.role !== read.role)) return undefined
  const names = bookNamesOf(loaded, catalogueId)
  const named = (host: string) => names.get(host) ?? [vs.definitions.get('unit', host)?.name ?? host]
  const hosts = [...read.hosts, ...read.conditional.flatMap((entry) => entry.units)]
  return { kind: ROLE[read.role], targets: uniqueBy(hosts.flatMap(named), normalizedName) }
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
