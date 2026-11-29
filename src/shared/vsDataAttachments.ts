import type { AttachmentCondition, AttachmentJoin, VsAttachment } from '../core/attach'
import type { PrintedTransport } from '../core/transport'
import { vsTransport } from '../core/transport'
import type { AttachmentData, ConditionalAttachment, VsDataDefinitions } from '../core/vsDataConstruction'
import { idsIn, type VsDataIds } from './vsDataPoints'

const ROLE = { leads: 'leader', supports: 'support' } as const
/** The fields of an attachment record that name its hosts, which a gap in leaves the list incomplete. */
const HOST_FIELDS = new Set(['leads', 'supports', 'conditional', 'joins'])

const AGENTS_LEGENDS_SQUADS = [
  'imperial-agents.deathwatch-terminator-squad',
  'imperial-agents.fortis-kill-team',
  'imperial-agents.indomitor-kill-team',
  'imperial-agents.spectrus-kill-team',
]

/**
 * Joiners whose VS Data hosts are known wrong or unsettled, which keep the catalogue's reading of every host VS Data does
 * not name, or of these: the Regimental Attachés' join, the Crisis Commander's misprinted host, the Watch Masters'
 * Legends squads, and the codex Fortis Kill Team that Judiciar Xacharus and Chaplain Kastiel take by a keyword VS Data
 * does not give it. VS Data's fix for all of them is richardsolomou/vs-data#228, so the list comes out with the pin of the
 * release that carries it.
 */
const CATALOGUE_HOSTS: Readonly<Record<string, true | readonly string[]>> = {
  'astra-militarum.regimental-attaches': true,
  'tau-empire.commander-in-crisis-battlesuit': true,
  'imperial-agents.watch-master': AGENTS_LEGENDS_SQUADS,
  'imperial-agents.watch-captain-artemis': AGENTS_LEGENDS_SQUADS,
  'space-marines.judiciar-xacharus': ['deathwatch.fortis-kill-team'],
  'space-marines.chaplain-kastiel': ['deathwatch.fortis-kill-team'],
}

const CODEX_DEATHWATCH_SQUADS = [
  'deathwatch.deathwatch-terminator-squad',
  'deathwatch.fortis-kill-team',
  'deathwatch.indomitor-kill-team',
  'deathwatch.spectrus-kill-team',
]

/**
 * Hosts ruled from the datasheet that the catalogue's reading never adds back, though the joiner's record has a gap where
 * it names hosts, each with its reason.
 */
