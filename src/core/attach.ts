import { remember, uniqueBy } from './collections'
import { normalizedName, withoutFactionPrefix } from './name'
import type { EvaluationError, Selection } from './roster'
import { sameText } from './text'
import { matchesKeywordSelector } from './keywords'

export type Attachment = {
  kind: 'leader' | 'support'
  targets: string[]
  /** Hosts taken only in some armies, unsettled until {@link inArmy}. */
  conditional?: AttachmentCondition[]
  /** Admits a host holding every keyword of a set and none it excludes; only settled conditions give these. */
  holding?: KeywordSet[]
  /** Hosts admitted only while both units hold `keyword`; only settled conditions give these. */
  sharing?: { keyword: string; targets: string[]; keywords?: string[] }[]
  /** Bodyguards it leads beside one other leader, never one of its own. */
  besideAnother?: BesideAnother[]
  /** Units it joins as part of them, outside the leader and support roles, in place of `targets`. */
  joins?: AttachmentJoin[]
  /**
   * The VS Data units each normalized host name stands for, where a list's book reads records by VS Data ID, since two armies' datasheets
   * can share a name, as Sanctifiers do.
   */
  hostUnits?: Readonly<Record<string, readonly string[]>>
  /**
   * Hosts it joins in a role a rule it holds names, whatever its own, as Murdermind lets its bearer support Destroyers; `roleOn` reads
   * these first.
   */
  roles?: { kind: Attachment['kind']; targets: string[] }[]
}

export type HostRole = Attachment['kind'] | 'joins'

export type KeywordSet = { keywords: string[]; excluded?: string[] }

/** The other leader must be one of `besideNames` or hold one of `besideKeywords`, where given. */
export type BesideAnother = { targets: string[]; besideNames?: string[]; besideKeywords?: string[] }

/**
 * Units a unit joins as part of them: those named, those holding every keyword, or `anyHost`, once a leader holding every `ledBy` keyword
 * leads them, beside no other joined unit holding one of `exclusive`.
 */
export type AttachmentJoin = { targets?: string[]; keywords?: string[]; anyHost?: true; ledBy?: string[]; exclusive?: string[] }

/** Who a datasheet may join by its VS Data record, each host named as the catalogue names its datasheets. */
export type VsAttachment = {
  /** Absent where the record names hosts only in some armies. */
  kind?: Attachment['kind']
  targets: string[]
  conditional?: AttachmentCondition[]
  named: string[]
  besideAnother?: BesideAnother[]
  joins?: AttachmentJoin[]
  /** As a bodyguard, what it takes beyond the core one leader and one support unit. */
  capacity?: VsCapacity
  hostUnits?: Record<string, string[]>
}

/**
 * The second leader is taken only once it fields `startingStrength` models; `distinct` allows no two the same, and each limit at most
 * `maximum` holding every keyword.
 */
export type VsCapacity = {
  leader?: number
  support?: number
  startingStrength?: number
  distinct?: true
  limits?: { keywords: string[]; maximum: number }[]
}

/** Hosts a unit takes only in some armies; until {@link inArmy} settles them, every one is admitted. */
export type AttachmentCondition = {
  kind: Attachment['kind']
  targets?: string[]
  /** A host must hold every one, as `BATTLELINE`, `IMPERIUM` and `INFANTRY` for an Inquisitor. */
  keywords?: string[]
  excludedKeywords?: string[]
  /** Groups of entry or Detachment ids, of each of which the army must hold one. */
  requires?: string[][]
  excludes?: string[]
  /** A keyword the unit and its host must both hold, as a Mark of Chaos in Pactbound Zealots. */
  shared?: string
  /** Selectors the unit itself must match one of, as a Leader-beast joins Neurogaunts only while INFANTRY. */
  bearerKeywords?: string[]
  /** Wargear it must carry one of, as a Champion of Titan leads Paladins only in Terminator Armour. */
  wargear?: string[]
  /** Wargear it must carry none of, as the same Champion leads Strike Squads only without it. */
  withoutWargear?: string[]
}

