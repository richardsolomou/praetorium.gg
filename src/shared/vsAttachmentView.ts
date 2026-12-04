import type { AttachmentData, ConditionalAttachment, VsDataDefinitions } from '../core/vsDataConstruction'

/** A unit a joiner joins as part of it, outside the leader and support roles, by VS Data IDs. */
export type VsJoining = { units: string[]; keywords?: string[]; ledBy?: string[]; exclusive?: string[]; anyHost?: true }
/** A conditional host entry with its hosts by VS Data IDs: those it names, those holding its keywords, and their stand-ins. */
export type VsHostCondition = ConditionalAttachment & { units: string[] }

/**
 * Who a unit may join in the current rules version, read from its VS Data attachment record by VS Data's own IDs: the
 * hosts of its role in any roster (`hosts`), with the bodyguards that stand in for them; those only some rosters allow
 * (`conditional`); the units it joins as part of them (`joins`); and the bodyguards it leads beside another leader.
 */
export type VsUnitAttachment = {
  unit: string
  /** The role its record names, where it names one; a record that both leads and supports leaves both to the catalogue. */
  role?: 'leads' | 'supports'
  bothRoles?: true
  hosts: string[]
  conditional: VsHostCondition[]
  joins?: VsJoining[]
  besideAnother: { units: string[]; besideUnits: string[]; besideKeywords?: string[] }[]
  capacity?: AttachmentData['capacity']
  /** Whether the record lists every host: false for a unit with no roster definition yet, or a gap where it names hosts. */
  complete: boolean
  /** Hosts ruled out from the datasheet that the catalogue's reading never adds back (`RULED_REFUSALS`). */
  refused: string[]
  /** Whether the record has a gap where it names who the unit leads beside another leader. */
  unraised: boolean
}

