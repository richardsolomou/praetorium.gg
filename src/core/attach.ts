import { uniqueBy } from './collections'
import { normalizedName, withoutFactionPrefix } from './name'
import type { EvaluationError, Selection } from './roster'
import { sameText } from './text'
import { matchesKeywordSelector } from './keywords'

/** Who a unit may join, and in which role, as its VS Data record and the rules it holds say. */
export type Attachment = {
  kind: 'leader' | 'support'
  targets: string[]
  /** Keyword phrases the text names, which a list's own rules can hand to other units. */
  keywords?: string[]
  requiresLeader?: true
  /** The other role the ability takes depending on the army, as Cato Sicarius leads unless the army includes Marneus Calgar. */
  swap?: AttachmentSwap
  /** Hosts taken only in some armies, which {@link inArmy} settles. */
  conditional?: AttachmentCondition[]
  /** Keyword sets a host holding every keyword of, and none it excludes, is admitted, which settled conditions give. */
  holding?: KeywordSet[]
  /** Hosts admitted only while both units hold `keyword`, which settled conditions give. */
  sharing?: { keyword: string; targets: string[]; keywords?: string[] }[]
  /** Bodyguards it leads beside one other leader, never one of its own; `beside` names what that other may be. */
  besideAnother?: BesideAnother[]
  /** Units it joins as part of them, outside the leader and support roles, in place of `targets`. */
  joins?: AttachmentJoin[]
  /**
   * The VS Data units each host name stands for, by its normalized name, where a list's book reads its records by VS Data
   * ID (`attachmentIndexFor`): a host of that name is admitted only as one of them, as another army's Sanctifiers and a
   * book's own share a name.
   */
  hostUnits?: Readonly<Record<string, readonly string[]>>
  /**
   * Hosts it joins in a role a rule it holds names (VS Data's `role`), whatever its own role or joins, as Murdermind lets
   * its bearer support Destroyers. `roleOn` reads each host's role from these first.
   */
  roles?: { kind: Attachment['kind']; targets: string[] }[]
}

/** The place a unit takes in the unit it joins: a Leader's, a Support unit's, or one joined as part of it. */
export type HostRole = Attachment['kind'] | 'joins'

/** Keywords a unit holds every one of, and none of `excluded`. */
export type KeywordSet = { keywords: string[]; excluded?: string[] }

/** Bodyguards in `targets` it leads beside another leader, which must be one of `besideNames` or hold one of `besideKeywords` where given. */
export type BesideAnother = { targets: string[]; besideNames?: string[]; besideKeywords?: string[] }

/**
 * Units a unit joins as part of them: those named, those holding every keyword, or any where it gives neither (`anyHost`),
 * once a leader holding every `ledBy` keyword leads them, beside no other joined unit holding one of `exclusive`.
 */
export type AttachmentJoin = { targets?: string[]; keywords?: string[]; anyHost?: true; ledBy?: string[]; exclusive?: string[] }

/**
 * Who a datasheet may join by its VS Data attachment record, each host named as the catalogue names its datasheets. VS
 * Data decides every host, in any role or army: the catalogue's own reading adds only the hosts `catalogueHosts` keeps.
 */
export type VsAttachment = {
  /** The role of `targets`, absent where the record names hosts only in some armies. */
  kind?: Attachment['kind']
  targets: string[]
  conditional?: AttachmentCondition[]
  named: string[]
  besideAnother?: BesideAnother[]
  joins?: AttachmentJoin[]
  /** As a bodyguard, the attachments it takes beyond the core one leader and one support unit. */
  capacity?: VsCapacity
  /**
   * The catalogue's hosts VS Data does not name stay: all of them where its record is incomplete, or these, which the unit's
   * own selection unlocks.
   */
  catalogueHosts?: true | string[]
  /** Hosts ruled from the datasheet that VS Data refuses even where `catalogueHosts` keeps the catalogue's others. */
  refused?: string[]
  /** The catalogue's second-Leader raises naming it stay, as VS Data's record could not type who it leads beside. */
  catalogueRaises?: true
  /** The VS Data units each host name stands for (`Attachment.hostUnits`), where a book's index reads them. */
  hostUnits?: Record<string, string[]>
}

/**
 * A bodyguard's `leader` and `support` units, the second leader taken only once it fields `startingStrength` models; no
 * two the same where `distinct`, and at most `maximum` holding every keyword of each limit.
 */
