import type { AttachmentData, ConditionalAttachment, VsDataDefinitions } from '../core/vsDataConstruction'

/** As part of the unit, outside the leader and support roles, by VS Data IDs. */
export type VsJoining = { units: string[]; keywords?: string[]; ledBy?: string[]; exclusive?: string[]; anyHost?: true }
/**
 * `units` are the hosts it names, those holding its keywords, and their stand-ins, by VS Data IDs.
 */
export type VsHostCondition = ConditionalAttachment & { units: string[] }

/**
 * By VS Data IDs: `hosts` hold in any roster, `conditional` only in some, and `joins` are the units
 * it joins as part of them.
 */
export type VsUnitAttachment = {
  unit: string
  /** A record that both leads and supports names neither. */
  role?: 'leads' | 'supports'
  bothRoles?: true
  hosts: string[]
  conditional: VsHostCondition[]
  joins?: VsJoining[]
  besideAnother: { units: string[]; besideUnits: string[]; besideKeywords?: string[] }[]
  capacity?: AttachmentData['capacity']
  /** False for a unit with no roster definition yet, or a gap where it names hosts. */
  complete: boolean
}

/** A gap in one of these leaves the host list incomplete. */
const HOST_FIELDS = new Set(['leads', 'supports', 'conditional', 'joins'])

const views = new WeakMap<VsDataDefinitions, (unit: string) => VsUnitAttachment | undefined>()

/** Undefined for a unit with no record, or one the rules version does not have. */
export function vsAttachmentView(definitions: VsDataDefinitions): (unit: string) => VsUnitAttachment | undefined {
  const existing = views.get(definitions)
  if (existing) return existing
  const read = new Map<string, VsUnitAttachment | undefined>()
  // A unit holds its models' keywords too, as Chaplain Grimaldus and the Command Squads are
  // CHARACTERs only by a model's.
  const keywordsOf = (unit: string) =>
    [
      ...(definitions.get('unit', unit)?.data.keywords ?? []),
      ...definitions.modelsOf(unit).flatMap((model) => model.data.keywords ?? []),
    ].map((keyword) => keyword.toUpperCase())
  const standIns = standInsOf(definitions)
  // Read only for a condition that takes hosts by keyword, as most rules versions' lists never need
  // it.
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
    // A bodyguard that stands in for one of its hosts, as "it can be attached to this unit instead"
    // says, takes it too.
    const instead = (named: readonly string[], role: 'leads' | 'supports') =>
      standingIn(named, role, keywords, standIns).filter((unit) => unit !== data.unit)
    const base = {
      unit: data.unit,
      ...(data.capacity ? { capacity: data.capacity } : {}),
      complete: Boolean(definitions.get('unit', data.unit)) && !record.gaps?.some((gap) => HOST_FIELDS.has(gap.field)),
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
    // An attachment takes one role in an army, so a record that leads some units and supports
    // others names no hosts.
    if (data.leads?.length && data.supports?.length) return { ...base, bothRoles: true, hosts: [], conditional: [], besideAnother: [] }
    const role = data.leads?.length ? 'leads' : data.supports?.length ? 'supports' : undefined
    return {
      ...base,
      ...(role ? { role } : {}),
      hosts: role ? [...data[role]!, ...instead(data[role]!, role)] : [],
      conditional: (data.conditional ?? []).map((entry) => {
        // A host taken by its keywords is named too, and brings the bodyguards that stand in for
        // it, as named hosts do.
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
    // A copied or Legends datasheet's attachment record publishes before its roster definition,
    // which may not exist yet.
    const record = !definitions.unavailable.has(unit) ? definitions.get('attachment', unit) : undefined
    const found = record ? attachmentOf(record.data, record.data) : undefined
    read.set(unit, found)
    return found
  }
  views.set(definitions, view)
  return view
}

/**
 * Only a record that lists every host says so, never one with a gap where it names hosts or one
 * that both leads and supports.
 */
export function vsLetsJoin(definitions: VsDataDefinitions, joiner: string, host: string): boolean {
  const attachment = vsAttachmentView(definitions)(joiner)
  if (!attachment?.complete || attachment.bothRoles) return false
  const joins = attachment.joins ?? []
  return (
    attachment.hosts.includes(host) ||
    attachment.conditional.some((entry) => entry.units.includes(host)) ||
    joins.some((join) => join.units.includes(host)) ||
    (joins.some((join) => join.anyHost) && !definitions.unavailable.has(host) && Boolean(definitions.get('unit', host)))
  )
}

type StandIn = { unit: string; role?: 'leads' | 'supports'; keywords?: string[]; excludedKeywords?: string[] }

/**
 * The bodyguards whose `insteadOf` names each unit, with the role and keywords they take a joiner
 * in.
 */
function standInsOf(definitions: VsDataDefinitions) {
  const found = new Map<string, StandIn[]>()
  for (const { data } of definitions.all('attachment'))
    for (const { units, ...entry } of data.insteadOf ?? [])
      for (const unit of units) found.set(unit, [...(found.get(unit) ?? []), { unit: data.unit, ...entry }])
  return found
}

/** Follows stand-ins of stand-ins in turn. */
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