/** The fields of an attachment record that name its hosts, which a gap in leaves the list incomplete. */
const HOST_FIELDS = new Set(['leads', 'supports', 'conditional', 'joins'])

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
export const RULED_REFUSALS: Readonly<Record<string, { hosts: readonly string[]; reason: string }>> = {
  'space-marines.champion-of-the-chapter': {
    hosts: ['black-templars.chaplain-grimaldus'],
    reason: 'Chaplain Grimaldus is a CHARACTER, which no Leader joins',
  },
  'space-marines.librarius-adept': {
    hosts: ['black-templars.chaplain-grimaldus'],
    reason: 'Chaplain Grimaldus is a CHARACTER, which no Leader joins',
  },
  'chaos-space-marines.exalted-champion-2': {
    hosts: ['drukhari.raider'],
    reason: 'the Raiders the Champion leads are no Drukhari Raider',
  },
  'chaos-space-marines.sorcerous-champion': {
    hosts: ['drukhari.raider'],
    reason: 'the Raiders the Champion leads are no Drukhari Raider',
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

const views = new WeakMap<VsDataDefinitions, (unit: string) => VsUnitAttachment | undefined>()

/**
 * Each unit's attachment record by VS Data IDs (`VsUnitAttachment`), read when first asked and kept with its definitions;
 * undefined for a unit with no record, or one the rules version does not have.
 */
export function vsAttachmentView(definitions: VsDataDefinitions): (unit: string) => VsUnitAttachment | undefined {
  const existing = views.get(definitions)
  if (existing) return existing
  const read = new Map<string, VsUnitAttachment | undefined>()
  // A unit holds its models' keywords too, as Chaplain Grimaldus and the Command Squads are CHARACTERs only by a model's.
  const keywordsOf = (unit: string) =>
    [
      ...(definitions.get('unit', unit)?.data.keywords ?? []),
      ...definitions.modelsOf(unit).flatMap((model) => model.data.keywords ?? []),
    ].map((keyword) => keyword.toUpperCase())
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
  const attachmentOf = (data: AttachmentData, record: { gaps?: { field: string }[] }): VsUnitAttachment => {
    const keywords = keywordsOf(data.unit)
    // A bodyguard that stands in for one of its hosts, as "it can be attached to this unit instead" says, takes it too.
    const instead = (named: readonly string[], role: 'leads' | 'supports') =>
      standingIn(named, role, keywords, standIns).filter((unit) => unit !== data.unit)
    const base = {
      unit: data.unit,
      ...(data.capacity ? { capacity: data.capacity } : {}),
      // A joiner VS Data has no roster definition of yet, as a copied Crucible datasheet, or whose record has a gap where it
      // names hosts, keeps the catalogue's hosts too; a record with no such gap lists every host.
      complete: Boolean(definitions.get('unit', data.unit)) && !record.gaps?.some((gap) => HOST_FIELDS.has(gap.field)),
      refused: [...(RULED_REFUSALS[data.unit]?.hosts ?? [])],
      unraised: Boolean(record.gaps?.some((gap) => gap.field === 'withAnotherLeader')),
    }
    if (data.joins?.length) {
      const joins = data.joins.map((join): VsJoining => {
        // A host joined by its keywords is named too, as a condition's are.
        const holders = join.keywords?.length ? holdingKeywords(join.keywords).filter((unit) => unit !== data.unit) : []
        return {
          units: [...(join.units ?? []), ...holders],
          ...(join.keywords?.length ? { keywords: join.keywords } : {}),
          ...(!join.units && !join.keywords ? { anyHost: true as const } : {}),
          ...(join.ledBy?.length ? { ledBy: join.ledBy } : {}),
          ...(join.exclusive?.length ? { exclusive: join.exclusive } : {}),
        }
      })
      return { ...base, hosts: [], conditional: [], joins, besideAnother: [] }
    }
    // An attachment takes one role in an army, so a record that leads some units and supports others stays the catalogue's.
    if (data.leads?.length && data.supports?.length) return { ...base, bothRoles: true, hosts: [], conditional: [], besideAnother: [] }
    const role = data.leads?.length ? 'leads' : data.supports?.length ? 'supports' : undefined
    return {
      ...base,
      ...(role ? { role } : {}),
      hosts: role ? [...data[role]!, ...instead(data[role]!, role)] : [],
      conditional: (data.conditional ?? []).map((entry) => {
        // A host taken by its keywords is named too, as the catalogue may not give it those keywords, and brings the
        // bodyguards that stand in for it, as named hosts do.
        const holders = entry.keywords ? holdingKeywords(entry.keywords, entry.excludedKeywords).filter((unit) => unit !== data.unit) : []
        const stoodIn = [...(entry.units ?? []), ...holders]
        return { ...entry, units: [...stoodIn, ...instead(stoodIn, entry.role)] }
      }),
      besideAnother: (data.withAnotherLeader ?? []).map((entry) => ({
        units: [...entry.units, ...instead(entry.units, 'leads')],
        besideUnits: entry.besideUnits ?? [],
        ...(entry.besideKeywords?.length ? { besideKeywords: entry.besideKeywords } : {}),
      })),
    }
  }
  const view = (unit: string) => {
    if (read.has(unit)) return read.get(unit)
    // A copied or Legends datasheet's attachment record publishes before its roster definition, which may not exist yet.
    const record = !definitions.unavailable.has(unit) ? definitions.get('attachment', unit) : undefined
    const found = record ? attachmentOf(record.data, record.data) : undefined
    read.set(unit, found)
    return found
  }
  views.set(definitions, view)
  return view
}

/**
 * Whether a unit's record says who it joins, so VS Data alone decides its hosts: it lists every host, takes one role, and
 * names some host. A record with gaps where it names hosts, one that both leads and supports, or one that names none,
 * as a stand-in's or a capacity alone, leaves them to the catalogue's reading.
 */
export const listsEveryHost = (attachment: VsUnitAttachment) =>
  attachment.complete && !attachment.bothRoles && Boolean(attachment.joins || attachment.hosts.length || attachment.conditional.length)

/**
 * Whether VS Data lets the unit `joiner` join the unit `host` in some roster: true or false where VS Data decides, undefined
 * where the catalogue's reading stands, as for a joiner with no record, a host VS Data neither fields nor names, a record
 * that does not list every host, one that both leads and supports, whose role in an army it doesn't say, or one that names
 * no host, as a stand-in's (where only its ruled refusals decide). These are the records the served index leaves to the
 * catalogue. A host taken by keyword is judged by its own keywords and its models', as the view reads them.
 */
export function vsDecidesUnitHost(definitions: VsDataDefinitions, joiner: string, host: string): boolean | undefined {
  const attachment = vsAttachmentView(definitions)(joiner)
  if (!attachment) return undefined
  if (!listsEveryHost(attachment)) return attachment.refused.includes(host) ? false : undefined
  const fielded = !definitions.unavailable.has(host) && Boolean(definitions.get('unit', host))
  const named =
    attachment.hosts.includes(host) ||
    attachment.conditional.some((entry) => entry.units.includes(host)) ||
    (attachment.joins ?? []).some((join) => join.units.includes(host))
  if (!fielded && !named) return undefined
  return named || (attachment.joins ?? []).some((join) => join.anyHost)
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
