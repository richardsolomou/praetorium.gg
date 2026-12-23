import type { AttachmentCondition, AttachmentJoin, VsAttachment } from '../core/attach'
import type { PrintedTransport } from '../core/transport'
import { remember } from '../core/collections'
import { normalizedName } from '../core/name'
import { vsTransport } from '../core/transport'
import type { ConditionalAttachment, VsDataDefinitions } from '../core/vsDataConstruction'
import { vsAttachmentView, type VsUnitAttachment } from './vsAttachmentView'
import { idsIn, type VsDataIds } from './vsDataPoints'

const ROLE = { leads: 'leader', supports: 'support' } as const
/**
 * Who each datasheet may join in one rules version, from VS Data's attachment records, by the BSData entry IDs saved
 * lists hold. A host is named as every catalogue datasheet of its VS Data unit is, and a unit none stands for is left
 * out; a condition's Detachments and units become the catalogue's IDs a list holds. A record VS Data could not type a
 * target or capacity of keeps what it could.
 */
export function vsAttachmentsIndex(
  definitions: VsDataDefinitions,
  ids: Pick<VsDataIds, 'units' | 'detachments'>,
  edition: string | null,
  nameOf: (entryId: string) => string | undefined,
): Record<string, VsAttachment> {
  const units = datasheetUnits(ids.units, edition)
  return vsAttachmentsOf(definitions, units, idsIn(ids.detachments, edition), nameOf, units)
}

/**
 * The VS Data attachment record of each entry in `keyed` (an entry ID and the unit it stands for), as the served index
 * reads them (`vsAttachmentsIndex`): a host named as every entry of its unit in `datasheets` is, a condition's Detachments
 * (`detachments`, catalogue ID to VS Data ID) and units as the catalogue's IDs. A unit no entry names a datasheet of is
 * named by `unnamed` where given, as a list names a unit only VS Data defines, and left out otherwise.
 */