export type AttachmentLimits = Record<Attachment['kind'], number> & {
  categories: Record<string, { name: string; maximum: number }>
  /** More of a kind once the unit fields this many models, as twenty Kroot Carnivores take a second Leader. */
  growths?: { kind: Attachment['kind']; models: number; more: number }[]
  /** No two of its attached units are the same datasheet. */
  distinct?: true
  /** At most `maximum` attached units hold every one of `keywords`, as one COMMAND SQUAD among two Leaders. */
  keywordLimits?: { keywords: string[]; maximum: number }[]
}

/** Each datasheet's VS Data record by the entry ID the list holds it by (`attachmentIndexFor`). */
export type AttachmentIndex = { attachments?: Readonly<Record<string, VsAttachment>> }

/**
 * What a VS pick holds of its own, read from VS Data rather than a catalogue tree; hosts its selections add come from its claims alone.
 */
export type OwnSelections = {
  models: () => number
  claims?: () => readonly UpgradeClaim[]
  /** The wargear it carries once its choices apply, where known. */
  carries?: () => readonly string[]
}

/** `kind` is the role its rule's title gives, and `enhancement` marks the unit's selected Enhancement. */
export type UpgradeClaim = { kind?: Attachment['kind']; claim: AttachmentClaim; enhancement?: true }

const isOwn = (selection: Selection | OwnSelections): selection is OwnSelections => !('id' in selection)

/**
 * Undefined where no one knows the wargear, which refuses nothing; a catalogue selection names none without its tree, so it carries none.
 */
export function carriedNamesOf(selection: Selection | OwnSelections | undefined): string[] | undefined {
  if (!selection) return undefined
  if (!isOwn(selection)) return []
  return selection.carries ? [...selection.carries()] : undefined
}

/** A unit with no VS Data record joins only the hosts its held rules claim. */
export function attachmentOf(entryId: string, index: AttachmentIndex, selection?: Selection | OwnSelections): Attachment | null {
  const read = vsReading(index.attachments?.[entryId])
  if (!selection || !isOwn(selection)) return read
  const claims = selection.claims?.() ?? []
  const upgrades = claims.filter(({ claim }) => claim.replaces || claim.bearerKeywords)
  // A claim that only adds hosts gives them where it names their role or is the selected Enhancement's (Kaptin's Hat); any other rule's
  // hosts may be ones its record allows only in some armies (a Master of Executions' Legionaries).
  const added = claims
    .filter(({ claim, enhancement }) => !claim.replaces && !claim.bearerKeywords && (claim.kind || enhancement))
    .map(({ claim }) => claim)
  return withAddedHosts(upgrades.length ? withUpgradeClaims(read, upgrades) : read, added, read)
}

/**
 * Adds each claimed host once, in the role its claim names, else the unit's own, else the first claim's or Leader; a host its record
 * names only in some armies, by `before` or the conditions left, keeps that condition.
 */
function withAddedHosts(read: Attachment | null, added: readonly AttachmentClaim[], before: Attachment | null): Attachment | null {
  const conditioned = new Set(
    [...(before?.conditional ?? []), ...(read?.conditional ?? [])].flatMap((condition) => condition.targets ?? []).map(normalizedName),
  )
  const base = read ?? { kind: added.find((claim) => claim.kind)?.kind ?? 'leader', targets: [] }
  const plain = (claim: AttachmentClaim) => claim.names.filter((name) => !conditioned.has(normalizedName(name)))
  // A claim that names its role stays out of `targets`, even for its unit's own role, since `inArmy` settles a conditional unit's role
  // from them.
  const targets = added.filter((claim) => !claim.kind).flatMap(plain)
  const roles = added.flatMap((claim) => (!claim.kind || !plain(claim).length ? [] : [{ kind: claim.kind, targets: plain(claim) }]))
  if (!targets.length && !roles.length) return read
  return {
    ...base,
    targets: uniqueNormalizedNames([...base.targets, ...targets]),
    ...(roles.length ? { roles: [...(base.roles ?? []), ...roles] } : {}),
  }
}