export type VsCapacity = {
  leader?: number
  support?: number
  startingStrength?: number
  distinct?: true
  limits?: { keywords: string[]; maximum: number }[]
}

/** Hosts a unit takes only in some armies, until {@link inArmy} settles them; unsettled, every one is admitted. */
export type AttachmentCondition = {
  kind: Attachment['kind']
  targets?: string[]
  /** Keywords a host holding every one of is admitted, as `BATTLELINE`, `IMPERIUM` and `INFANTRY` are for an Inquisitor. */
  keywords?: string[]
  /** Keywords a host admitted by `keywords` must hold none of. */
  excludedKeywords?: string[]
  /** Groups of entry or Detachment ids, of each of which the army must hold one. */
  requires?: string[][]
  /** Entry or Detachment ids the army must hold none of. */
  excludes?: string[]
  /** A keyword the unit and its host must both hold, as a Mark of Chaos in Pactbound Zealots. */
  shared?: string
  /** Keyword selectors the unit itself must match one of, as a Leader-beast joins Neurogaunts only while INFANTRY. */
  bearerKeywords?: string[]
  /** Wargear the unit must carry one of, by name, as a Champion of Titan leads Paladins only in Terminator Armour. */
  wargear?: string[]
  /** Wargear the unit must carry none of, by name, as the same Champion leads Strike Squads only without it. */
  withoutWargear?: string[]
}

/** `kind` while the army does (`present`) or does not hold a unit with entry or keyword `id`. */
export type AttachmentSwap = { kind: Attachment['kind']; id: string; present: boolean }
export type AttachmentLimits = Record<Attachment['kind'], number> & {
  categories: Record<string, { name: string; maximum: number }>
  /**
   * A higher limit while every unit in `when` is attached, as a Noxious Blightbringer lets Poxwalkers take a second Leader
   * and the Visarch beside Yvraine lets a Ynnari unit take both. A limit raised several ways has a raise for each.
   */
  raises?: { kind: Attachment['kind']; maximum: number; when: string[] }[]
  /** More of a kind once the unit fields this many models, as twenty Kroot Carnivores take a second Leader. */
  growths?: { kind: Attachment['kind']; models: number; more: number }[]
  /** No two of its attached units the same datasheet. */
  distinct?: true
  /** At most `maximum` of its attached units holding every one of `keywords`, as one COMMAND SQUAD among two Leaders. */
  keywordLimits?: { keywords: string[]; maximum: number }[]
}

/**
 * The attachment records a list's book checks its units against (`attachmentIndexFor`): each datasheet's VS Data record
 * by the entry ID the list holds it by.
 */
export type AttachmentIndex = { attachments?: Readonly<Record<string, VsAttachment>> }

/**
 * What a VS pick holds of its own, read from VS Data rather than a catalogue tree: its size, for the capacity a bodyguard
 * gains as it grows, the attachment claims of the rules it holds, and the wargear it carries: the hosts its selections add
 * come from these claims alone.
 */
export type OwnSelections = {
  models: () => number
  /** The attachment claims of the rules it holds, as a VS pick's upgrades. */
  claims?: () => readonly UpgradeClaim[]
  /** The names of the wargear it carries once its choices apply, where they are known. */
  carries?: () => readonly string[]
}

/**
 * An attachment claim a unit holds through an upgrade, with the role its rule's title gives it where it has one, and
 * `enhancement` where the rule is the unit's selected Enhancement's.
 */
export type UpgradeClaim = { kind?: Attachment['kind']; claim: AttachmentClaim; enhancement?: true }

const isOwn = (selection: Selection | OwnSelections): selection is OwnSelections => !('id' in selection)

/**
 * The names of the wargear a unit carries, as a condition on its own wargear asks: what a VS pick reports; undefined where
 * no one knows, which refuses nothing. A catalogue selection names no wargear without the catalogue tree, so it carries
 * none.
 */
export function carriedNamesOf(selection: Selection | OwnSelections | undefined): string[] | undefined {
  if (!selection) return undefined
  if (!isOwn(selection)) return []
  return selection.carries ? [...selection.carries()] : undefined
}

/**
 * Which units this entry may be attached to: its VS Data record's hosts (`vsReading`), and, given a VS pick's own
 * selections, the hosts the rules it holds claim. A unit with no record joins none of its own accord.
 */