export function vsAttachmentsOf(
  definitions: VsDataDefinitions,
  datasheets: ReadonlyMap<string, string>,
  detachments: ReadonlyMap<string, string>,
  nameOf: (entryId: string) => string | undefined,
  keyed: Iterable<readonly [string, string]>,
  unnamed?: (unit: string) => string | undefined,
  /** Whether each record says which VS Data units its host names stand for (`VsAttachment.hostUnits`). */
  withHostUnits = false,
): Record<string, VsAttachment> {
  const entriesOf = reverse(datasheets)
  const detachmentsOf = reverse(detachments)
  // A unit no catalogue datasheet stands for, as the sodalities VS Data splits by spear, is no host a list can field yet,
  // unless the list holds it by its own ID, which `unnamed` names.
  const namesOf = (unit: string) => {
    const names = [...new Set((entriesOf.get(unit) ?? []).flatMap((entryId) => nameOf(entryId) ?? []))]
    const own = names.length ? undefined : unnamed?.(unit)
    return own ? [own] : names
  }
  const named = (hosts: readonly string[]) => [...new Set(hosts.flatMap(namesOf))]
  // Wargear a condition names, as the catalogue's selections name it.
  const wargearName = (id: string) => definitions.get('wargear', id)?.name ?? id
  const view = vsAttachmentView(definitions)
  // The record by VS Data IDs (`vsAttachmentView`), its hosts named as the catalogue names them.
  const attachmentOf = (read: VsUnitAttachment): VsAttachment | null => {
    const capacity = read.capacity && {
      ...(read.capacity.leads ? { leader: read.capacity.leads } : {}),
      ...(read.capacity.supports ? { support: read.capacity.supports } : {}),
      ...(read.capacity.startingStrength ? { startingStrength: read.capacity.startingStrength } : {}),
      ...(read.capacity.distinct ? { distinct: true as const } : {}),
      ...(read.capacity.limits?.length ? { limits: read.capacity.limits.map(({ keywords, max }) => ({ keywords, maximum: max })) } : {}),
    }
    const host = capacity ? { capacity } : {}
    if (read.joins) {
      const joins = read.joins.map((join): AttachmentJoin => {
        const targets = named(join.units)
        return {
          ...(targets.length ? { targets } : {}),
          ...(join.keywords ? { keywords: join.keywords } : {}),
          ...(join.anyHost ? { anyHost: true as const } : {}),
          ...(join.ledBy ? { ledBy: join.ledBy } : {}),
          ...(join.exclusive ? { exclusive: join.exclusive } : {}),
        }
      })
      return { targets: [], named: [...new Set(joins.flatMap((join) => join.targets ?? []))], joins, ...host }
    }
    if (read.bothRoles) return capacity ? { targets: [], named: [], ...host } : null
    const targets = named(read.hosts)
    // A condition no list can meet here is left out, and its hosts with it, so the catalogue's reading of them stands.
    const conditional = read.conditional.flatMap((entry) => {
      const condition_ = condition(
        { ...entry, ...(entry.units.length ? { units: entry.units } : {}) },
        namesOf,
        entriesOf,
        detachmentsOf,
        wargearName,
      )
      return condition_.requires?.some((group) => !group.length) ? [] : [condition_]
    })
    const besideAnother = read.besideAnother.map((entry) => {
      const besideNames = entry.besideUnits.flatMap(namesOf)
      return {
        targets: named(entry.units),
        ...(besideNames.length ? { besideNames } : {}),
        ...(entry.besideKeywords ? { besideKeywords: entry.besideKeywords } : {}),
      }
    })
    if (!targets.length && !conditional.length) return capacity ? { targets: [], named: [], ...host } : null
    const hosts = [...targets, ...conditional.flatMap((entry) => entry.targets ?? [])]
    return {
      ...(read.role ? { kind: ROLE[read.role] } : {}),
      targets,
      ...(conditional.length ? { conditional } : {}),
      named: [...new Set(hosts)],
      ...(besideAnother.length ? { besideAnother } : {}),
      ...host,
    }
  }
  const resolved = new Map<string, VsAttachment | null>()
  const attachments: Record<string, VsAttachment> = {}
  for (const [entryId, unit] of keyed) {
    const read = view(unit)
    if (!read) continue
    if (!resolved.has(unit)) resolved.set(unit, attachmentOf(read))
    const found = resolved.get(unit)
    const refused = named(read.refused)
    const hostUnits = withHostUnits ? hostUnitsOf(read, namesOf) : undefined
    if (found)
      attachments[entryId] = {
        ...found,
        ...(hostUnits ? { hostUnits } : {}),
        ...(read.complete ? {} : { catalogueHosts: true as const }),
        ...(refused.length ? { refused } : {}),
        ...(read.unraised ? { catalogueRaises: true as const } : {}),
      }
  }
  return attachments
}

/** The VS Data units each of a record's host names stands for, by its normalized name; none where it names no host. */
function hostUnitsOf(read: VsUnitAttachment, namesOf: (unit: string) => string[]) {
  const units = [...read.hosts, ...read.conditional.flatMap((entry) => entry.units), ...(read.joins ?? []).flatMap((join) => join.units)]
  const byName: Record<string, string[]> = {}
  for (const unit of new Set(units))
    for (const name of namesOf(unit)) byName[normalizedName(name)] = [...new Set([...(byName[normalizedName(name)] ?? []), unit])]
  return Object.keys(byName).length ? byName : undefined
}

/** The names of the datasheets VS Data defines a unit for in one rules version, whose bodyguard limits it decides. */
export function vsAttachmentHosts(
  definitions: VsDataDefinitions,
  units: Readonly<Record<string, string>>,
  edition: string | null,
  nameOf: (entryId: string) => string | undefined,
): string[] {
  const names = [...datasheetUnits(units, edition)].flatMap(([entryId, unit]) =>
    fielded(definitions, unit) ? (nameOf(entryId) ?? []) : [],
  )
  return [...new Set(names)].sort()
}