/** A replacing claim swaps every host the bearer had for its own. */
function withUpgradeClaims(read: Attachment | null, upgrades: readonly UpgradeClaim[]) {
  const replaced = upgrades.some(({ claim }) => claim.replaces)
  const base: Attachment = replaced || !read ? { kind: read?.kind ?? upgrades[0]!.kind ?? 'leader', targets: [] } : read
  const plain = upgrades.filter(({ claim }) => !claim.bearerKeywords).flatMap(({ claim }) => claim.names)
  const conditional = upgrades.flatMap(({ kind, claim }) =>
    claim.bearerKeywords ? [{ kind: kind ?? base.kind, targets: claim.names, bearerKeywords: claim.bearerKeywords }] : [],
  )
  return {
    ...base,
    targets: uniqueNormalizedNames([...base.targets, ...plain]),
    ...(base.conditional || conditional.length ? { conditional: [...(base.conditional ?? []), ...conditional] } : {}),
  }
}

/** A unit that joins others as part of them takes neither role; any other takes its record's, else its first condition's. */
function vsReading(vsData: VsAttachment | undefined): Attachment | null {
  if (vsData?.joins)
    return { kind: 'support', targets: [], joins: [...vsData.joins], ...(vsData.hostUnits ? { hostUnits: vsData.hostUnits } : {}) }
  const conditional = vsData?.conditional ?? []
  if (!vsData || (!vsData.targets.length && !conditional.length)) return null
  return {
    kind: vsData.kind ?? conditional[0]!.kind,
    targets: uniqueNormalizedNames(vsData.targets),
    ...(conditional.length ? { conditional } : {}),
    ...(vsData.besideAnother ? { besideAnother: vsData.besideAnother } : {}),
    ...(vsData.hostUnits ? { hostUnits: vsData.hostUnits } : {}),
  }
}

/**
 * `replaces` drops the list the bearer's datasheet gives, `bearerKeywords` limits which bearers it counts for, and `kind` is the role a
 * VS Data fact gives it.
 */
export type AttachmentClaim = {
  names: string[]
  replaces?: true
  bearerKeywords?: string[]
  kind?: Attachment['kind']
}

const uniqueNormalizedNames = (values: readonly string[]) => uniqueBy(values, normalizedName)

/**
 * By name or by the keywords the host holds in this list, as Tempestus Scions are Battleline only while Bridgehead Strike and its Warlord
 * say so.
 */
export function admitsHost(attachment: Attachment, hostName: string, hostKeywords?: readonly string[], hostUnit?: string): boolean {
  const host = normalizedName(hostName)
  // A name the record types stands only for its units, where the host's own is known (`hostUnits`).
  const units = hostUnit ? attachment.hostUnits?.[host] : undefined
  const standsFor = !units || units.includes(hostUnit!)
  const named = (targets: readonly string[] = []) => standsFor && normalizedNames(targets).has(host)
  const held = heldKeywords(hostKeywords ?? [])
  const holds = (keywords: readonly string[] = [], excluded: readonly string[] = []) =>
    keywords.length > 0 &&
    [...heldKeywords(keywords)].every((keyword) => held.has(keyword)) &&
    ![...heldKeywords(excluded)].some((keyword) => held.has(keyword))
  return (
    named(attachment.targets) ||
    (attachment.roles ?? []).some((role) => named(role.targets)) ||
    (attachment.holding ?? []).some((set) => holds(set.keywords, set.excluded)) ||
    (attachment.joins ?? []).some((join) => join.anyHost || named(join.targets) || holds(join.keywords)) ||
    // A host whose keywords are not known is not refused for one it may hold.
    (attachment.sharing ?? []).some(
      (entry) => (!hostKeywords || held.has(heldKeyword(entry.keyword))) && (named(entry.targets) || holds(entry.keywords)),
    ) ||
    // Unsettled, a host any army lets the unit join is admitted, as an imported list's groups are read before its army is.
    (attachment.conditional ?? []).some((condition) => named(condition.targets) || holds(condition.keywords, condition.excludedKeywords))
  )
}

const heldKeyword = (keyword: string) => withoutFactionPrefix(normalizedName(keyword))

/** Cached because the builder judges every unit of a list against every datasheet of its book after each edit. */
const normalizedLists = new WeakMap<readonly string[], ReadonlySet<string>>()
const heldLists = new WeakMap<readonly string[], ReadonlySet<string>>()
const normalizedNames = (names: readonly string[]) => remember(normalizedLists, names, () => new Set(names.map(normalizedName)))
const heldKeywords = (keywords: readonly string[]) => remember(heldLists, keywords, () => new Set(keywords.map(heldKeyword)))

