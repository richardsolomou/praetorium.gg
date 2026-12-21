import { groupBy, remember, uniqueBy } from './collections'
import {
  type Association,
  type CatalogueIndex,
  compares,
  type Condition,
  type ConditionGroup,
  type Definition,
  definitionAndTarget,
  groupCounts,
  type InfoGroup,
  type Modifier,
  nameOf,
  type Profile,
  targetOf,
} from './catalogue'
import type { EvaluationError, Selection } from './evaluate'
import { normalizedName, withoutFactionPrefix } from './name'
import { sameText } from './text'
import { modelCountOf } from './unitSize'
import { matchesKeywordSelector } from './keywords'
import { readText } from './textFacts'

/** An ability titled "Leader" or a leading association establishes that role; other attachments default to support. */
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

const CLAIM = /can be attached to the following units?/i
const REQUIRES_LEADER = /^\s*\(which already have a Leader\)\s*:/i

const BULLETED = /(?:^|\n)\s*(?:■|-)\s*([^\n]+)/g

/** `^^**Immortals, Lychguard**^^` inline, including the source's inverted `^^**` closer. */
const EMPHASISED = /\^\^\*\*(.+?)(?:\*\*\^\^|\^\^\*\*)/s

const GENERIC_SUBSTITUTION =
  /if a character unit from your army with the leader ability can be attached to (?:an?|the) (.+?), it can be attached to this unit instead/gi

const attachmentCache = new WeakMap<
  CatalogueIndex,
  { read: WeakMap<Definition, Attachment | null>; merged: WeakMap<Definition, Attachment | null> }
>()
const substitutionCache = new WeakMap<CatalogueIndex, ReadonlyMap<string, readonly string[]>>()
const categoryTargetCache = new WeakMap<CatalogueIndex, readonly string[]>()
const datasheetCache = new WeakMap<CatalogueIndex, readonly Definition[]>()
const raiseHolderCache = new WeakMap<CatalogueIndex, ReadonlyMap<string, readonly Definition[]>>()
const modelCategoryCache = new WeakMap<CatalogueIndex, WeakMap<Definition, ReadonlySet<string>>>()
/** An association's targets by its answers about the unit's own selection, the only input that varies between calls. */
const associationTargetCache = new WeakMap<CatalogueIndex, WeakMap<Association, Map<string, string[]>>>()

export function attachmentLimitsOf(definition: Definition, index: CatalogueIndex): AttachmentLimits {
  const sources = definitionAndTarget(definition, index)
  const constraints = sources
    .flatMap((source) => source.constraints ?? [])
    .filter((constraint) => {
      return constraint.field === 'associations' && constraint.scope === 'self' && constraint.type === 'max'
    })
  const ofKind = (kind: Attachment['kind']) =>
    constraints.filter((constraint) => normalizedName(constraintName(constraint, index)) === kind)
  const maximum = (kind: Attachment['kind']) => {
    const limits = ofKind(kind).map((constraint) => constraint.value)
    return limits.length ? Math.min(...limits) : 1
  }
  const modifiers = sources.flatMap((source) => source.modifiers ?? [])
  const raises = (['leader', 'support'] as const).flatMap((kind) =>
    ofKind(kind).flatMap((constraint) =>
      modifiers.flatMap((modifier) => {
        if (modifier.field !== constraint.id || typeof modifier.value !== 'number') return []
        const raised = modifier.type === 'set' ? modifier.value : modifier.type === 'increment' ? constraint.value + modifier.value : null
        const alternatives = raised === null ? null : attachedAlternatives(modifier.conditions, modifier.conditionGroups, 'and')
        return (alternatives ?? []).map((when) => ({ kind, maximum: raised!, when }))
      }),
    ),
  )
  const growths = (['leader', 'support'] as const).flatMap((kind) =>
    ofKind(kind).flatMap((constraint) =>
      modifiers.flatMap((modifier) => {
        const models = modifier.field === constraint.id && modifier.type === 'increment' ? growingWith(modifier) : null
        return models !== null && typeof modifier.value === 'number' ? [{ kind, models, more: modifier.value }] : []
      }),
    ),
  )
  const categories: AttachmentLimits['categories'] = {}
  for (const constraint of constraints) {
    const name = constraintName(constraint, index)
    if (!name || normalizedName(name) === 'leader' || normalizedName(name) === 'support') continue
    const key = constraint.childId ? `id:${constraint.childId}` : `name:${normalizedName(name)}`
    const existing = categories[key]
    categories[key] = { name, maximum: Math.min(existing?.maximum ?? Number.POSITIVE_INFINITY, constraint.value) }
  }
  return {
    leader: maximum('leader'),
    support: maximum('support'),
    categories,
    ...(raises.length ? { raises } : {}),
    ...(growths.length ? { growths } : {}),
  }
}

/** The model count the modifier waits on the unit reaching, or null when it waits on anything else. */
function growingWith(modifier: Modifier): number | null {
  const [condition, ...others] = modifier.conditions ?? []
  if (!condition || others.length || modifier.conditionGroups?.length) return null
  const counted = condition.childId === 'model' && condition.field === 'selections' && condition.scope === 'self'
  if (!counted) return null
  return condition.type === 'atLeast' ? condition.value : condition.type === 'greaterThan' ? condition.value + 1 : null
}

/**
 * Each set of units whose attachment together meets these conditions, or null when they wait on anything else, as
 * Death Riders take a second Leader with their Commissar beside either Lord Marshal Dreir or Lord Solar Leontus.
 */