export function attachmentOf(entryId: string, index: AttachmentIndex, selection?: Selection | OwnSelections): Attachment | null {
  const read = vsReading(index.attachments?.[entryId])
  if (!selection || !isOwn(selection)) return read
  const claims = selection.claims?.() ?? []
  const upgrades = claims.filter(({ claim }) => claim.replaces || claim.bearerKeywords)
  // A claim that only adds hosts gives them where it names their role (VS Data's `role`), whatever rule holds it, and
  // where it is the pick's selected Enhancement's (Kaptin's Hat). Any other held rule's, as a unit ability adding hosts
  // its record allows only in some armies (a Master of Executions' Legionaries), stays as it was.
  const added = claims
    .filter(({ claim, enhancement }) => !claim.replaces && !claim.bearerKeywords && (claim.kind || enhancement))
    .map(({ claim }) => claim)
  return withAddedHosts(upgrades.length ? withUpgradeClaims(read, upgrades) : read, added, read)
}

/**
 * The attachment with the hosts held claims add, each once: in the role a claim names, else in the unit's own, a unit that
 * joins none taking the role its first claim names, or the Leader role. A host taken in another role than the unit's own,
 * or by a unit that joins units as part of them, is one of its `roles`. A host its record names only in some armies keeps
 * that condition (a Detachment, a shared Mark, the unit's own wargear), so it is not added unconditionally: read against
 * the record's conditions, `before`, as well as those left once a replacing rule has cleared them.
 */
function withAddedHosts(read: Attachment | null, added: readonly AttachmentClaim[], before: Attachment | null): Attachment | null {
  const conditioned = new Set(
    [...(before?.conditional ?? []), ...(read?.conditional ?? [])].flatMap((condition) => condition.targets ?? []).map(normalizedName),
  )
  const base = read ?? { kind: added.find((claim) => claim.kind)?.kind ?? 'leader', targets: [] }
  const plain = (claim: AttachmentClaim) => claim.names.filter((name) => !conditioned.has(normalizedName(name)))
  // A claim that names its role keeps it apart from `targets`, even its unit's own role: `inArmy` reads `targets` to
  // settle a conditional unit's role in the army, which a held rule's hosts must not change.
  const targets = added.filter((claim) => !claim.kind).flatMap(plain)
  const roles = added.flatMap((claim) => (!claim.kind || !plain(claim).length ? [] : [{ kind: claim.kind, targets: plain(claim) }]))
  if (!targets.length && !roles.length) return read
  return {
    ...base,
    targets: uniqueNormalizedNames([...base.targets, ...targets]),
    ...(roles.length ? { roles: [...(base.roles ?? []), ...roles] } : {}),
  }
}

/** The attachment with its upgrades' claims laid over it: a replacing claim swaps every host the bearer had for its own. */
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

/**
 * The attachment VS Data's record gives: a unit that joins others as part of them takes neither role; any other the role
 * its record types, else its first condition's. A record naming no host joins none.
 */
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

/** The attachment a datasheet page shows: its record's, with every host it takes in some army among its targets. */
export function referenceAttachmentOf(entryId: string, index: AttachmentIndex): Attachment | null {
  const attachment = attachmentOf(entryId, index)
  return attachment && { ...attachment, targets: referenceHostsOf(attachment) }
}

/** Every host a reading names in some army, as it names them: its targets, then its conditions' and its joins'. */
const referenceHostsOf = (attachment: Attachment) =>
  uniqueNormalizedNames([
    ...attachment.targets,
    ...(attachment.conditional ?? []).flatMap((condition) => condition.targets ?? []),
    ...(attachment.joins ?? []).flatMap((join) => join.targets ?? []),
  ])

/**
 * Who a Leader or Support ability says its model can join, as its words list them. An upgrade's claim `replaces` the
 * list its bearer's datasheet gives rather than adding to it, and counts only for a bearer matching `bearerKeywords`.
 * `kind` is the role a VS Data fact gives it, where the rule says so rather than its title.
 */
export type AttachmentClaim = {
  names: string[]
  requiresLeader?: true
  replaces?: true
  bearerKeywords?: string[]
  kind?: Attachment['kind']
}

const uniqueNormalizedNames = (values: readonly string[]) => uniqueBy(values, normalizedName)

/**
 * Whether a unit may take this attachment: by name, or by the keywords it holds in
 * this list. A Tempestus Scions unit is Battleline only while Bridgehead Strike and
 * its Warlord say so, which no datasheet link records.
 */