/**
 * The role a held rule names for that host, else `joins` where the unit joins it, else its own; legality, refusals, cards and frozen rows
 * all read this one decision.
 */
export function roleOn(attachment: Attachment, host: Pick<AttachmentParty, 'name' | 'keywords' | 'vsUnit'>): HostRole {
  const hostUnits = attachment.hostUnits ? { hostUnits: attachment.hostUnits } : {}
  const typed = attachment.roles?.find((role) => admitsHost({ ...role, ...hostUnits }, host.name, host.keywords, host.vsUnit))
  return typed?.kind ?? (attachment.joins ? 'joins' : attachment.kind)
}

const roleOfParty = (party: AttachmentParty, host: AttachmentParty) => party.attachment && roleOn(party.attachment, host)

/** For a host not yet in the list, which may still take the keyword a condition asks both units to share, as a Mark of Chaos. */
export function beforeHostChoices(attachment: Attachment): Attachment {
  if (!attachment.sharing) return attachment
  const { sharing, ...rest } = attachment
  const holding = [...(rest.holding ?? []), ...sharing.flatMap((entry) => (entry.keywords ? [{ keywords: entry.keywords }] : []))]
  return {
    ...rest,
    targets: uniqueNormalizedNames([...rest.targets, ...sharing.flatMap((entry) => entry.targets)]),
    ...(holding.length ? { holding } : {}),
  }
}

export type AttachmentParty = {
  name: string
  attachment: Attachment | null
  attachmentLimits?: AttachmentLimits
  attachmentCategories?: readonly string[]
  keywords?: readonly string[]
  /** The VS Data unit its book names it as, checked against `Attachment.hostUnits`. */
  vsUnit?: string
}

export type AttachmentRefusal<T> =
  | { rule: 'host' }
  | { rule: 'leaderless' }
  | { rule: 'full'; limit: number; holder: T }
  | { rule: 'category'; name: string; maximum: number }
  | { rule: 'exclusive'; holder: T }

export function attachmentPartyOf(entryId: string, index: AttachmentIndex, selection?: Selection | OwnSelections) {
  const attachment = attachmentOf(entryId, index, selection)
  const limits = bodyguardLimitsOf(index.attachments?.[entryId]?.capacity)
  const models = selection && limits.growths && isOwn(selection) ? selection.models() : 0
  const grown = (kind: Attachment['kind']) =>
    limits[kind] +
    (limits.growths ?? []).reduce((more, growth) => more + (growth.kind === kind && models >= growth.models ? growth.more : 0), 0)
  return {
    attachment,
    attachmentLimits: { ...limits, leader: grown('leader'), support: grown('support') },
    attachmentCategories: attachment ? [`id:${entryId}`] : [],
  }
}

/** The core one Leader and one Support unit, with VS Data's `capacity` laid over them. */
function bodyguardLimitsOf(capacity: VsCapacity | undefined): AttachmentLimits {
  if (!capacity) return { leader: 1, support: 1, categories: {} }
  const { leader = 1, support = 1, startingStrength, distinct, limits: keywordLimits = [] } = capacity
  return {
    leader: startingStrength ? 1 : leader,
    support,
    categories: {},
    ...(startingStrength && leader > 1 ? { growths: [{ kind: 'leader' as const, models: startingStrength, more: leader - 1 }] } : {}),
    ...(distinct ? { distinct } : {}),
    ...(keywordLimits.length ? { keywordLimits } : {}),
  }
}

/** Whether `attachment` lets its unit lead `host` beside `partner`, the other leader there. */
const leadsBeside = (attachment: Attachment | null | undefined, host: AttachmentParty, partner: AttachmentParty) =>
  (attachment?.besideAnother ?? []).some(
    (entry) =>
      entry.targets.some((target) => sameText(target, host.name)) &&
      ((!entry.besideNames && !entry.besideKeywords) ||
        (entry.besideNames ?? []).some((name) => sameText(name, partner.name)) ||
        (entry.besideKeywords ?? []).some((keyword) => holdsKeyword(partner, keyword))),
  )

/** A unit whose keywords are not known is not refused for one. */
const holdsKeyword = (party: AttachmentParty, keyword: string) => !party.keywords || heldKeywords(party.keywords).has(heldKeyword(keyword))