function attachedAlternatives(
  conditions: readonly Condition[] = [],
  groups: readonly ConditionGroup[] = [],
  type: ConditionGroup['type'],
): string[][] | null {
  const attached = (condition: Condition) =>
    condition.field === 'associations' &&
    condition.scope === 'self' &&
    Boolean(condition.childId) &&
    ((condition.type === 'atLeast' && condition.value === 1) || (condition.type === 'greaterThan' && condition.value === 0))
  const parts = [
    ...conditions.map((condition) => (attached(condition) ? [[`id:${condition.childId}`]] : null)),
    ...groups.map((group) => attachedAlternatives(group.conditions, group.conditionGroups, group.type)),
  ]
  if (!parts.length || parts.some((part) => part === null)) return null
  const known = parts as string[][][]
  return type === 'or'
    ? known.flat()
    : known.reduce<string[][]>((sets, part) => sets.flatMap((set) => part.map((more) => [...set, ...more])), [[]])
}

/** The ids and categories a host's association limits can name this unit by. */
function attachmentCategoriesOf(definition: Definition, index: CatalogueIndex): string[] {
  const sources = definitionAndTarget(definition, index)
  return [
    ...new Set(
      sources.flatMap((source) =>
        [{ targetId: source.id, name: undefined }, ...(source.categoryLinks ?? [])].flatMap((category) => [
          `id:${category.targetId}`,
          ...(category.name ? [`name:${normalizedName(category.name)}`] : []),
        ]),
      ),
    ),
  ]
}

const constraintName = (constraint: { childId?: string; childName?: string }, index: CatalogueIndex) =>
  constraint.childName ?? index.categories.get(constraint.childId ?? '')?.name ?? ''

/**
 * What a VS pick holds of its own, read from VS Data rather than a catalogue tree: its size, for the capacity a bodyguard
 * gains as it grows, the attachment claims of the rules it holds, and the wargear it carries. A catalogue association asks
 * about a tree's selections, which a VS pick has none of, so the hosts its selections add come from these claims alone.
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

/** What a catalogue tree holds of its own, which an association asks about the unit itself, as Murdermind on a Chronomancer. */
type TreeSelections = { holds: (childId: string | undefined, deep: boolean) => boolean }

const isOwn = (selection: Selection | OwnSelections): selection is OwnSelections => !('id' in selection)

const treeOf = (selection: Selection, index: CatalogueIndex): TreeSelections => ({
  holds: (childId, deep) => selectionHas(selection, childId, deep, index),
})

/**
 * The names of the wargear a unit carries, as a condition on its own wargear asks: every entry its catalogue tree
 * selects, or what a VS pick reports; undefined where no one knows, which refuses nothing.
 */
export function carriedNamesOf(selection: Selection | OwnSelections | undefined, index: CatalogueIndex): string[] | undefined {
  if (!selection) return undefined
  if (isOwn(selection)) return selection.carries ? [...selection.carries()] : undefined
  const carried: string[] = []
  const walk = (node: Selection) => {
    for (const child of node.selections ?? []) {
      const definition = index.definitions.get(child.id)
      if ((child.count ?? 1) > 0 && definition) carried.push(nameOf(definition, index.definitions))
      walk(child)
    }
  }
  walk(selection)
  return carried
}

/**
 * Which units this entry may be attached to, read out of its own ability text and,
 * given a selection, the associations that selection carries.
 *
 * Parsing prose is not a thing to do lightly, but for most entries the relationship
 * exists nowhere else: a sentence is what says a Plasmancer may join Immortals. Finding
 * nothing is therefore an ordinary answer, not a failure: a character with neither
 * simply cannot be attached, and every name that fails to match a datasheet is
 * dropped rather than guessed at.
 */