/** What each transport carries in one rules version, from VS Data's records; one whose capacity has no printed shape stays with its printed rule. */
export function vsTransportsIndex(
  definitions: VsDataDefinitions,
  units: Readonly<Record<string, string>>,
  edition: string | null,
): Record<string, PrintedTransport> {
  const transports: Record<string, PrintedTransport> = {}
  for (const [entryId, unit] of datasheetUnits(units, edition)) {
    const capacity = fielded(definitions, unit) && definitions.get('transport-profile', unit)?.data.capacity
    const transport =
      capacity &&
      vsTransport(capacity, ({ wargear, model }) =>
        wargear ? definitions.get('wargear', wargear)?.name : definitions.get('model', model!)?.name,
      )
    if (transport) transports[entryId] = transport
  }
  return transports
}

const sizedModels = new WeakMap<VsDataDefinitions, ReadonlySet<string>>()
/**
 * The models some transport of a rules version sizes by ID (`modelSpace`), as a Death Korps Grenadier Squad's Heavy Weapons
 * Team. A battle's model line can be named for the wargear it carries, so only the ID finds it in the transport's capacity.
 */
export const transportSizedModels = (definitions: VsDataDefinitions) =>
  remember(
    sizedModels,
    definitions,
    () =>
      new Set(
        definitions.all('transport-profile').flatMap(({ data }) => (data.capacity?.modelSpace ?? []).flatMap(({ models }) => models)),
      ),
  )

/** Each datasheet's VS Data unit; its readers look a datasheet up without a book, so a book key (`<book>/<ID>`) has none. */
const datasheetUnits = (units: Readonly<Record<string, string>>, edition: string | null) =>
  new Map([...idsIn(units, edition)].filter(([key]) => !key.includes('/')))

const fielded = (definitions: VsDataDefinitions, unit: string) =>
  !definitions.unavailable.has(unit) && Boolean(definitions.get('unit', unit))

function condition(
  { role, units, keywords, excludedKeywords, when = {}, shared }: ConditionalAttachment,
  namesOf: (unit: string) => string[],
  entriesOf: ReadonlyMap<string, string[]>,
  detachmentsOf: ReadonlyMap<string, string[]>,
  wargearName: (id: string) => string,
): AttachmentCondition {
  // A condition on something no list can hold, such as a faction, which no army's ids name, reads as an empty group.
  const requires = [
    ...(when.detachment ? [detachmentsOf.get(when.detachment) ?? []] : []),
    ...(when.withUnit ? [entriesOf.get(when.withUnit) ?? []] : []),
    ...(when.faction ? [[]] : []),
  ]
  const excludes = [
    ...(when.withoutDetachment ? (detachmentsOf.get(when.withoutDetachment) ?? []) : []),
    ...(when.withoutUnit ? (entriesOf.get(when.withoutUnit) ?? []) : []),
  ]
  const targets = (units ?? []).flatMap(namesOf)
  return {
    kind: ROLE[role],
    ...(targets.length ? { targets } : {}),
    ...(keywords?.length ? { keywords } : {}),
    ...(excludedKeywords?.length ? { excludedKeywords } : {}),
    ...(requires.length ? { requires } : {}),
    ...(excludes.length ? { excludes } : {}),
    ...(shared ? { shared } : {}),
    // The joining unit's own wargear, which each copy of it carries or not: a condition on the unit, not the army.
    ...(when.withWargear?.length ? { wargear: when.withWargear.map(wargearName) } : {}),
    ...(when.withoutWargear?.length ? { withoutWargear: when.withoutWargear.map(wargearName) } : {}),
  }
}

function reverse(map: ReadonlyMap<string, string>) {
  const found = new Map<string, string[]>()
  for (const [key, id] of map) found.set(id, [...(found.get(id) ?? []), key])
  return found
}