function joinRefusals<T extends AttachmentParty>(
  joins: readonly AttachmentJoin[],
  joiner: AttachmentParty,
  host: AttachmentParty,
  occupants: readonly T[],
  companions: readonly AttachmentParty[],
): AttachmentRefusal<T>[] {
  const hostUnits = joiner.attachment?.hostUnits
  const fitting = joins.filter((join) =>
    admitsHost({ kind: 'support', targets: [], joins: [join], ...(hostUnits ? { hostUnits } : {}) }, host.name, host.keywords, host.vsUnit),
  )
  if (!fitting.length) return [{ rule: 'host' }]
  // "Led by a CRYPTEK model" is met by any attached character holding the keywords, as a Cryptek is a Support unit.
  const attached = companions.filter((other) => (roleOfParty(other, host) ?? 'joins') !== 'joins')
  const led = fitting.filter(
    (join) => !join.ledBy || attached.some((leader) => join.ledBy!.every((keyword) => holdsKeyword(leader, keyword))),
  )
  if (!led.length) return [{ rule: 'leaderless' }]
  // Only a unit already joined shuts another out, so a clash is said once.
  const joined = occupants.filter((other) => other !== joiner && roleOfParty(other, host) === 'joins')
  const excludes = (exclusive: readonly string[] | undefined, other: AttachmentParty) =>
    Boolean(other.keywords && exclusive?.some((keyword) => holdsKeyword(other, keyword)))
  const clashOf = (join: AttachmentJoin) =>
    joined.find((other) => excludes(join.exclusive, other) || other.attachment!.joins!.some((theirs) => excludes(theirs.exclusive, joiner)))
  if (led.some((join) => !clashOf(join))) return []
  return [{ rule: 'exclusive', holder: clashOf(led[0]!) as T }]
}

/**
 * The menus and the list's errors both ask this, so they always agree; `companions` is everything attached, since a Leader may be listed
 * after a unit that joins only a host it leads.
 */
export function attachmentRefusals<T extends AttachmentParty>(
  joiner: AttachmentParty & { attachment: Attachment },
  host: AttachmentParty,
  occupants: readonly T[],
  companions: readonly AttachmentParty[] = occupants,
): AttachmentRefusal<T>[] {
  const { attachment } = joiner
  // A unit that joins another as part of it takes no leader or support place, unless a rule it holds names its role there.
  const role = roleOn(attachment, host)
  if (role === 'joins') return joinRefusals<T>(attachment.joins!, joiner, host, occupants, companions)
  const refusals: AttachmentRefusal<T>[] = []
  if (!admitsHost(attachment, host.name, host.keywords, host.vsUnit)) refusals.push({ rule: 'host' })
  const limits = host.attachmentLimits ?? { leader: 1, support: 1, categories: {} }
  const same = occupants.filter((other) => roleOfParty(other, host) === role)
  // Either leader's right to lead beside the other makes room for both.
  const partner = role === 'leader' && same.length === 1 ? same[0]! : undefined
  const beside =
    partner !== undefined &&
    limits.leader < 2 &&
    !sameText(partner.name, joiner.name) &&
    (leadsBeside(attachment, host, partner) || leadsBeside(partner.attachment, host, joiner))
  const allowed = Math.max(limits[role], beside ? 2 : 0)
  const twin = limits.distinct ? same.find((other) => sameText(other.name, joiner.name)) : undefined
  if (twin) return [...refusals, { rule: 'full', limit: 1, holder: twin }]
  if (same.length >= allowed) return [...refusals, { rule: 'full', limit: allowed, holder: same[0]! }]
  const fullCategory = (joiner.attachmentCategories ?? []).flatMap((category) => {
    const limit = limits.categories[category]
    return limit && occupants.filter((other) => other.attachmentCategories?.includes(category)).length >= limit.maximum ? [limit] : []
  })[0]
  if (fullCategory) refusals.push({ rule: 'category', ...fullCategory })
  const attached = occupants.filter((other) => roleOfParty(other, host) !== 'joins')
  const fullKeywords = (limits.keywordLimits ?? []).find(
    ({ keywords, maximum }) =>
      keywords.every((keyword) => holdsKeyword(joiner, keyword) && joiner.keywords) &&
      attached.filter((other) => other.keywords && keywords.every((keyword) => holdsKeyword(other, keyword))).length >= maximum,
  )
  if (fullKeywords) refusals.push({ rule: 'category', name: titleCaseKeywords(fullKeywords.keywords), maximum: fullKeywords.maximum })
  return refusals
}