export function admitsHost(attachment: Attachment, hostName: string, hostKeywords?: readonly string[], hostUnit?: string): boolean {
  // A name the record types stands only for its units, where the host's own is known (`hostUnits`).
  const standsFor = (target: string) => {
    const units = hostUnit ? attachment.hostUnits?.[normalizedName(target)] : undefined
    return !units || units.includes(hostUnit!)
  }
  const named = (targets: readonly string[] = []) => targets.some((target) => sameText(target, hostName) && standsFor(target))
  const held = new Set((hostKeywords ?? []).map(heldKeyword))
  const holds = (keywords: readonly string[] = [], excluded: readonly string[] = []) =>
    keywords.length > 0 &&
    keywords.every((keyword) => held.has(heldKeyword(keyword))) &&
    !excluded.some((keyword) => held.has(heldKeyword(keyword)))
  return (
    named(attachment.targets) ||
    (attachment.roles ?? []).some((role) => named(role.targets)) ||
    (attachment.keywords ?? []).some((phrase) => phrase.split(' ').every((word) => held.has(word))) ||
    (attachment.holding ?? []).some((set) => holds(set.keywords, set.excluded)) ||
    (attachment.joins ?? []).some((join) => join.anyHost || named(join.targets) || holds(join.keywords)) ||
    // A host whose keywords are not known is not refused for a keyword it may hold.
    (attachment.sharing ?? []).some(
      (entry) => (!hostKeywords || held.has(heldKeyword(entry.keyword))) && (named(entry.targets) || holds(entry.keywords)),
    ) ||
    // Unsettled, a host any army lets the unit join is admitted, as an imported list's groups are read before its army is.
    (attachment.conditional ?? []).some((condition) => named(condition.targets) || holds(condition.keywords, condition.excludedKeywords))
  )
}

const heldKeyword = (keyword: string) => withoutFactionPrefix(normalizedName(keyword))

/**
 * The place `attachment` takes in `host`: the role a rule it holds names for that host (`roles`), else one joined as part
 * of it where it joins units, else its own. Legality, its refusals, the list's card and its frozen rows all read this one
 * decision, so a unit that leads one host and supports another takes the right place in each.
 */
export function roleOn(attachment: Attachment, host: Pick<AttachmentParty, 'name' | 'keywords' | 'vsUnit'>): HostRole {
  const hostUnits = attachment.hostUnits ? { hostUnits: attachment.hostUnits } : {}
  const typed = attachment.roles?.find((role) => admitsHost({ ...role, ...hostUnits }, host.name, host.keywords, host.vsUnit))
  return typed?.kind ?? (attachment.joins ? 'joins' : attachment.kind)
}

/** The place a list's unit takes in its host, where it is attached to one (`roleOn`). */
const roleOfParty = (party: AttachmentParty, host: AttachmentParty) => party.attachment && roleOn(party.attachment, host)

/**
 * The attachment as judged against a host not yet in the list, which may still take the keyword a settled condition asks
 * both units to share, as a Chosen unit added in Pactbound Zealots takes its Mark of Chaos once fielded.
 */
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

/** What judging an attachment reads of one unit in a list. */
export type AttachmentParty = {
  name: string
  attachment: Attachment | null
  attachmentLimits?: AttachmentLimits
  attachmentCategories?: readonly string[]
  /** The unit's keyword names in this list. */
  keywords?: readonly string[]
  /** A maximum of zero on `associations`: the datasheet joins nothing. */
  unattachable?: true
  /** The VS Data unit it is, as its list's book names it, which a host name standing for other units doesn't admit. */
  vsUnit?: string
}

export type AttachmentRefusal<T> =
  | { rule: 'host' }
  | { rule: 'leaderless' }
  | { rule: 'unattachable' }
  | { rule: 'full'; limit: number; holder: T }
  | { rule: 'category'; name: string; maximum: number }
  | { rule: 'exclusive'; holder: T }

/** The attachment facts of a datasheet in a list, read once for both judging and the client. */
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

/** A bodyguard's limits: the core one Leader and one Support unit, with VS Data's `capacity` for it laid over them. */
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

/** Whether a unit holds a keyword in this list, or might: one whose keywords are not known is not refused for it. */
const holdsKeyword = (party: AttachmentParty, keyword: string) =>
  !party.keywords || party.keywords.some((held) => heldKeyword(held) === heldKeyword(keyword))