const RULED_REFUSALS: Readonly<Record<string, { hosts: readonly string[]; reason: string }>> = {
  'space-marines.champion-of-the-chapter': {
    hosts: ['black-templars.chaplain-grimaldus'],
    reason: 'Chaplain Grimaldus is a CHARACTER, which no Leader joins',
  },
  'space-marines.librarius-adept': {
    hosts: ['black-templars.chaplain-grimaldus'],
    reason: 'Chaplain Grimaldus is a CHARACTER, which no Leader joins',
  },
  'imperial-agents.inquisitor-eisenhorn': {
    hosts: CODEX_DEATHWATCH_SQUADS,
    reason: "the Inquisitors join the Imperial Agents' Legends Deathwatch squads, not the codex ones",
  },
  'imperial-agents.inquisitor-in-terminator-armour': {
    hosts: CODEX_DEATHWATCH_SQUADS,
    reason: "the Inquisitors join the Imperial Agents' Legends Deathwatch squads, not the codex ones",
  },
}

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
  const entriesOf = reverse(units)
  const detachmentsOf = reverse(idsIn(ids.detachments, edition))
  // A unit no catalogue datasheet stands for, as the sodalities VS Data splits by spear, is no host a list can field yet.
  const namesOf = (unit: string) => [...new Set((entriesOf.get(unit) ?? []).flatMap((entryId) => nameOf(entryId) ?? []))]
  // A unit holds its models' keywords too, as Chaplain Grimaldus and the Command Squads are CHARACTERs only by a model's.
  const keywordsOf = (unit: string) =>
    [
      ...(definitions.get('unit', unit)?.data.keywords ?? []),
      ...definitions.modelsOf(unit).flatMap((model) => model.data.keywords ?? []),
    ].map((keyword) => keyword.toUpperCase())
  const resolved = new Map<string, VsAttachment | null>()
  const standIns = standInsOf(definitions)
  // Read only for a condition that takes hosts by keyword, as most rules versions' lists never need it.
  let unitKeywords: { id: string; keywords: string[] }[] | undefined
  const holdingKeywords = (keywords: readonly string[], excluded: readonly string[] = []) =>
    (unitKeywords ??= definitions.all('unit').map(({ id }) => ({ id, keywords: keywordsOf(id) })))
      .filter(
        (unit) =>
          keywords.every((keyword) => unit.keywords.includes(keyword.toUpperCase())) &&
          !excluded.some((keyword) => unit.keywords.includes(keyword.toUpperCase())),
      )
      .map((unit) => unit.id)
  const attachmentOf = (data: AttachmentData): VsAttachment | null => {
    const capacity = data.capacity && {
      ...(data.capacity.leads ? { leader: data.capacity.leads } : {}),
      ...(data.capacity.supports ? { support: data.capacity.supports } : {}),
      ...(data.capacity.startingStrength ? { startingStrength: data.capacity.startingStrength } : {}),
      ...(data.capacity.distinct ? { distinct: true as const } : {}),
      ...(data.capacity.limits?.length ? { limits: data.capacity.limits.map(({ keywords, max }) => ({ keywords, maximum: max })) } : {}),
    }
    const host = capacity ? { capacity } : {}
    if (data.joins?.length) {
      const joins = data.joins.map((join): AttachmentJoin => {
        // A host joined by its keywords is named too, as a condition's are.
        const holders = join.keywords?.length ? holdingKeywords(join.keywords).filter((unit) => unit !== data.unit) : []
        const targets = [...new Set([...(join.units ?? []), ...holders].flatMap(namesOf))]
        return {
          ...(targets.length ? { targets } : {}),
          ...(join.keywords?.length ? { keywords: join.keywords } : {}),
          ...(!join.units && !join.keywords ? { anyHost: true as const } : {}),
          ...(join.ledBy?.length ? { ledBy: join.ledBy } : {}),
          ...(join.exclusive?.length ? { exclusive: join.exclusive } : {}),
        }
      })
      return { targets: [], named: [...new Set(joins.flatMap((join) => join.targets ?? []))], joins, ...host }
    }
    // An attachment takes one role in an army, so a record that leads some units and supports others stays the catalogue's.
    if (data.leads?.length && data.supports?.length) return capacity ? { targets: [], named: [], ...host } : null
    const role = data.leads?.length ? 'leads' : data.supports?.length ? 'supports' : undefined
    const keywords = keywordsOf(data.unit)
    // A bodyguard that stands in for one of its hosts, as "it can be attached to this unit instead" says, takes it too.
    const instead = (named: readonly string[], entryRole: 'leads' | 'supports') =>
      standingIn(named, entryRole, keywords, standIns).filter((unit) => unit !== data.unit)
    const hosts = role ? [...data[role]!, ...instead(data[role]!, role)] : []
    const targets = [...new Set(hosts.flatMap(namesOf))]
    // A condition no list can meet here is left out, and its hosts with it, so the catalogue's reading of them stands.
    const conditional = (data.conditional ?? []).flatMap((entry) => {
      // A host taken by its keywords is named too, as the catalogue may not give it those keywords, and brings the
      // bodyguards that stand in for it, as named hosts do.
      const holders = entry.keywords ? holdingKeywords(entry.keywords, entry.excludedKeywords).filter((unit) => unit !== data.unit) : []
      const stoodIn = [...(entry.units ?? []), ...holders]
      const entryHosts = [...stoodIn, ...instead(stoodIn, entry.role)]
      const read = condition({ ...entry, ...(entryHosts.length ? { units: entryHosts } : {}) }, namesOf, entriesOf, detachmentsOf)
      return read.requires?.some((group) => !group.length) ? [] : [read]
    })
    const besideAnother = (data.withAnotherLeader ?? []).map((entry) => {
      const besideNames = (entry.besideUnits ?? []).flatMap(namesOf)
      return {
        targets: [...new Set([...entry.units, ...instead(entry.units, 'leads')].flatMap(namesOf))],
        ...(besideNames.length ? { besideNames } : {}),
        ...(entry.besideKeywords?.length ? { besideKeywords: entry.besideKeywords } : {}),
      }
    })
    if (!targets.length && !conditional.length) return capacity ? { targets: [], named: [], ...host } : null
    const named = [...targets, ...conditional.flatMap((entry) => entry.targets ?? [])]
    return {
      ...(role ? { kind: ROLE[role] } : {}),
      targets,
      ...(conditional.length ? { conditional } : {}),
      named: [...new Set(named)],
      ...(besideAnother.length ? { besideAnother } : {}),
      ...host,
    }
  }
  const attachments: Record<string, VsAttachment> = {}
  for (const [entryId, unit] of units) {
    // A copied or Legends datasheet's attachment record publishes before its roster definition, which may not exist yet.
    const record = !definitions.unavailable.has(unit) && definitions.get('attachment', unit)
    if (!record) continue
    if (!resolved.has(unit)) resolved.set(unit, attachmentOf(record.data))
    const found = resolved.get(unit)
    // A joiner VS Data has no roster definition of yet, as a copied Crucible datasheet, or whose record has a gap where it
    // names hosts, keeps the catalogue's hosts too; a record with no such gap lists every host.
    const incomplete = !definitions.get('unit', unit) || record.data.gaps?.some((gap) => HOST_FIELDS.has(gap.field))
    const kept = CATALOGUE_HOSTS[unit] ?? (incomplete ? true : undefined)
    const refused = [...new Set((RULED_REFUSALS[unit]?.hosts ?? []).flatMap(namesOf))]
    if (found)
      attachments[entryId] = {
        ...found,
        ...(kept ? { catalogueHosts: kept === true ? true : [...new Set(kept.flatMap(namesOf))] } : {}),
        ...(refused.length ? { refused } : {}),
      }
  }
  return attachments
}