const titleCaseKeywords = (keywords: readonly string[]) =>
  keywords.map((keyword) => keyword.toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase())).join(' ')

/**
 * `position` tells copies of one datasheet apart: `unattached` where the unit must be attached and isn't, `link` where the list refuses a
 * link it makes.
 */
export type ListAttachmentError = EvaluationError & { position: number; kind: 'unattached' | 'link' }

export function attachmentErrors(...args: Parameters<typeof listAttachmentErrors>): EvaluationError[] {
  return listAttachmentErrors(...args).map(({ position: _position, kind: _kind, ...error }) => error)
}

export function listAttachmentErrors(
  units: readonly { entryId: string; attachedTo?: number }[],
  index: AttachmentIndex,
  selections: readonly (Selection | OwnSelections | undefined)[] = [],
  keywords: readonly (readonly string[] | undefined)[] = [],
  detachmentIds: readonly string[] = [],
  unitNames: readonly (string | undefined)[] = [],
  unitIds: readonly (string | undefined)[] = [],
): ListAttachmentError[] {
  const army = armyIds(
    units.map((unit) => unit.entryId),
    detachmentIds,
  )
  const parties = units.map((unit, position): AttachmentParty => {
    const party = attachmentPartyOf(unit.entryId, index, selections[position])
    return {
      name: unitNames[position] ?? unit.entryId,
      ...(unitIds[position] ? { vsUnit: unitIds[position] } : {}),
      keywords: keywords[position],
      ...party,
      attachment: inArmy(party.attachment, army, keywords[position], carriedNamesOf(selections[position])),
    }
  })
  const occupants = new Map<number, AttachmentParty[]>()
  return units.flatMap((unit, position) => {
    const said = (kind: ListAttachmentError['kind']) => (message: string) => ({
      entryId: unit.entryId,
      entryName: parties[position]!.name,
      message,
      position,
      kind,
    })
    if (unit.attachedTo === undefined) return unattachedErrors(parties[position]!).map(said('unattached'))
    return linkErrors(position, unit.attachedTo, units, parties, occupants).map(said('link'))
  })
}

/**
 * Core rules: a Support unit must be attached to a Bodyguard unit, while a Leader may stand alone; a unit that joins others as part of
 * them and finds none only sits the battle out.
 */
function unattachedErrors({ attachment }: AttachmentParty): string[] {
  return !attachment?.joins && attachment?.kind === 'support' ? ['must be attached to a Bodyguard unit'] : []
}

/** A unit no refusal shuts out takes its place among `occupants`, beside which the units listed after it are judged. */
function linkErrors(
  position: number,
  attachedTo: number,
  units: readonly { attachedTo?: number }[],
  parties: readonly AttachmentParty[],
  occupants: Map<number, AttachmentParty[]>,
): string[] {
  if (attachedTo === position) return ['cannot be attached to itself']
  const host = parties[attachedTo]
  if (!host) return ['names a missing attachment target']
  const { attachment } = parties[position]!
  if (!attachment) return ['cannot be attached to another unit']
  const joiner = { ...parties[position]!, attachment }
  const already = occupants.get(attachedTo) ?? []
  const companions = parties.filter((_, at) => at !== position && units[at]!.attachedTo === attachedTo)
  const refusals = attachmentRefusals(joiner, host, already, companions)
  if (!refusals.some((refusal) => refusal.rule === 'full' || refusal.rule === 'category' || refusal.rule === 'exclusive'))
    occupants.set(attachedTo, [...already, joiner])
  return refusals.map((refusal) => errorMessage(refusal, roleOn(attachment, host), host.name))
}

/**
 * Its record's role, or the other where the army's conditions or a held rule give it, as Cato Sicarius supports Victrix Honour Guard
 * beside Marneus Calgar.
 */