/** Why a unit may not join `host` as part of it: no join of its admits the host, or its leader, or a unit joined there already. */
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
  // "Led by a CRYPTEK model" is met by whatever attached character holds the keywords, a Cryptek being a Support unit.
  const attached = companions.filter((other) => (roleOfParty(other, host) ?? 'joins') !== 'joins')
  const led = fitting.filter(
    (join) => !join.ledBy || attached.some((leader) => join.ledBy!.every((keyword) => holdsKeyword(leader, keyword))),
  )
  if (!led.length) return [{ rule: 'leaderless' }]
  // Only a unit already joined shuts another out, either's exclusive keywords held by the other, so a clash is said once.
  const joined = occupants.filter((other) => other !== joiner && roleOfParty(other, host) === 'joins')
  const excludes = (exclusive: readonly string[] | undefined, other: AttachmentParty) =>
    Boolean(other.keywords && exclusive?.some((keyword) => holdsKeyword(other, keyword)))
  const clashOf = (join: AttachmentJoin) =>
    joined.find((other) => excludes(join.exclusive, other) || other.attachment!.joins!.some((theirs) => excludes(theirs.exclusive, joiner)))
  if (led.some((join) => !clashOf(join))) return []
  return [{ rule: 'exclusive', holder: clashOf(led[0]!) as T }]
}

/**
 * Every rule that stops `joiner` joining `host`, beside the units already counted against its limits.
 *
 * The attach menus and the list's errors both ask this, so a menu never offers a
 * pairing the list then calls illegal. A full host or category ends the judgement,
 * since the joiner is then not counted among the host's occupants. A Leader may be
 * listed after the Support unit that needs it, so `companions` is everything attached.
 */