/** The names of the datasheets VS Data defines a unit for in one rules version, which it alone decides as hosts of its joiners. */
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
    const transport = capacity && vsTransport(capacity)
    if (transport) transports[entryId] = transport
  }
  return transports
}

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
  }
}

type StandIn = { unit: string; role?: 'leads' | 'supports'; keywords?: string[]; excludedKeywords?: string[] }

/** Each unit's stand-ins: the bodyguards whose `insteadOf` names it, with the role and keywords they take a joiner in. */
function standInsOf(definitions: VsDataDefinitions) {
  const found = new Map<string, StandIn[]>()
  for (const { data } of definitions.all('attachment'))
    for (const { units, ...entry } of data.insteadOf ?? [])
      for (const unit of units) found.set(unit, [...(found.get(unit) ?? []), { unit: data.unit, ...entry }])
  return found
}

/** The bodyguards that stand in for any of `units`, and for those in turn, for a joiner in `role` holding `keywords`. */
function standingIn(
  units: readonly string[],
  role: 'leads' | 'supports',
  keywords: readonly string[],
  standIns: ReadonlyMap<string, StandIn[]>,
) {
  const found = new Set<string>()
  const visit = (unit: string) => {
    for (const standIn of standIns.get(unit) ?? []) {
      if (found.has(standIn.unit) || (standIn.role && standIn.role !== role)) continue
      if (!(standIn.keywords ?? []).every((keyword) => keywords.includes(keyword.toUpperCase()))) continue
      if ((standIn.excludedKeywords ?? []).some((keyword) => keywords.includes(keyword.toUpperCase()))) continue
      found.add(standIn.unit)
      visit(standIn.unit)
    }
  }
  for (const unit of units) visit(unit)
  return [...found]
}

function reverse(map: ReadonlyMap<string, string>) {
  const found = new Map<string, string[]>()
  for (const [key, id] of map) found.set(id, [...(found.get(id) ?? []), key])
  return found
}