export function attachmentRoleInArmy(
  entryId: string,
  index: AttachmentIndex,
  selection: Selection | OwnSelections | undefined,
  army: ReadonlySet<string>,
  host: Pick<AttachmentParty, 'name' | 'keywords' | 'vsUnit'>,
  keywords?: readonly string[],
): HostRole | null {
  const read = inArmy(attachmentOf(entryId, index, selection), army, keywords, carriedNamesOf(selection))
  return read && roleOn(read, host)
}

function errorMessage(refusal: AttachmentRefusal<{ name: string }>, role: HostRole, hostName: string): string {
  switch (refusal.rule) {
    case 'host':
      return role === 'joins' ? `cannot join ${hostName}` : `cannot be attached to ${hostName}`
    case 'leaderless':
      return `cannot join ${hostName} without the character it needs`
    case 'exclusive':
      return `cannot join ${hostName}, which ${refusal.holder.name} has already joined`
    case 'category':
      return `cannot be attached to ${hostName}, which already has ${refusal.maximum} ${refusal.name}`
    case 'full': {
      const other = refusal.holder.name
      if (role === 'leader') {
        return refusal.limit === 1
          ? `cannot lead ${hostName}, which is already led by ${other}`
          : `cannot lead ${hostName}, which already has ${refusal.limit} Leaders`
      }
      return refusal.limit === 1
        ? `cannot support ${hostName}, which is already supported by ${other}`
        : `cannot support ${hostName}, which already has ${refusal.limit} Support units`
    }
  }
}

/** The ids an attachment's conditions ask about: each unit by the ID its list holds it by, and its Detachments. */
export function armyIds(entryIds: readonly string[], detachmentIds: readonly string[] = []): Set<string> {
  return new Set([...detachmentIds, ...entryIds])
}

/** `army` holds entry and Detachment ids, `keywords` the unit's own, and `carried` the wargear this copy carries. */
export function inArmy<T extends Attachment | null>(
  attachment: T,
  army: ReadonlySet<string>,
  keywords?: readonly string[],
  carried?: readonly string[],
): T {
  if (!attachment?.conditional) return attachment
  const { conditional = [], ...rest } = attachment
  // A unit whose keywords or wargear are not known is not refused for one it may hold.
  const held = keywords && new Set(keywords.map(heldKeyword))
  const carrying = carried && new Set(carried.map(normalizedName))
  const holding = conditional.filter(
    (condition) =>
      (condition.requires ?? []).every((group) => group.some((id) => army.has(id))) &&
      !(condition.excludes ?? []).some((id) => army.has(id)) &&
      (condition.shared === undefined || !held || held.has(heldKeyword(condition.shared))) &&
      (!condition.bearerKeywords || !keywords || condition.bearerKeywords.some((selector) => matchesKeywordSelector(selector, keywords))) &&
      (!condition.wargear || !carrying || condition.wargear.some((name) => carrying.has(normalizedName(name)))) &&
      !(carrying && (condition.withoutWargear ?? []).some((name) => carrying.has(normalizedName(name)))),
  )
  // A unit that joins only under conditions takes the role of those that hold, as Cato Sicarius leads Victrix Honour Guard without
  // Marneus Calgar and supports them beside him.
  const kind =
    !rest.targets.length && !holding.some((condition) => condition.kind === rest.kind) ? (holding[0]?.kind ?? rest.kind) : rest.kind
  const own = holding.filter((condition) => condition.kind === kind)
  const targets = uniqueNormalizedNames([
    ...rest.targets,
    ...own.flatMap((condition) => (condition.shared ? [] : (condition.targets ?? []))),
  ])
  const holdingKeywords = own.flatMap((condition) =>
    condition.shared || !condition.keywords
      ? []
      : [{ keywords: condition.keywords, ...(condition.excludedKeywords ? { excluded: condition.excludedKeywords } : {}) }],
  )
  const sharing = own.flatMap((condition) =>
    condition.shared
      ? [{ keyword: condition.shared, targets: condition.targets ?? [], ...(condition.keywords ? { keywords: condition.keywords } : {}) }]
      : [],
  )
  return {
    ...rest,
    kind,
    targets,
    ...(holdingKeywords.length ? { holding: holdingKeywords } : {}),
    ...(sharing.length ? { sharing } : {}),
  } as T
}