export function attachmentRefusals<T extends AttachmentParty>(
  joiner: AttachmentParty & { attachment: Attachment },
  host: AttachmentParty,
  occupants: readonly T[],
  companions: readonly AttachmentParty[] = occupants,
): AttachmentRefusal<T>[] {
  const { attachment } = joiner
  // A unit that joins another as part of it takes no place among its leader and support units, unless a rule it holds
  // names its role there, which keeps that role's limit.
  const role = roleOn(attachment, host)
  if (role === 'joins')
    return [
      ...joinRefusals<T>(attachment.joins!, joiner, host, occupants, companions),
      ...(joiner.unattachable ? [{ rule: 'unattachable' as const }] : []),
    ]
  const refusals: AttachmentRefusal<T>[] = []
  if (!admitsHost(attachment, host.name, host.keywords, host.vsUnit)) refusals.push({ rule: 'host' })
  if (
    attachment.requiresLeader &&
    !companions.some(
      (other) => roleOfParty(other, host) === 'leader' && admitsHost(other.attachment!, host.name, host.keywords, host.vsUnit),
    )
  ) {
    refusals.push({ rule: 'leaderless' })
  }
  if (joiner.unattachable) refusals.push({ rule: 'unattachable' })
  const limits = host.attachmentLimits ?? { leader: 1, support: 1, categories: {} }
  const same = occupants.filter((other) => roleOfParty(other, host) === role)
  // A raise counts everything attached, as a Warlock Conclave the official app lists after both the Leaders it makes room for.
  const named = new Set([joiner, ...occupants, ...companions].flatMap((party) => party.attachmentCategories ?? []))
  const raised = (limits.raises ?? []).filter(
    (raise) => raise.kind === role && raise.maximum > limits[role] && raise.when.every((key) => named.has(key)),
  )
  // A second leader that may lead beside the first, or that the first may lead beside, makes room for both.
  const partner = role === 'leader' && same.length === 1 ? same[0]! : undefined
  const beside =
    partner !== undefined &&
    limits.leader < 2 &&
    !sameText(partner.name, joiner.name) &&
    (leadsBeside(attachment, host, partner) || leadsBeside(partner.attachment, host, joiner))
  const allowed = Math.max(limits[role], ...raised.map((raise) => raise.maximum), beside ? 2 : 0)
  // A datasheet that raises the limit says two of the same Leader still cannot share a unit, which the data does not record.
  const twin = raised.length || limits.distinct ? same.find((other) => sameText(other.name, joiner.name)) : undefined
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
 * An attachment error at the list's position `position`, which a reader that tells copies of one datasheet apart reads
 * before errors are said once: `unattached` where the unit must be attached and isn't, `link` where the list refuses a
 * link it makes.
 */
export type ListAttachmentError = EvaluationError & { position: number; kind: 'unattached' | 'link' }

/** A list's attachment errors, each said where it stands (`listAttachmentErrors`). */
export function attachmentErrors(...args: Parameters<typeof listAttachmentErrors>): EvaluationError[] {
  return listAttachmentErrors(...args).map(({ position: _position, kind: _kind, ...error }) => error)
}

/** Every attachment error in a list, each at the position of the unit it is about, with its kind. */
export function listAttachmentErrors(
  units: readonly { entryId: string; attachedTo?: number }[],
  index: AttachmentIndex,
  selections: readonly (Selection | OwnSelections | undefined)[] = [],
  /** Each unit's keyword names in this list, by position. */
  keywords: readonly (readonly string[] | undefined)[] = [],
  detachmentIds: readonly string[] = [],
  /** Each unit's name in this list, by position. */
  unitNames: readonly (string | undefined)[] = [],
  /** Each unit's VS Data unit, by position, as the list's book names it (`AttachmentParty.vsUnit`). */
  unitIds: readonly (string | undefined)[] = [],
): ListAttachmentError[] {
  const army = armyIds(
    units.map((unit) => unit.entryId),
    detachmentIds,
  )
  const parties = units.map((unit, position): AttachmentParty => {
    // Each unit reads its VS Data record and its own selections, its held Enhancement's hosts included.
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
 * Why a unit the list attaches to none may not stand alone. Core rules: each Support unit in a roster must be attached to
 * a Bodyguard unit; a Leader may stand alone. A unit that joins another as part of it and finds none to join takes no
 * part in the battle, which leaves the list legal.
 */
function unattachedErrors({ attachment }: AttachmentParty): string[] {
  return !attachment?.joins && attachment?.kind === 'support' ? ['must be attached to a Bodyguard unit'] : []
}

/**
 * Why the unit at `position` may not join the unit at `attachedTo`, as the list attaches it. A unit no refusal shuts out
 * of its host takes its place among `occupants`, beside which the units listed after it are judged.
 */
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
 * The place a list's unit takes in `host` in its army, as the list's check reads it (`listAttachmentErrors`, `roleOn`): its
 * record's role, or the other where the army swaps it, as Cato Sicarius supports Victrix Honour Guard beside Marneus
 * Calgar, or where a rule it holds names its role there; none where it attaches to none. A unit whose keywords are not
 * given is not refused a role for them.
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
      return role === 'joins'
        ? `cannot join ${hostName} without the character it needs`
        : `cannot support ${hostName} without an attached Leader`
    case 'exclusive':
      return `cannot join ${hostName}, which ${refusal.holder.name} has already joined`
    case 'unattachable':
      return 'allows no attachments'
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

/**
 * The ids an army's units answer to, and its Detachments, which an attachment's swap and conditions ask about: each unit
 * by the ID its list holds it by, which VS Data's conditions name, as Cato Sicarius supports beside Marneus Calgar.
 */
export function armyIds(entryIds: readonly string[], detachmentIds: readonly string[] = []): Set<string> {
  return new Set([...detachmentIds, ...entryIds])
}

/** Every role the attachment can take, its own first, as a reference page lists Cato Sicarius both leading and supporting. */
export const attachmentRoles = (attachment: Attachment): Attachment['kind'][] =>
  attachment.swap && attachment.swap.kind !== attachment.kind ? [attachment.kind, attachment.swap.kind] : [attachment.kind]

/**
 * The attachment as this army has it, its swap and conditions settled. `army` holds the army's entry, keyword and
 * Detachment ids; `keywords` are the unit's own, which a condition both units must share asks about; `carried` the names
 * of the wargear this copy carries, which a condition on its own wargear asks about.
 */
export function inArmy<T extends Attachment | null>(
  attachment: T,
  army: ReadonlySet<string>,
  keywords?: readonly string[],
  carried?: readonly string[],
): T {
  if (!attachment?.swap && !attachment?.conditional) return attachment
  const { swap, conditional = [], ...rest } = attachment
  const swapped = swap && army.has(swap.id) === swap.present ? swap.kind : rest.kind
  // A unit whose keywords or wargear are not known is not refused for a keyword or wargear it may hold.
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
  // A unit that joins only under conditions takes the role of those that hold, as Cato Sicarius supports Victrix Honour
  // Guard beside Marneus Calgar and leads them without him.
  const kind =
    !rest.targets.length && !rest.keywords?.length && !holding.some((condition) => condition.kind === swapped)
      ? (holding[0]?.kind ?? swapped)
      : swapped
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