export function attachmentOf(definition: Definition, index: CatalogueIndex, selection?: Selection | OwnSelections): Attachment | null {
  const caches = cachesOf(index)
  const attachment = textAttachmentOf(definition, index)
  const vsData = vsAttachmentOf(definition, index)
  if (!selection) return remember(caches.merged, definition, () => withVsData(attachment, vsData, index))

  // A VS pick holds no catalogue selections for an association to ask about, so it reads the associations of its bare
  // datasheet, as the datasheet's page does; the hosts its Enhancement or allegiance add come from their rules' claims.
  const tree = isOwn(selection) ? { id: definition.id } : selection
  const associated = attachmentFromAssociations(definition, treeOf(tree, index), index)
  const claims = isOwn(selection) ? (selection.claims?.() ?? []) : upgradeClaimsOf(selection, index)
  const upgrades = claims.filter(({ claim }) => claim.replaces || claim.bearerKeywords)
  // A claim that only adds hosts gives them where it names their role (VS Data's `role`), whatever rule holds it, as the
  // catalogue's associations flatten them under the bearer's own role, and where it is a VS pick's selected Enhancement's
  // (Kaptin's Hat), since no catalogue association gives them once the catalogue is gone. Any other held rule's, as a unit
  // ability adding hosts its record allows only in some armies (a Master of Executions' Legionaries), stays as it was.
  const added = claims
    .filter(({ claim, enhancement }) => !claim.replaces && !claim.bearerKeywords && (claim.kind || (enhancement && isOwn(selection))))
    .map(({ claim }) => claim)
  const settled = (merged: Attachment | null) =>
    withAddedHosts(upgrades.length ? withUpgradeClaims(merged, upgrades) : merged, added, merged)
  if (!associated) return settled(remember(caches.merged, definition, () => withVsData(attachment, vsData, index)))
  const merged = withVsData(
    {
      kind: attachment?.kind ?? associated.kind,
      targets: uniqueNormalizedNames([...(attachment?.targets ?? []), ...associated.targets]),
      ...(attachment?.keywords ? { keywords: attachment.keywords } : {}),
      ...(attachment?.requiresLeader ? { requiresLeader: true as const } : {}),
      ...(attachment?.swap ? { swap: attachment.swap } : {}),
    },
    vsData && withUnlockedHosts(vsData, associated, attachmentFromAssociations(definition, treeOf({ id: definition.id }, index), index)),
    index,
  )
  return settled(merged)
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

/**
 * The attachment claims VS Data records for the upgrades a unit's catalogue tree holds, as a mount or armour changes who
 * its bearer may join; an upgrade's words alone claim nothing.
 */
function upgradeClaimsOf(selection: Selection, index: CatalogueIndex): UpgradeClaim[] {
  return (selection.selections ?? []).flatMap((child) => {
    const definition = index.definitions.get(child.id)
    const own = definition
      ? statements(definition, index).flatMap(([title, text]) => {
          const claim = readText(
            text,
            index.textFacts,
            () => null,
            (facts) => facts.attachment ?? null,
          )
          return claim ? [{ kind: attachmentKind(title), claim }] : []
        })
      : []
    return [...own, ...upgradeClaimsOf(child, index)]
  })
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

const cachesOf = (index: CatalogueIndex) => remember(attachmentCache, index, () => ({ read: new WeakMap(), merged: new WeakMap() }))

/** Who the datasheet's own Leader or Support text says it may join, before associations or VS Data. */
const textAttachmentOf = (definition: Definition, index: CatalogueIndex) =>
  remember(cachesOf(index).read, definition, () => findAttachment(definition, index))

const vsAttachmentOf = (definition: Definition, index: CatalogueIndex) =>
  index.attachments?.[definition.id] ?? index.attachments?.[targetOf(definition, index.definitions).id]

const vsHostCache = new WeakMap<CatalogueIndex, ReadonlySet<string>>()
const vsHostsOf = (index: CatalogueIndex) => remember(vsHostCache, index, () => new Set((index.attachmentHosts ?? []).map(normalizedName)))

/**
 * The names a catalogue host's text stands for, normalized: as printed, and as the datasheet that text names
 * (`datasheetNamedBy`), as VANGUARD VETERAN SQUAD names the Vanguard Veteran Squad [Legends]. A list's check and a
 * datasheet page judge a catalogue host by either, so a host VS Data defines is VS Data's to decide on both.
 */
export function catalogueHostNames(target: string, index: CatalogueIndex): string[] {
  const datasheet = datasheetNamedBy(target, index)
  return datasheet ? [normalizedName(target), normalizedName(datasheet)] : [normalizedName(target)]
}

/**
 * The datasheet name a catalogue host's text names: its own, or with a Legends or Crucible mark, or loosely; none where no
 * datasheet takes it. A list's check (`catalogueHostNames`) and a datasheet page (`referenceTargetsOf`) both read a host
 * through it, so the two agree on which datasheet a host's text names.
 */
function datasheetNamedBy(target: string, index: CatalogueIndex): string | undefined {
  const datasheetNames = datasheetNamesOf(index)
  return (
    ['', ' [legends]', ' [crucible]'].map((mark) => datasheetNames.exact.get(`${normalizedName(target)}${mark}`)).find(Boolean) ??
    datasheetNames.loose.get(looseName(target))
  )
}

/**
 * The catalogue's reading with VS Data's record laid over it: VS Data alone decides every host, so a datasheet it has no
 * unit for, as a Tactical Squad the rules version retires, takes no joiner by the catalogue's text. The catalogue's
 * reading stands only for the hosts the record keeps for it (`catalogueHosts`).
 */
function withVsData(read: Attachment | null, vsData: VsAttachment | undefined, index: CatalogueIndex): Attachment | null {
  const conditional = vsData?.conditional ?? []
  // A catalogue host is the datasheet its text names, as a datasheet page names it: VANGUARD VETERAN SQUAD is the Vanguard
  // Veteran Squad [Legends], a unit VS Data defines, so a record that lists every host without it leaves it out.
  const among = (set: ReadonlySet<string>, target: string) => catalogueHostNames(target, index).some((name) => set.has(name))
  // A unit that joins others as part of them takes neither role. The catalogue's hosts the record keeps for it stay,
  // under the record's exclusivity, as the leader and support readings keep theirs.
  if (vsData?.joins) {
    const kept = (read?.targets ?? []).filter((target) => keptForCatalogue(vsData, (set) => among(set, target)))
    const exclusive = [...new Set(vsData.joins.flatMap((join) => join.exclusive ?? []))]
    const catalogue = kept.length ? [{ targets: kept, ...(exclusive.length ? { exclusive } : {}) }] : []
    return {
      kind: 'support',
      targets: [],
      joins: [...vsData.joins, ...catalogue],
      ...(vsData.hostUnits ? { hostUnits: vsData.hostUnits } : {}),
    }
  }
  if (!vsData || (!vsData.targets.length && !conditional.length)) return read
  const granted = new Set(vsData.targets.map(normalizedName))
  // A ruled-out host stays out however the catalogue's text spells it, as "RAIDERS" names a Raider on a datasheet page.
  const refused = new Set((vsData.refused ?? []).map(looseName))
  // The catalogue's order first, as its datasheets print their hosts, then the hosts only VS Data gives.
  const kept = (read?.targets ?? []).filter(
    (target) => (keptForCatalogue(vsData, (set) => among(set, target)) || among(granted, target)) && !refused.has(looseName(target)),
  )
  return {
    kind: vsData.kind ?? read?.kind ?? conditional[0]!.kind,
    targets: uniqueNormalizedNames([...kept, ...vsData.targets]),
    ...(read?.keywords ? { keywords: read.keywords } : {}),
    ...(read?.requiresLeader ? { requiresLeader: true as const } : {}),
    ...(read?.swap ? { swap: read.swap } : {}),
    ...(conditional.length ? { conditional } : {}),
    ...(vsData.besideAnother ? { besideAnother: vsData.besideAnother } : {}),
    ...(vsData.hostUnits ? { hostUnits: vsData.hostUnits } : {}),
  }
}

/**
 * Whether VS Data lets the datasheet `joinerEntryId` join a host of this name and keywords, in any army: true or false
 * where VS Data decides, undefined where the catalogue's reading stands: for a joiner it has no record of, or a pair
 * `catalogueHosts` keeps. It reads entry IDs, so the attachment parity report asks it
 * of the catalogue's reading; the builder reads VS Data's records alone.
 */
export function vsDecidesHost(
  index: CatalogueIndex,
  joinerEntryId: string,
  hostName: string,
  hostKeywords?: readonly string[],
): boolean | undefined {
  const joiner = index.definitions.get(joinerEntryId)
  const vsData = joiner && vsAttachmentOf(joiner, index)
  if (!vsData) return undefined
  const host = normalizedName(hostName)
  if (vsData.catalogueHosts === true) return vsData.refused?.some((name) => normalizedName(name) === host) ? false : undefined
  if (keptForCatalogue(vsData, (set) => set.has(host))) return undefined
  const decided = withVsData(null, vsData, index)
  return Boolean(decided && admitsHost(decided, hostName, hostKeywords))
}

/**
 * VS Data's record with the hosts the unit's own selection unlocks kept as the catalogue reads them, as Murdermind lets a
 * Chronomancer support Destroyer Cult units: VS Data's records say nothing of a unit's selections.
 */
function withUnlockedHosts(vsData: VsAttachment, selected: Attachment, unselected: Attachment | null): VsAttachment {
  if (vsData.catalogueHosts === true) return vsData
  const before = new Set((unselected?.targets ?? []).map(normalizedName))
  const unlocked = selected.targets.filter((target) => !before.has(normalizedName(target)))
  return unlocked.length ? { ...vsData, catalogueHosts: [...(vsData.catalogueHosts ?? []), ...unlocked] } : vsData
}

/**
 * Whether the catalogue's reading of a host stands beside VS Data's record, by the names it may go by (`among`): a host
 * `catalogueHosts` lists, or any host an incomplete record neither names nor refuses. VS Data decides every other.
 */
function keptForCatalogue(vsData: VsAttachment, among: (hosts: ReadonlySet<string>) => boolean) {
  if (vsData.catalogueHosts === true) return !among(new Set([...vsData.named, ...(vsData.refused ?? [])].map(normalizedName)))
  return among(new Set((vsData.catalogueHosts ?? []).map(normalizedName)))
}

/**
 * The attachment a datasheet page shows: its ability text, or failing that its unselected associations, with every host
 * it takes in some army. Association targets are not shown alongside text because many name Legends and Crucible units
 * the printed datasheet does not.
 */
export function referenceAttachmentOf(definition: Definition, index: CatalogueIndex): Attachment | null {
  const attachment = referenceReadingOf(definition, index)
  return attachment && { ...attachment, targets: referenceTargetsOf(attachment, referenceHostsOf(attachment), index) }
}

/**
 * The attachment a datasheet page reads before it names its hosts: its ability text's reading, or failing that its
 * unselected associations', with VS Data laid over it where `index` serves it.
 */
export function referenceReadingOf(definition: Definition, index: CatalogueIndex): Attachment | null {
  // A datasheet without ability text reads its hosts from its associations, which only a selection reads.
  return textAttachmentOf(definition, index) ? attachmentOf(definition, index) : attachmentOf(definition, index, { id: definition.id })
}

/** Every host a reading names in some army, as it names them: its targets, then its conditions' and its joins'. */
export const referenceHostsOf = (attachment: Attachment) =>
  uniqueNormalizedNames([
    ...attachment.targets,
    ...(attachment.conditional ?? []).flatMap((condition) => condition.targets ?? []),
    ...(attachment.joins ?? []).flatMap((join) => join.targets ?? []),
  ])

/**
 * `hosts` of `attachment` named as a datasheet page names them. Ability text prints a host in capitals and without the
 * Legends or Crucible mark its datasheet's name carries, so each is named as its datasheet is, or as every datasheet it
 * names the start of; a keyword host reads as units of it.
 */
export function referenceTargetsOf(attachment: Attachment, hosts: readonly string[], index: CatalogueIndex): string[] {
  const datasheetNames = datasheetNamesOf(index)
  const keywords = new Set(attachment.keywords ?? [])
  const named = (target: string): string[] => {
    const name = datasheetNamedBy(target, index)
    if (name) return [name]
    const started = [...datasheetNames.exact].flatMap(([key, value]) => (key.startsWith(`${normalizedName(target)} with `) ? [value] : []))
    if (started.length) return started.toSorted()
    return [keywords.has(normalizedName(target)) ? `${target} units` : target]
  }
  return uniqueNormalizedNames(hosts.flatMap(named))
}

/** A name without spacing or plurals, as text prints "PLAGUE BEARERS" for Plaguebearers and "GUARDSMAN" for Guardsmen. */
export const looseName = (name: string) =>
  normalizedName(name)
    .split(' ')
    .map((word) => word.replace(/men$/, 'man').replace(/ies$/, 'y').replace(/s$/, ''))
    .join('')

const datasheetNameCache = new WeakMap<CatalogueIndex, { exact: ReadonlyMap<string, string>; loose: ReadonlyMap<string, string> }>()
const datasheetNamesOf = (index: CatalogueIndex) =>
  remember(datasheetNameCache, index, () => {
    const exact = new Map<string, string>()
    for (const entries of index.datasheets.values())
      for (const id of entries) {
        const datasheet = index.definitions.get(id)
        // A hidden datasheet is omitted from the reference, so a host only it answers to keeps its printed name.
        const name = datasheet && !datasheet.hidden && nameOf(datasheet, index.definitions)
        if (name && !exact.has(normalizedName(name))) exact.set(normalizedName(name), name)
      }
    // A loose name two datasheets share names neither.
    const byLoose = groupBy([...exact.values()], looseName)
    const loose = new Map([...byLoose].flatMap(([key, sharing]) => (sharing.length === 1 ? [[key, sharing[0]!]] : [])))
    return { exact, loose }
  })

const datasheetsOf = (index: CatalogueIndex) =>
  remember(datasheetCache, index, () =>
    [...new Set([...index.datasheets.values()].flatMap((entries) => [...entries]))]
      .map((id) => index.definitions.get(id))
      .filter((candidate): candidate is Definition => Boolean(candidate)),
  )

function attachmentFromAssociations(definition: Definition, own: TreeSelections, index: CatalogueIndex): Attachment | null {
  const sources = definitionAndTarget(definition, index)
  const associations = sources.flatMap((source) =>
    (source.associations ?? []).flatMap((association) => {
      const kind = associationKind(association)
      return kind && association.action === 'group' && association.childId === 'unit' ? [{ association, kind }] : []
    }),
  )
  if (!associations.length) return null

  const candidates = datasheetsOf(index)
  const byAssociation = remember(associationTargetCache, index, () => new WeakMap())
  const found: Attachment[] = []
  for (const { association, kind } of associations) {
    const byAnswers = remember(byAssociation, association, () => new Map<string, string[]>())
    const answers = selfAnswers(association, own).join('')
    const targets = remember(byAnswers, answers, () =>
      candidates
        .filter((candidate) => definitionHas(candidate, association.childId, index) && associationHolds(association, own, candidate, index))
        .map((candidate) => nameOf(candidate, index.definitions)),
    )
    if (targets.length) found.push({ kind, targets })
  }
  if (!found.length) return null
  return { kind: found[0]!.kind, targets: uniqueNormalizedNames(found.flatMap((attachment) => attachment.targets)) }
}

/** A required join under its own name (Loyal Protector) acts as a Support unit; optional retinue joins depend on who leads the host, which this does not model. */
const associationKind = (association: Association): Attachment['kind'] | null => {
  const name = association.name?.trim().toLowerCase()
  if (name === 'leading') return 'leader'
  if (name === 'supporting' || (association.min ?? 0) >= 1) return 'support'
  return null
}

function selfAnswers(group: Association | ConditionGroup, own: TreeSelections): number[] {
  return [
    ...(group.conditions ?? []).flatMap((condition) =>
      condition.field === 'selections' && condition.queryFromSelf
        ? [own.holds(condition.childId, condition.includeChildSelections === true) ? 1 : 0]
        : [],
    ),
    ...(group.conditionGroups ?? []).flatMap((nested) => selfAnswers(nested, own)),
  ]
}

function associationHolds(association: Association, own: TreeSelections, candidate: Definition, index: CatalogueIndex): boolean {
  const results = [
    ...(association.conditions ?? []).map((condition) => associationConditionHolds(condition, own, candidate, index)),
    ...(association.conditionGroups ?? []).map((group) => associationGroupHolds(group, own, candidate, index)),
  ]
  return results.length > 0 && results.every(Boolean)
}

function associationGroupHolds(group: ConditionGroup, own: TreeSelections, candidate: Definition, index: CatalogueIndex): boolean {
  const results = [
    ...(group.conditions ?? []).map((condition) => associationConditionHolds(condition, own, candidate, index)),
    ...(group.conditionGroups ?? []).map((nested) => associationGroupHolds(nested, own, candidate, index)),
  ]
  if (!results.length) return false
  const met = results.filter(Boolean).length
  if (group.type === 'and') return met === results.length
  if (group.type === 'or') return met > 0
  const counted = groupCounts(group.type, met, group.value)
  if (counted !== undefined) return counted
  if (group.type === 'count') return met >= (group.min ?? 0) && met <= (group.max ?? Number.POSITIVE_INFINITY)
  return false
}

function associationConditionHolds(condition: Condition, own: TreeSelections, candidate: Definition, index: CatalogueIndex): boolean {
  let measured: number
  if (condition.field === 'associations') measured = 0
  else if (condition.field !== 'selections') return false
  else if (condition.queryFromSelf) measured = own.holds(condition.childId, condition.includeChildSelections === true) ? 1 : 0
  else measured = definitionHas(candidate, condition.childId, index) ? 1 : 0

  if (condition.type === 'instanceOf') return measured > 0
  if (condition.type === 'notInstanceOf') return measured === 0
  return compares(condition.type, measured, condition.value) ?? false
}

function selectionHas(selection: Selection, childId: string | undefined, deep: boolean, index: CatalogueIndex): boolean {
  const definition = index.definitions.get(selection.id)
  if (definition && definitionHas(definition, childId, index)) return true
  return deep && Boolean(selection.selections?.some((child) => selectionHas(child, childId, true, index)))
}

function definitionHas(definition: Definition, childId: string | undefined, index: CatalogueIndex): boolean {
  if (!childId || childId === 'any') return true
  const target = targetOf(definition, index.definitions)
  if (childId === 'model-or-unit') return target.type === 'model' || target.type === 'unit'
  if (childId === 'model' || childId === 'unit' || childId === 'upgrade') return target.type === childId
  return (
    [definition, target].some(
      (source) => source.id === childId || source.categoryLinks?.some((category) => category.targetId === childId),
    ) || modelCategoriesOf(target, index).has(childId)
  )
}

/** Core rules 02.05.01: a unit has all the keywords of all its models, so a unit is matched by any model it can include. */
function modelCategoriesOf(unit: Definition, index: CatalogueIndex): ReadonlySet<string> {
  return remember(
    remember(modelCategoryCache, index, () => new WeakMap()),
    unit,
    () => {
      const found = new Set<string>()
      const visit = (entries: readonly Definition[]) => {
        for (const entry of entries) {
          const target = targetOf(entry, index.definitions)
          if (target.type === 'model') {
            for (const source of [entry, target]) for (const category of source.categoryLinks ?? []) found.add(category.targetId)
          } else if (target.type !== 'upgrade' && target.type !== 'unit')
            visit((entry === target ? [entry] : [entry, target]).flatMap(childrenOf))
        }
      }
      if (unit.type === 'unit') visit(childrenOf(unit))
      return found
    },
  )
}

const childrenOf = (definition: Definition): Definition[] => [
  ...(definition.selectionEntries ?? []),
  ...(definition.selectionEntryGroups ?? []),
  ...(definition.entryLinks ?? []),
]

function findAttachment(definition: Definition, index: CatalogueIndex): Attachment | null {
  for (const [title, text, modifiers] of statements(definition, index)) {
    const claim = readText(text, index.textFacts, attachmentClaim, (facts) => facts.attachment ?? null)
    if (!claim) continue
    const categorized = claim.names.flatMap((name) => [name, ...categoryTargets(name, index)])
    const keywords = claim.names.filter(isKeywordTarget).map(normalizedName)
    const substitutions = attachmentSubstitutions(index)
    const targets = categorized.flatMap((name) => [name, ...(substitutions.get(normalizedName(name)) ?? [])])
    const kind = attachmentKind(title)
    if (claim.bearerKeywords)
      return {
        kind,
        targets: [],
        conditional: [{ kind, targets: uniqueNormalizedNames(targets), bearerKeywords: claim.bearerKeywords }],
        ...(claim.requiresLeader ? { requiresLeader: true as const } : {}),
      }
    return {
      kind,
      targets: uniqueNormalizedNames(targets),
      ...(keywords.length ? { keywords } : {}),
      ...withSwap(modifiers),
      ...(claim.requiresLeader ? { requiresLeader: true as const } : {}),
    }
  }
  return null
}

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

export function attachmentClaim(text: string): AttachmentClaim | null {
  const claim = CLAIM.exec(text)
  if (!claim) return null
  const named = names(text)
  if (!named.length) return null
  return { names: named, ...(REQUIRES_LEADER.test(text.slice(claim.index + claim[0].length)) ? { requiresLeader: true as const } : {}) }
}

/** The units a text lets a Leader join this unit in place of. */
export function substitutedUnits(text: string): string[] {
  const readable = text.replaceAll(/[\^*]/g, '').replaceAll('\u00a0', ' ').replaceAll(/\s+/g, ' ')
  return [...readable.matchAll(GENERIC_SUBSTITUTION)].flatMap((match) => {
    const base = match[1]?.replace(/\s+unit$/i, '').trim()
    return base ? [base] : []
  })
}

function attachmentSubstitutions(index: CatalogueIndex) {
  return remember(substitutionCache, index, () => {
    const found = new Map<string, string[]>()
    for (const definition of index.definitions.values()) {
      const target = targetOf(definition, index.definitions)
      if (definition.type !== 'unit' && target.type !== 'unit') continue
      const substitute = nameOf(definition, index.definitions)
      for (const [, text] of statements(definition, index)) {
        for (const base of readText(text, index.textFacts, substitutedUnits, (facts) => facts.substitutes ?? [])) {
          const substitutes = found.get(normalizedName(base)) ?? []
          if (!substitutes.some((name) => sameText(name, substitute))) substitutes.push(substitute)
          found.set(normalizedName(base), substitutes)
        }
      }
    }
    return found
  })
}

const isKeywordTarget = (name: string) => normalizedName(name).split(' ').toSorted().join(' ') === 'battleline imperium infantry'

function categoryTargets(name: string, index: CatalogueIndex) {
  if (!isKeywordTarget(name)) return []
  const required = normalizedName(name).split(' ')

  return remember(categoryTargetCache, index, () => {
    const found: string[] = []
    for (const definition of index.definitions.values()) {
      const target = targetOf(definition, index.definitions)
      if (definition.type !== 'unit' && target.type !== 'unit') continue
      const categories = new Set(
        [...(definition.categoryLinks ?? []), ...(target.categoryLinks ?? [])].map((link) =>
          withoutFactionPrefix(normalizedName(link.name ?? '')),
        ),
      )
      if (required.every((category) => categories.has(category))) found.push(nameOf(definition, index.definitions))
    }
    return uniqueNormalizedNames(found)
  })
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

/**
 * Why a unit VS Data names no hosts for is illegal on its own, when the catalogue insists it joins one: a minimum on
 * `associations`, whose constraint carries the sentence to say.
 */
function attachmentRequirement(definition: Definition, index: CatalogueIndex): string | null {
  const sources = definitionAndTarget(definition, index)
  const required = sources
    .flatMap((source) => source.constraints ?? [])
    .find((constraint) => constraint.field === 'associations' && constraint.type === 'min' && constraint.value >= 1)
  if (!required) return null
  const name = nameOf(definition, index.definitions)
  return (
    required.message
      ?.replace(/^\{this\}\s+/, '')
      .replaceAll('{this}', name)
      .replace(/\.$/, '') ?? 'must be attached to another unit'
  )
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
export function attachmentPartyOf(definition: Definition, index: CatalogueIndex, selection?: Selection | OwnSelections) {
  const attachment = attachmentOf(definition, index, selection)
  const limits = withVsCapacity(bodyguardLimitsOf(definition, index), vsAttachmentOf(definition, index)?.capacity)
  const models = !selection || !limits.growths ? 0 : isOwn(selection) ? selection.models() : modelCountOf(selection, index)
  const grown = (kind: Attachment['kind']) =>
    limits[kind] +
    (limits.growths ?? []).reduce((more, growth) => more + (growth.kind === kind && models >= growth.models ? growth.more : 0), 0)
  const associationMax = definition.constraints
    ?.filter((constraint) => constraint.type === 'max' && constraint.field === 'associations')
    .map((constraint) => constraint.value)
  return {
    attachment,
    attachmentLimits: { ...limits, leader: grown('leader'), support: grown('support') },
    attachmentCategories: attachment ? attachmentCategoriesOf(definition, index) : [],
    ...(associationMax?.length && Math.min(...associationMax) < 1 ? { unattachable: true as const } : {}),
  }
}

/**
 * A bodyguard's limits before its VS Data `capacity`: for a unit VS Data defines, the core one Leader and one Support
 * unit, its joiners' `withAnotherLeader` making room for a second Leader, and the catalogue's raises only where a joiner
 * they wait on has no VS Data record or one that could not type it; the catalogue's for any other unit.
 */
function bodyguardLimitsOf(definition: Definition, index: CatalogueIndex): AttachmentLimits {
  const limits = attachmentLimitsOf(definition, index)
  if (!vsHostsOf(index).has(normalizedName(nameOf(definition, index.definitions)))) return limits
  const raises = (limits.raises ?? []).filter((raise) => raise.when.some((key) => !vsRaises(key, index)))
  return { leader: 1, support: 1, categories: {}, ...(raises.length ? { raises } : {}) }
}

/** Whether VS Data's records say whom each joiner holding `key`, an attached unit a raise waits on, leads beside. */
function vsRaises(key: string, index: CatalogueIndex): boolean {
  const holders = remember(raiseHolderCache, index, () => {
    const found = new Map<string, Definition[]>()
    for (const datasheet of datasheetsOf(index))
      for (const category of attachmentCategoriesOf(datasheet, index)) found.set(category, [...(found.get(category) ?? []), datasheet])
    return found
  }).get(key)
  return Boolean(
    holders?.every((holder) => {
      const vsData = vsAttachmentOf(holder, index)
      return Boolean(vsData?.named.length) && !vsData?.catalogueRaises
    }),
  )
}

/** The limits with VS Data's capacity for the bodyguard laid over them, their raises from attached units kept. */
function withVsCapacity(limits: AttachmentLimits, capacity: VsCapacity | undefined): AttachmentLimits {
  if (!capacity) return limits
  const { leader = 1, support = 1, startingStrength, distinct, limits: keywordLimits = [] } = capacity
  return {
    leader: startingStrength ? 1 : leader,
    support,
    categories: {},
    ...(limits.raises ? { raises: limits.raises } : {}),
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
  index: CatalogueIndex,
  selections: readonly (Selection | OwnSelections | undefined)[] = [],
  /** Each unit's keyword names in this list, by position. */
  keywords: readonly (readonly string[] | undefined)[] = [],
  detachmentIds: readonly string[] = [],
  /** Each unit's name in this list, by position, for a unit no catalogue datasheet stands for, as one only VS Data defines. */
  unitNames: readonly (string | undefined)[] = [],
  /** Each unit's VS Data unit, by position, as the list's book names it (`AttachmentParty.vsUnit`). */
  unitIds: readonly (string | undefined)[] = [],
): ListAttachmentError[] {
  const army = armyIds(
    units.map((unit) => unit.entryId),
    index,
    detachmentIds,
  )
  const parties = units.map((unit, position): ListParty => {
    const definition = index.definitions.get(unit.entryId)
    // A unit no catalogue datasheet stands for, as one only VS Data defines (`vs:<unit>`), reads its VS Data record and its
    // own selections alone, its held Enhancement's hosts included (`attachmentIndexFor` keys its record so).
    const party = attachmentPartyOf(definition ?? { id: unit.entryId }, index, selections[position])
    return {
      definition,
      name: definition?.name ?? unitNames[position] ?? unit.entryId,
      ...(unitIds[position] ? { vsUnit: unitIds[position] } : {}),
      keywords: keywords[position],
      ...party,
      attachment: inArmy(party.attachment, army, keywords[position], carriedNamesOf(selections[position], index)),
    }
  })
  const occupants = new Map<number, ListParty[]>()
  return units.flatMap((unit, position) => {
    const said = (kind: ListAttachmentError['kind']) => (message: string) => ({
      entryId: unit.entryId,
      entryName: parties[position]!.name,
      message,
      position,
      kind,
    })
    if (unit.attachedTo === undefined) return unattachedErrors(parties[position]!, index).map(said('unattached'))
    return linkErrors(position, unit.attachedTo, units, parties, occupants, index).map(said('link'))
  })
}

/** A unit of a list as its attachment check reads it, with the datasheet it is when a catalogue one stands for it. */
type ListParty = AttachmentParty & { definition?: Definition }

/**
 * Why a unit the list attaches to none may not stand alone. Core rules: each Support unit in a roster must be attached to
 * a Bodyguard unit; a Leader may stand alone. A unit that joins another as part of it and finds none to join takes no
 * part in the battle, which leaves the list legal. A unit whose hosts VS Data names must be attached only as a Support unit.
 */
function unattachedErrors({ definition, attachment }: ListParty, index: CatalogueIndex): string[] {
  const required =
    !attachment?.joins &&
    ((definition && !vsAttachmentOf(definition, index)?.named.length ? attachmentRequirement(definition, index) : null) ??
      (attachment?.kind === 'support' ? 'must be attached to a Bodyguard unit' : null))
  return required ? [required] : []
}

/**
 * Why the unit at `position` may not join the unit at `attachedTo`, as the list attaches it. A unit no refusal shuts out
 * of its host takes its place among `occupants`, beside which the units listed after it are judged.
 */
function linkErrors(
  position: number,
  attachedTo: number,
  units: readonly { attachedTo?: number }[],
  parties: readonly ListParty[],
  occupants: Map<number, ListParty[]>,
  index: CatalogueIndex,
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
  return refusals.map((refusal) => errorMessage(refusal, roleOn(attachment, host), host.name, index))
}

/**
 * The place a list's unit takes in `host` in its army, as the list's check reads it (`listAttachmentErrors`, `roleOn`): its
 * datasheet's role, or the other where the army swaps it, as Cato Sicarius supports Victrix Honour Guard beside Marneus
 * Calgar, or where a rule it holds names its role there; none where it attaches to none. A unit whose keywords are not
 * given is not refused a role for them.
 */
export function attachmentRoleInArmy(
  entryId: string,
  index: CatalogueIndex,
  selection: Selection | OwnSelections | undefined,
  army: ReadonlySet<string>,
  host: Pick<AttachmentParty, 'name' | 'keywords' | 'vsUnit'>,
  keywords?: readonly string[],
): HostRole | null {
  const definition = index.definitions.get(entryId) ?? { id: entryId }
  const read = inArmy(attachmentOf(definition, index, selection), army, keywords, carriedNamesOf(selection, index))
  return read && roleOn(read, host)
}

/** A unit holding a host's place, named as its datasheet is, or as the list names a unit no datasheet stands for. */
const holderName = (holder: { definition?: Definition; name: string }, index: CatalogueIndex) =>
  holder.definition ? nameOf(holder.definition, index.definitions) : holder.name

function errorMessage(
  refusal: AttachmentRefusal<{ definition?: Definition; name: string }>,
  role: HostRole,
  hostName: string,
  index: CatalogueIndex,
): string {
  switch (refusal.rule) {
    case 'host':
      return role === 'joins' ? `cannot join ${hostName}` : `cannot be attached to ${hostName}`
    case 'leaderless':
      return role === 'joins'
        ? `cannot join ${hostName} without the character it needs`
        : `cannot support ${hostName} without an attached Leader`
    case 'exclusive':
      return `cannot join ${hostName}, which ${holderName(refusal.holder, index)} has already joined`
    case 'unattachable':
      return 'allows no attachments'
    case 'category':
      return `cannot be attached to ${hostName}, which already has ${refusal.maximum} ${refusal.name}`
    case 'full': {
      const other = holderName(refusal.holder, index)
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
 * Every ability on the entry, as title and words.
 *
 * A book reaches most of its characters through a link, and the abilities are on
 * the datasheet the link points at — so both are read, the link first because it
 * may add one of its own.
 */
function statements(definition: Definition, index: CatalogueIndex): [string, string, readonly Modifier[]][] {
  const found: [string, string, readonly Modifier[]][] = []

  const fromProfile = (profile: Profile, title: string) => {
    for (const characteristic of profile.characteristics ?? []) {
      if (characteristic.$text) found.push([title, characteristic.$text, profile.modifiers ?? []])
    }
  }

  const fromGroup = (group: InfoGroup) => {
    for (const profile of group.profiles ?? []) fromProfile(profile, group.name ?? profile.name ?? '')
  }

  const read = (source: Definition) => {
    for (const group of source.infoGroups ?? []) fromGroup(group)
    for (const profile of source.profiles ?? []) fromProfile(profile, profile.name ?? '')
    // A shared ability is linked rather than repeated, and the link may rename it.
    for (const link of source.infoLinks ?? []) {
      const target = index.shared.get(link.targetId)
      if (!target) continue
      if ('characteristics' in target) fromProfile(target, link.name ?? target.name ?? '')
      else fromGroup({ ...target, name: link.name ?? target.name })
    }
  }

  read(definition)
  const target = targetOf(definition, index.definitions)
  if (target !== definition) read(target)

  return found
}

const attachmentKind = (title: string): Attachment['kind'] => (title.trim().toLowerCase() === 'leader' ? 'leader' : 'support')

/** A rename of the ability to the other role that waits only on whether the army holds one unit. */
function withSwap(modifiers: readonly Modifier[]): { swap: AttachmentSwap } | Record<string, never> {
  for (const modifier of modifiers) {
    const [condition, ...others] = modifier.conditions ?? []
    if (modifier.field !== 'name' || modifier.type !== 'set' || typeof modifier.value !== 'string') continue
    if (!['leader', 'support'].includes(modifier.value.trim().toLowerCase())) continue
    if (!condition?.childId || others.length || modifier.conditionGroups?.length) continue
    if (condition.field !== 'selections' || condition.scope !== 'force') continue
    const present = condition.type === 'atLeast' && condition.value === 1
    const absent = condition.type === 'lessThan' && condition.value === 1
    if (present || absent) return { swap: { kind: attachmentKind(modifier.value), id: condition.childId, present } }
  }
  return {}
}

/** The ids and keyword ids an army's units answer to, and its Detachments, which an attachment's swap and conditions ask about. */
export function armyIds(entryIds: readonly string[], index: CatalogueIndex, detachmentIds: readonly string[] = []): Set<string> {
  return new Set([
    ...detachmentIds,
    ...entryIds.flatMap((id) => {
      const definition = index.definitions.get(id)
      // Without the tree, every VS pick has no definition and is in the army by its ID, which VS Data's conditions name:
      // Cato Sicarius supports beside Marneus Calgar either way. With it, a unit the tree doesn't define, such as a
      // retired datasheet the list no longer builds, stays out, though a served index's conditions can name its old ID.
      if (!definition) return index.definitions.size ? [] : [id]
      const target = targetOf(definition, index.definitions)
      return [
        definition.id,
        target.id,
        ...[definition, target].flatMap((source) => (source.categoryLinks ?? []).map((link) => link.targetId)),
      ]
    }),
  ])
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

function names(text: string): string[] {
  const claim = CLAIM.exec(text)
  if (!claim) return []
  const afterClaim = text.slice(claim.index + claim[0].length).replace(REQUIRES_LEADER, '')
  const bulleted = [...afterClaim.matchAll(BULLETED)].flatMap((match) => (match[1] ? [match[1]] : []))
  if (bulleted.length) return bulleted.map(clean).filter(Boolean)
  const emphasised = EMPHASISED.exec(afterClaim)
  if (emphasised?.[1]) return emphasised[1].split(',').map(clean).filter(Boolean)
  return afterClaim.replace(/^:\s*/, '').split(',').map(clean).filter(Boolean)
}

/** Strips the markup the text carries and the case it shouts in. */
const clean = (name: string) =>
  name
    .replace(/[†‡].*$/s, '')
    .replaceAll(/[\^*■]/g, '')
    .replace(/\.$/, '')
    .trim()
