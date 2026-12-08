/**
 * Points and legality for a chosen roster, from the community catalogue data.
 *
 * The whole file is a pure function of (what the player picked, the indexed
 * catalogue). It reads nothing and imports no framework. Two clients holding the
 * same data revision must reach the same numbers, which is why the evaluator has
 * no configuration and no clock.
 *
 * What it does not yet understand it records in `unhandled` rather than guessing:
 * a wrong points total presented confidently is worse than an honest gap.
 */

import {
  compares,
  groupCounts,
  type CatalogueIndex,
  type CategoryEntry,
  type Condition,
  type ConditionGroup,
  type Constraint,
  type Cost,
  type Definition,
  type EntryLink,
  type InfoLink,
  type LocalConditionGroup,
  type Modifier,
  type ModifierGroup,
  type Repeat,
} from './catalogue'
import { fieldedCount, fieldedPerStored, scaleOf } from './collective'
import { remember } from './collections'
import { withoutFactionPrefix } from './name'

/** What the player picked: an entry, group or link id, how many, and what sits under it. */
export type Selection = { id: string; count?: number; selections?: readonly Selection[] }

export type EvaluationError = {
  entryId: string
  entryName: string
  message: string
  /** The broken maximum, when the error is one. */
  limit?: { max: number; measured: number }
}

type Evaluation = {
  /** Totals per cost type name, so `pts` reads the way the data names it. */
  costs: Record<string, number>
  points: number
  selectionPoints: number[][]
  errors: EvaluationError[]
  /** Features this evaluator met and did not act on. Empty is the goal, silence is not. */
  unhandled: string[]
}

const ENTRY_TYPES = new Set(['model', 'unit', 'upgrade', 'model-or-unit'])

type Node = {
  /** The entry or group the selection resolves to, after following any link. */
  target: Definition
  /** Position in the list, in the order it was written. `before` and `after` need it. */
  order: number
  /** Only the root carries this: the catalogue the roster is being built from. */
  catalogueId?: string
  /** Set on the node standing for the roster's force, which conditions scope to. */
  force?: boolean
  /** Only the root carries this: the keywords the data grants and withdraws across the whole tree. */
  grants?: Map<Node, Map<string, boolean>>
  /** Grants carried by ad hoc visibility candidates outside the catalogue index. */
  candidateGrants?: Set<string>
  /** The keywords `set-primary` shelves each selection under, in written order. */
  primaries?: Map<Node, string[]>
  /*
   * Answers kept because every pass over the tree asks for them again, and a tree
   * is finished being built before anything reads it. Anything that came to add a
   * child after evaluation had begun would have to clear these.
   */
  /** Its modifiers, with modifier groups flattened. */
  modifiers?: Modifier[]
  /** The selections under it, shallow at 0 and deep at 1. */
  under?: [Node[] | undefined, Node[] | undefined]
  /** The link that brought it in, when one did — it carries its own costs and constraints. */
  link: EntryLink | null
  id: string
  count: number
  /** How many of it the force fields, which is what its costs are paid for (`fieldedCount`). */
  fielded: number
  parent: Node | null
  children: Node[]
  /** Only a force's children carry this: the saved selection it was built from, which the list prices. */
  selection?: Selection
}

class Census {
  private readonly seen = new Set<string>()

  constructor(
    readonly associations = 0,
    readonly reportsUnhandled = true,
  ) {}

  note(what: string) {
    if (this.reportsUnhandled) this.seen.add(what)
  }

  get list() {
    return [...this.seen].toSorted()
  }
}

export type EvaluateOptions = {
  /**
   * The catalogue the list is being built from. Chapter-specific pricing asks for
   * it directly — a Blood Angels captain costs five points more than the same
   * entry in another book — so without it those surcharges cannot be applied.
   */
  primaryCatalogueId?: string
  /**
   * The rest of the list, when asking whether something is available.
   *
   * Visibility is a property of the roster, not of an entry: an enhancement is
   * hidden unless the detachment it belongs to has been taken. Asking without the
   * roster present hides every one of them.
   */
  roster?: readonly Selection[]
  /**
   * Whether an army is being mustered, rather than a datasheet being read.
   *
   * A datasheet can offer a choice only while mustering — a Mark of Chaos is granted
   * by a detachment, not by the datasheet that lists it — and says so with a condition
   * scoped to the force. A reference page is not an army, so it answers no and keeps
   * describing everything the datasheet can express.
   */
  mustering?: boolean
}

export type ProfileModifier = {
  originIds: string[]
  filters: string[]
  includeSelf: boolean
  includeEntries: boolean
  recursive: boolean
  global: boolean
  profileType: string
  field: string
  type: Modifier['type']
  value?: unknown
  arg?: string
  position?: number | string
  join?: string
  skipIfPresent?: string
  times: number
  source: string
}

/** Applicable catalogue modifiers that change profiles displayed for one selected unit. */
export function profileModifiers(
  selections: readonly Selection[],
  unitId: string,
  index: CatalogueIndex,
  options: EvaluateOptions = {},
  unitSelectionIndex?: number,
  /**
   * The other units that count as this one, by position.
   *
   * A character attached to a bodyguard unit makes one unit with it, so a relic that
   * speaks of the bearer's unit reaches the models it has joined. Only the whole-unit
   * modifiers travel: what the bearer's own weapons do stays with the bearer.
   */
  companionIndexes: readonly number[] = [],
): ProfileModifier[] {
  const census = new Census(companionIndexes.length)
  const { root, forces } = rosterContext([selections], index, census, options)
  const force = forces[0]
  if (!force) return []

  const indexed = unitSelectionIndex === undefined ? undefined : force.children[unitSelectionIndex]
  const unit =
    indexed && (indexed.id === unitId || indexed.target.id === unitId)
      ? indexed
      : descendants(force).find((node) => node.id === unitId || node.target.id === unitId)
  if (!unit) return []
  // A condition names the shared entry it is about, and a selection reaches that
  // entry through a link with an id of its own. Both are the same thing, so a
  // modifier can be credited to the enhancement rather than to the datasheet.
  const selectedIds = new Set(descendants(root).flatMap((node) => [node.id, node.target.id]))
  const own = new Set(descendants(unit))
  const companions = companionIndexes.flatMap((at) => {
    const node = force.children[at]
    return node && node !== unit ? descendants(node) : []
  })
  const unitNodes = new Set([...own, ...companions])
  const found = new Map<string, ProfileModifier>()

  const add = (node: Node, modifier: Modifier, exact?: { id: string; type: string }) => {
    if (!PROFILE_MODIFIER_TYPES.has(modifier.type)) return
    const times = repeatCount(modifier, node, root, index, census)
    if (times === 0) return
    const source = (modifier.conditions ?? [])
      .flatMap((condition) => {
        if (!condition.childId || !selectedIds.has(condition.childId)) return []
        const definition = index.definitions.get(condition.childId)
        return definition?.name ? [definition.name] : []
      })
      .at(0)
    const label = source ?? node.target.name ?? node.link?.name ?? 'Catalogue modifier'
    const common = {
      field: modifier.field,
      type: modifier.type,
      value: modifier.value,
      arg: modifier.arg,
      position: modifier.position,
      join: modifier.join,
      skipIfPresent: modifier.skipIfPresent,
      times,
      source: label,
    }

    if (exact) {
      const applied: ProfileModifier = {
        ...common,
        originIds: [],
        filters: [exact.id, node.id],
        includeSelf: true,
        includeEntries: false,
        recursive: false,
        global: true,
        profileType: exact.type,
      }
      found.set(JSON.stringify(applied), applied)
      return
    }

    const affects = modifier.affects
    const profileType = affects?.match(/(?:^|\.)profiles\.([^.]*)$/)?.[1]
    if (!profileType) return
    const target = parseProfileAffects(affects)
    for (const origin of resolveScope(modifier.scope ?? 'self', node, root, index, census)) {
      if (!target.forces && origin !== root && !origin.force && !unitNodes.has(origin)) continue
      const applied: ProfileModifier = {
        ...common,
        originIds: [...new Set([origin.id, origin.target.id])],
        filters: target.filters,
        includeSelf: target.includeSelf,
        includeEntries: target.includeEntries,
        recursive: target.recursive,
        // A whole-unit modifier from the unit this one is attached to belongs to
        // every model here, which is what being one unit means. An annotation is
        // not: it names whose weapon it is, as a Coldstar Commander's, so it stays
        // on the bearer's own profiles rather than on its bodyguard's copies.
        global:
          target.forces ||
          origin === root ||
          Boolean(origin.force) ||
          (target.group && !own.has(origin) && modifier.field !== 'annotation') ||
          (origin.target.type === 'model' && target.includeEntries && target.recursive && profileType === 'Unit'),
        profileType,
      }
      found.set(JSON.stringify(applied), applied)
    }
  }

  for (const node of descendants(root)) {
    for (const modifier of modifiersOf(node)) add(node, modifier)
    if (!unitNodes.has(node)) continue
    for (const source of sourcesOf(node)) {
      for (const profile of source.profiles ?? []) {
        if (!profile.typeName) continue
        for (const modifier of flattenedModifiers([profile])) {
          add(node, modifier, modifier.affects ? undefined : { id: profile.id, type: profile.typeName })
        }
      }
      for (const link of source.infoLinks ?? []) {
        if (link.type !== 'profile') continue
        const profile = index.shared.get(link.targetId)
        if (!profile || !('characteristics' in profile) || !profile.typeName) continue
        for (const modifier of flattenedModifiers([profile, link])) {
          add(node, modifier, modifier.affects ? undefined : { id: link.id, type: profile.typeName })
        }
      }
    }
  }
  return [...found.values()]
}

type ModifierSource = { modifiers?: Modifier[]; modifierGroups?: ModifierGroup[] }
/** Flattened once per catalogue source, which is never mutated once loaded. */
const flattened = new WeakMap<ModifierSource, Modifier[]>()

export function flattenedModifiers(sources: readonly ModifierSource[]) {
  const collected: Modifier[] = []
  for (const source of sources) {
    const cached = flattened.get(source)
    if (cached) {
      collected.push(...cached)
      continue
    }
    const start = collected.length
    collected.push(...(source.modifiers ?? []))
    for (const group of source.modifierGroups ?? []) flattenModifierGroup(group, [], collected)
    flattened.set(source, collected.slice(start))
  }
  return collected
}

function flattenModifierGroup(group: ModifierGroup, inherited: readonly ModifierGroup[], collected: Modifier[]) {
  const chain = [...inherited, group]
  for (const modifier of group.modifiers ?? []) {
    collected.push({
      ...modifier,
      conditions: [...chain.flatMap((entry) => entry.conditions ?? []), ...(modifier.conditions ?? [])],
      conditionGroups: [...chain.flatMap((entry) => entry.conditionGroups ?? []), ...(modifier.conditionGroups ?? [])],
      repeats: [...chain.flatMap((entry) => entry.repeats ?? []), ...(modifier.repeats ?? [])],
    })
  }
  for (const nested of group.modifierGroups ?? []) flattenModifierGroup(nested, chain, collected)
}

const PROFILE_MODIFIER_TYPES = new Set<Modifier['type']>([
  'set',
  'increment',
  'decrement',
  'multiply',
  'divide',
  'modulo',
  'power',
  'exponent',
  'triangular',
  'cumulative-add',
  'cumulative-power',
  'cumulative-multiply',
  'append',
  'prepend',
  'floor',
  'ceil',
  'replace',
])

const AFFECTS_CONTROLS = new Set(['self', 'entries', 'forces', 'recursive', 'group'])

function parseProfileAffects(affects: string) {
  const path = affects.split('.')
  const profile = path.indexOf('profiles')
  return parseAffects(profile < 0 ? [] : path.slice(0, profile))
}

/**
 * Which selections a modifier reaches. The path names the way down — `self`, the
 * `entries` under it, `recursive` for all of them — and anything left over is an id
 * the reached selection has to match. A profile modifier spends the tail of the
 * same path naming profiles; one aimed at a keyword has no tail.
 */
function parseAffects(selection: readonly string[]) {
  const includeEntries = selection.includes('entries')
  const forces = selection.includes('forces')
  return {
    includeSelf: selection.includes('self') || (!includeEntries && !forces),
    includeEntries,
    recursive: selection.includes('recursive'),
    forces,
    // The whole group the modifier sits in, which for wargear on a model is the unit
    // it belongs to. A Destroyer Ankh adds to the Move of every model in the bearer's
    // unit and to the Attacks of only the bearer's own melee weapons, and this is the
    // difference the data draws between the two.
    group: selection.includes('group'),
    filters: selection.filter((part) => !AFFECTS_CONTROLS.has(part)),
  }
}

/**
 * The roster, and the forces its selections sit in.
 *
 * A force sits between the roster and its selections. Conditions count forces and
 * scope to them — a per-detachment limit is written against the force, not the
 * roster — so there has to be one. It is transparent when counting selections,
 * exactly as a group is.
 */
function rosterContext(
  forces: readonly (readonly Selection[])[],
  index: CatalogueIndex,
  census: Census,
  options: EvaluateOptions,
): { root: Node; forces: Node[] } {
  const counter = { next: 0 }
  const root: Node = {
    target: { id: 'roster' },
    order: counter.next++,
    catalogueId: options.primaryCatalogueId,
    link: null,
    id: 'roster',
    count: 1,
    fielded: 1,
    parent: null,
    children: [],
  }
  root.children = forces.map((selections, forceIndex) => {
    const force: Node = {
      target: { id: index.forces[0]?.id ?? 'force', name: index.forces[0]?.name ?? 'Army Roster' },
      order: counter.next++,
      force: true,
      link: null,
      id: `force-${forceIndex}`,
      count: 1,
      fielded: 1,
      parent: root,
      children: [],
    }
    force.children = selections.flatMap((selection) => {
      const node = build(selection, force, index, census, counter)
      if (node) node.selection = selection
      return node ? [node] : []
    })
    return force
  })
  return { root, forces: root.children }
}

const pointCapsCache = new WeakMap<CatalogueIndex, { category: CategoryEntry; constraint: Constraint }[]>()

/**
 * Keyword points caps, such as the 500 points of Deathwatch a chapter may take, measured by
 * what each unit costs the list. The data's own costs are not the list's prices, so
 * `violations` leaves these to the caller that knows them.
 */
export function pointCapErrors(
  forces: readonly (readonly Selection[])[],
  index: CatalogueIndex,
  options: EvaluateOptions,
  pointsOf: (selection: Selection) => number,
): { errors: EvaluationError[]; unhandled: string[]; counted: Map<EvaluationError, Selection[]> } {
  const caps = remember(pointCapsCache, index, () =>
    [...index.categories.values()].flatMap((category) =>
      (category.constraints ?? []).flatMap((constraint) =>
        constraint.type === 'max' && constraint.field === index.pointsTypeId ? [{ category, constraint }] : [],
      ),
    ),
  )
  const census = new Census(0)
  const { root, forces: built } = rosterContext(forces, index, census, options)
  const errors: EvaluationError[] = []
  // The units each broken cap counted, so a caller can tell which allies it is about.
  const counted = new Map<EvaluationError, Selection[]>()
  for (const { category, constraint } of caps) {
    if (constraint.scope !== 'roster' && constraint.scope !== 'force') {
      census.note(`points cap scope ${constraint.scope}`)
      continue
    }
    const extra = withGroupModifiers(category)
    for (const units of constraint.scope === 'roster' ? [built.flatMap((force) => force.children)] : built.map((force) => force.children)) {
      const holding = units.filter((unit) => descendants(unit).some((node) => matches(node, category.id, root, index, census)))
      if (!holding.length) continue
      const limit = constraintValue(constraint, holding[0]!, root, index, census, extra)
      const measured = holding.reduce((total, unit) => total + (unit.selection ? pointsOf(unit.selection) : 0), 0)
      if (limit >= 0 && measured > limit) {
        const error = {
          entryId: category.id,
          entryName: category.name ?? category.id,
          message: `allows at most ${limit} points, has ${measured}`,
          limit: { max: limit, measured },
        }
        errors.push(error)
        counted.set(
          error,
          holding.flatMap((unit) => (unit.selection ? [unit.selection] : [])),
        )
      }
    }
  }
  return { errors, unhandled: census.list, counted }
}

export function evaluate(selections: readonly Selection[], index: CatalogueIndex, options: EvaluateOptions = {}): Evaluation {
  return evaluateForces([selections], index, options)
}

/** Check one entry's legality in the full roster context without pricing the roster. */
export function evaluationErrorsFor(
  entryId: string,
  selections: readonly Selection[],
  index: CatalogueIndex,
  options: EvaluateOptions = {},
): EvaluationError[] {
  const census = new Census(0)
  const { root } = rosterContext([selections], index, census, options)
  const category = index.categories.has(entryId)
  return descendants(root).flatMap((node) => {
    // Category constraints report the category id rather than the selected entry's id.
    if (node.target.id !== entryId && (!category || !linkedCategories(node).has(entryId))) return []
    return [...violations(node, root, index, census), ...modifierErrors(node, root, index, census)].filter(
      (error) => error.entryId === entryId,
    )
  })
}

/**
 * The keywords one of a roster's selections carries, by category id.
 *
 * Not the same question as reading its category links: the data hands keywords out
 * and takes them away conditionally — a Chaplain in Terminator Armour is DEATHWING
 * only in the Dark Angels book — and the condition is about the surroundings, so
 * the selection has to be read where it sits rather than on its own.
 */
export function keywordIds(selections: readonly Selection[], at: number, index: CatalogueIndex, options: EvaluateOptions = {}): string[] {
  return keywordIdsBySelection(selections, index, options)[at] ?? []
}

export function keywordIdsBySelection(selections: readonly Selection[], index: CatalogueIndex, options: EvaluateOptions = {}): string[][] {
  return keywordsBySelection(selections, index, options).map(({ keywords }) => keywords)
}

/** The printed names of keyword category ids, without the hidden categories the data uses for bookkeeping. */
export const keywordNames = (ids: readonly string[], index: CatalogueIndex): string[] =>
  ids.flatMap((id) => {
    const category = index.categories.get(id)
    return category?.hidden || !category?.name ? [] : [withoutFactionPrefix(category.name)]
  })

/** Each selection's keywords, and the ones the list's own rules shelve it under ahead of its datasheet's. */
export function keywordsBySelection(
  selections: readonly Selection[],
  index: CatalogueIndex,
  options: EvaluateOptions = {},
): { keywords: string[]; primaries: string[] }[] {
  const census = new Census(0)
  const { root, forces } = rosterContext([selections], index, census, options)
  const built = forces[0]?.children ?? []
  const grants = grantsOf(root, index, census)
  return selections.map((wanted, at) => {
    const positioned = built[at]
    const node = positioned?.id === wanted.id ? positioned : built.find((child) => child.id === wanted.id)
    if (!node) return { keywords: [], primaries: [] }
    // Core rules 02.05.01: a unit has all the keywords of all its models.
    const held = new Set([node, ...fieldedModels(node)].flatMap((member) => [...heldBy(member, grants)]))
    return { keywords: [...held], primaries: (root.primaries?.get(node) ?? []).filter((id) => held.has(id)) }
  })
}

/**
 * One of a roster's selections' keywords, and each fielded model's by model name.
 *
 * A keyword the datasheet links on the unit counts for every model, unless some of
 * its models link it themselves: a Cadian Command Squad links CHARACTER on the unit
 * and on its Commander, and only the Commander is printed with it.
 */
export function unitKeywordIds(
  selections: readonly Selection[],
  at: number,
  index: CatalogueIndex,
  options: EvaluateOptions = {},
): { keywords: string[]; models: { name: string; keywords: string[] }[] } {
  const census = new Census(0)
  const { root, forces } = rosterContext([selections], index, census, options)
  const built = forces[0]?.children ?? []
  const wanted = selections[at]
  const node = built[at]?.id === wanted?.id ? built[at] : built.find((child) => child.id === wanted?.id)
  if (!node) return { keywords: [], models: [] }
  const grants = grantsOf(root, index, census)
  const models = new Map<string, Set<string>>()
  for (const member of fieldedModels(node)) {
    const name = member.link?.name ?? member.target.name ?? member.target.id
    const held = models.get(name) ?? new Set()
    for (const id of heldBy(member, grants)) held.add(id)
    models.set(name, held)
  }
  const own = [...heldBy(node, grants)]
  const linkedBySome = new Set([...models.values()].flatMap((held) => [...held]))
  const everyModel = own.filter((id) => !linkedBySome.has(id))
  return {
    keywords: [...new Set([...own, ...linkedBySome])],
    models: [...models].map(([name, held]) => ({ name, keywords: [...new Set([...everyModel, ...held])] })),
  }
}

const fieldedModels = (node: Node) =>
  descendants(node).filter((member) => member !== node && member.target.type === 'model' && member.fielded > 0)

function heldBy(member: Node, grants: Map<Node, Map<string, boolean>>): Set<string> {
  const own = linkedCategories(member)
  for (const [categoryId, present] of grants.get(member) ?? []) {
    if (present) own.add(categoryId)
    else own.delete(categoryId)
  }
  return own
}

/**
 * Picks VS Data checks, and those of them it prices: their selections stay in the tree, so every other pick's conditions
 * still count them, but none of their nodes reports a limit, nor costs points where VS Data prices the pick. A pick in
 * `ownLimits` still has its own entry report its roster limits and errors: one in a list VS Data cannot place, or one
 * VS Data's limits cannot hold.
 */
export type VsPicks = { checked: ReadonlySet<Selection>; priced: ReadonlySet<Selection>; ownLimits?: ReadonlySet<Selection> }

/** Evaluate each force independently while retaining roster-scoped conditions across all of them. */
export function evaluateForces(
  forces: readonly (readonly Selection[])[],
  index: CatalogueIndex,
  options: EvaluateOptions = {},
  vsPicks?: VsPicks,
): Evaluation {
  const census = new Census(0)
  const { root, forces: builtForces } = rosterContext(forces, index, census, options)
  const unpriced = new Set<Node>()
  const unchecked = new Set<Node>()
  for (const unit of builtForces.flatMap((force) => force.children)) {
    if (!unit.selection || !vsPicks) continue
    const priced = vsPicks.priced.has(unit.selection)
    const checked = vsPicks.checked.has(unit.selection)
    for (const node of priced || checked ? descendants(unit) : []) {
      if (priced) unpriced.add(node)
      if (checked && (node !== unit || !vsPicks.ownLimits?.has(unit.selection))) unchecked.add(node)
    }
  }
  // Read up front rather than on the first question about a keyword, so a list that
  // asks none still reports the keyword rules this evaluator did not act on.
  grantsOf(root, index, census)

  const totals = new Map<string, number>()
  const selectionPoints = builtForces.map((force) => force.children.map(() => 0))
  const positions = new Map<Node, [number, number]>()
  builtForces.forEach((force, forceAt) =>
    force.children.forEach((selection, selectionAt) => positions.set(selection, [forceAt, selectionAt])),
  )
  const errors: EvaluationError[] = []

  for (const node of descendants(root)) {
    for (const [typeId, value] of costsOf(node, root, index, census)) {
      if (typeId === index.pointsTypeId && unpriced.has(node)) continue
      const amount = value * node.fielded
      totals.set(typeId, (totals.get(typeId) ?? 0) + amount)
      if (typeId === index.pointsTypeId) {
        let selection: Node | null = node
        while (selection?.parent && !selection.parent.force) selection = selection.parent
        const position = selection && positions.get(selection)
        if (position) selectionPoints[position[0]]![position[1]]! += amount
      }
    }
    if (unchecked.has(node)) continue
    errors.push(...violations(node, root, index, census))
    errors.push(...modifierErrors(node, root, index, census))
  }

  const costs: Record<string, number> = {}
  for (const [typeId, value] of totals) {
    const name = index.costTypes.get(typeId)?.name ?? typeId
    costs[name] = (costs[name] ?? 0) + value
  }

  return { costs, points: totals.get(index.pointsTypeId) ?? 0, selectionPoints, errors, unhandled: census.list }
}

function modifierErrors(node: Node, root: Node, index: CatalogueIndex, census: Census): EvaluationError[] {
  if (node === root) return []
  const name = node.target.name ?? node.target.id
  return modifiersOf(node).flatMap((modifier) => {
    if (modifier.field !== 'error' || repeatCount(modifier, node, root, index, census) === 0) return []
    if (modifier.type !== 'add' || typeof modifier.value !== 'string') {
      census.note(`error modifier ${modifier.type} without text`)
      return []
    }
    return [{ entryId: node.target.id, entryName: name, message: modifier.value.replaceAll('{this}', name) }]
  })
}

/** Evaluate visibility inside the root entry when available, otherwise beside the roster; deeper parent gates need the full path. */
export function hiddenByRules(
  definition: Definition,
  index: CatalogueIndex,
  options: EvaluateOptions = {},
  lineage: readonly Definition[] = [],
): boolean {
  const sources = candidateSources(definition, index)
  if (!rosterDependent(sources).hidden) return Boolean(definition.hidden || sources[0]!.hidden)
  return withVisibilityRoot(index, options, (root, census, counter) => {
    const node = appendCandidate(definition, index, census, lineage, root, counter)
    return hiddenIn(Boolean(definition.hidden || node.target.hidden), node, root, index, census)
  })
}

/**
 * Visibility for a definition inside the unit that offers it, so a condition on the
 * root entry counts what the unit already holds, such as the Character upgrade a
 * Trygon needs before it can take Trygon Prime. A path the unit cannot build reads as hidden.
 */
export function hiddenByRulesAt(
  definition: Definition,
  selection: Selection,
  path: readonly string[],
  index: CatalogueIndex,
  options: EvaluateOptions = {},
): boolean {
  const sources = pathSources(selection, path, index)
  if (!sources) return true
  if (!rosterDependent(sources).hidden) return Boolean(definition.hidden || sources[0]!.hidden)
  return withVisibilityRoot(index, options, (root, census, counter) => {
    // A candidate the unit does not hold yet is judged as one being added, as `hiddenByRules` judges it.
    const unit = build(withPath(selection, path, 1), root, index, census, counter)
    let node = unit
    for (const id of path) node = node?.children.find((child) => child.id === id) ?? null
    if (!unit || !node) return true
    root.children = [...root.children, unit]
    return hiddenIn(Boolean(definition.hidden || node.target.hidden), node, root, index, census)
  })
}

function hiddenIn(initial: boolean, node: Node, root: Node, index: CatalogueIndex, census: Census) {
  let hidden = initial
  for (const modifier of modifiersOf(node)) {
    if (modifier.field !== 'hidden') continue
    if (repeatCount(modifier, node, root, index, census) === 0) continue
    if (modifier.type === 'set') hidden = modifier.value === true
  }
  return hidden
}

/** Whether a display-only rule link is hidden in the current roster context. */
export function infoLinkHiddenByRules(link: InfoLink, index: CatalogueIndex, options: EvaluateOptions = {}): boolean {
  return hiddenByRules(
    {
      id: link.id,
      hidden: link.hidden,
      modifiers: link.modifiers,
      modifierGroups: link.modifierGroups,
    },
    index,
    options,
  )
}

/** Selection-count bounds after roster-dependent modifiers have been applied. */
export function selectionCountBounds(
  definition: Definition,
  index: CatalogueIndex,
  options: EvaluateOptions = {},
): { minimum: number; maximum: number | null } {
  const sources = candidateSources(definition, index)
  if (!rosterDependent(sources).limits) return countBounds(sources, (constraint) => constraint.value)
  const census = new Census(0)
  const { root, node } = candidateContext(definition, index, options, census)
  return selectionCountBoundsFor(node, root, index, census)
}

/** Selection-count bounds for a definition in the unit where its conditions apply. */
export function selectionCountBoundsAt(
  selection: Selection,
  path: readonly string[],
  index: CatalogueIndex,
  options: EvaluateOptions = {},
): { minimum: number; maximum: number | null } | null {
  const sources = pathSources(selection, path, index)
  if (!sources) return null
  if (!rosterDependent(sources).limits) return countBounds(sources, (constraint) => constraint.value)
  const census = new Census(0)
  const candidate = withPath(selection, path)
  const { root, forces } = rosterContext([[...(options.roster ?? []), candidate]], index, census, options)
  let node = forces[0]?.children.at(-1)
  for (const id of path) node = node?.children.find((child) => child.id === id)
  return node ? selectionCountBoundsFor(node, root, index, census) : null
}

function selectionCountBoundsFor(node: Node, root: Node, index: CatalogueIndex, census: Census) {
  return countBounds(sourcesOf(node), (constraint) => constraintValue(constraint, node, root, index, census))
}

function countBounds(sources: readonly Definition[], valueOf: (constraint: Constraint) => number) {
  let minimum = 0
  let maximum: number | null = null

  for (const constraint of sources.flatMap((source) => source.constraints ?? [])) {
    if (constraint.field !== 'selections') continue
    const value = valueOf(constraint)
    if (constraint.type === 'min' && (constraint.scope === 'parent' || constraint.scope === 'self')) {
      minimum = Math.max(minimum, value)
    }
    if (constraint.type === 'max' && value >= 0) maximum = maximum === null ? value : Math.min(maximum, value)
  }
  return { minimum, maximum }
}

const dependence = new WeakMap<Definition, { hidden: boolean; limits: boolean }>()

/**
 * Whether a modifier can change these sources' visibility or selection limits. Without one, both read the
 * same in every roster, so answering needs no roster tree.
 */
function rosterDependent(sources: readonly Definition[]) {
  return remember(dependence, sources.at(-1)!, () => {
    const modifiers = flattenedModifiers(sources)
    const limits = new Set(
      sources
        .flatMap((source) => source.constraints ?? [])
        .flatMap((constraint) => (constraint.field === 'selections' ? [constraint.id] : [])),
    )
    return {
      hidden: modifiers.some((modifier) => modifier.field === 'hidden'),
      limits: modifiers.some((modifier) => limits.has(modifier.field)),
    }
  })
}

/** The definitions a node built for this candidate reads, as `candidateContext` resolves it. */
function candidateSources(definition: Definition, index: CatalogueIndex): Definition[] {
  return isLink(definition) ? [index.definitions.get(definition.targetId) ?? definition, definition] : [definition]
}

/** The definitions the node at `path` in this unit reads, or null when `build` could not reach it. */
function pathSources(selection: Selection, path: readonly string[], index: CatalogueIndex): Definition[] | null {
  let sources: Definition[] | null = null
  for (const id of [selection.id, ...path]) {
    const definition = index.definitions.get(id)
    const target = definition && (isLink(definition) ? index.definitions.get(definition.targetId) : definition)
    if (!definition || !target) return null
    sources = target === definition ? [target] : [target, definition]
  }
  return sources
}

function withPath(selection: Selection, path: readonly string[], count = 0): Selection {
  const [id, ...rest] = path
  if (!id) return selection
  const children = [...(selection.selections ?? [])]
  const at = children.findIndex((child) => child.id === id)
  const child = children[at] ?? { id, count }
  const placed = withPath(child, rest, count)
  if (at >= 0) children[at] = placed
  else children.push(placed)
  return { ...selection, selections: children }
}

/** The cost type the data counts an army's enhancements in. */
export const ENHANCEMENT_COST = 'Enhancements'

/**
 * How many enhancements an army may hold, or null when the data does not say.
 *
 * A battle size sets this for the whole army, so the number is written on the force
 * rather than on anything a player picks, and the modifier that lowers it asks which
 * battle size the force holds. Counting them needs nothing extra: an enhancement
 * costs one of its own cost type, which is what makes a second copy of an upgrade
 * free of the limit, so `evaluateForces` has already counted the army's enhancements
 * before this says how many it may hold.
 */
export function enhancementLimit(
  index: CatalogueIndex,
  forces: readonly (readonly Selection[])[],
  options: EvaluateOptions = {},
): number | null {
  const type = [...index.costTypes.values()].find((cost) => cost.name === ENHANCEMENT_COST)
  const entry = index.forces[0]
  if (!type || !entry) return null
  const census = new Census(0)
  const { root, forces: built } = rosterContext(forces, index, census, options)
  const force = built[0]
  if (!force) return null
  const extra = withGroupModifiers(entry)
  const stated = (entry.constraints ?? [])
    .filter((constraint) => constraint.type === 'max' && constraint.field === type.id)
    .map((constraint) => constraintValue(constraint, force, root, index, census, extra))
    // A negative maximum is how the data says "no cap".
    .filter((value) => value >= 0)
  return stated.length ? Math.min(...stated) : null
}

/**
 * What a force carries to say which battle size it is being built at.
 *
 * The battle size is a selection in the data, not a number beside the list: every
 * cap conditioned on it — how many copies of a datasheet a roster may hold above
 * all — reads the largest game until the force holds this. So a force that is
 * priced, or a datasheet whose limit is being asked for, is given it first, and a
 * limit the game system does not offer gets nothing rather than a guess.
 */
export function battleSizeSelection(index: CatalogueIndex, limit: number | null): Selection | null {
  const id = limit === null ? undefined : index.battleSizes.get(limit)
  return id ? { id } : null
}

/** Resolve roster-scoped limits with the full selection and battle size; `violations` remains the authority on legality. */
export function rosterLimit(definition: Definition, index: CatalogueIndex, options: EvaluateOptions = {}): number | null {
  return rosterAllowance(definition, index, options).limit
}

/**
 * The roster limit, and what the binding cap counts to grow: a cap of "one per Khorne
 * Battleline unit" names "Khorne Battleline", so a player told no copies are available
 * learns what to add instead.
 */
export function rosterAllowance(
  definition: Definition,
  index: CatalogueIndex,
  options: EvaluateOptions = {},
): { limit: number | null; unlockedBy: string | null } {
  const census = new Census(0)
  const { root, node } = candidateContext(definition, index, options, census)
  const target = node.target

  let limit: number | null = null
  let unlockedBy: string | null = null
  const held = (options.roster ?? [])
    .filter((selection) => selection.id === definition.id)
    .reduce((sum, selection) => sum + (selection.count ?? 1), 0)
  const consider = (constraint: Constraint, childId: string, extra: readonly Modifier[] = []) => {
    if (constraint.type !== 'max') return
    if (constraint.scope !== 'roster' && constraint.scope !== 'force') return
    if (constraint.field !== 'selections') return
    const value = constraintValue(constraint, node, root, index, census, extra)
    // A negative maximum is how the data says "no cap".
    if (value < 0) return
    const measured = measure({ ...constraint, childId }, node, root, index, census)
    const copies = Math.max(0, held + value - (measured - 1))
    if (limit !== null && copies >= limit) return
    limit = copies
    unlockedBy = unlockerOf(constraint, node, root, index, census, extra)
  }

  for (const constraint of sourcesOf(node).flatMap((source) => source.constraints ?? []))
    consider(ownLimit(constraint, node, root), constraint.shared === false ? node.id : node.target.id)
  /*
   * Most of the caps are here rather than on the datasheet: every unit carries a
   * category named after itself, and the number sits on that. Without reading them
   * the answer for a battleline squad is "no limit stated", which is wrong and
   * useless in the same breath.
   */
  for (const categoryLink of [...(target.categoryLinks ?? []), ...(definition.categoryLinks ?? [])]) {
    const category = index.categories.get(categoryLink.targetId)
    if (!category) continue
    const extra = withGroupModifiers(category)
    for (const constraint of category.constraints ?? []) consider(constraint, category.id, extra)
  }
  return { limit, unlockedBy }
}

function unlockerOf(constraint: Constraint, node: Node, root: Node, index: CatalogueIndex, census: Census, extra: readonly Modifier[]) {
  for (const modifier of [...modifiersOf(node), ...extra]) {
    if (modifier.field !== constraint.id || modifier.type !== 'increment' || !passes(modifier, node, root, index, census)) continue
    for (const repeat of modifier.repeats ?? []) {
      if (repeat.field !== 'selections' || !repeat.childId) continue
      const name = index.categories.get(repeat.childId)?.name ?? index.definitions.get(repeat.childId)?.name
      if (name) return name
    }
  }
  return null
}

/**
 * A candidate judged as a roster would hold it. While mustering, the roster is one force,
 * so the root answers as that force: a condition scoped to the force otherwise finds
 * nothing to look at and reads as false, and a datasheet's own "only while mustering an
 * army" never arrives. Ancestors stop at a force node, so the identity is carried by the
 * root rather than by a layer beneath it.
 */
function candidateContext(
  definition: Definition,
  index: CatalogueIndex,
  options: EvaluateOptions,
  census: Census,
  lineage: readonly Definition[] = [],
) {
  const counter = { next: 0 }
  const root = candidateRoot(index, options, census, counter)
  return { root, node: appendCandidate(definition, index, census, lineage, root, counter) }
}

function appendCandidate(
  definition: Definition,
  index: CatalogueIndex,
  census: Census,
  lineage: readonly Definition[],
  root: Node,
  counter: { next: number },
) {
  // The candidate sits inside every entry and group that offers it, so an `ancestor`
  // condition sees the model carrying it as well as the unit.
  let node = root
  for (const each of [...lineage, definition]) {
    const link = isLink(each) ? each : null
    const target = link ? (index.definitions.get(link.targetId) ?? each) : each
    const child: Node = { target, order: counter.next++, link, id: each.id, count: 1, fielded: 1, parent: node, children: [] }
    if (!census.reportsUnhandled && index.definitions.get(each.id) !== each) {
      root.candidateGrants ??= new Set()
      collectGrantTargets([each], root.candidateGrants)
    }
    node.children = node === root ? [...root.children, child] : [child]
    node = child
  }
  return node
}

type PreparedVisibility = { root: Node; next: number }
const visibilityRoots = new WeakMap<CatalogueIndex, WeakMap<readonly Selection[], Map<string, PreparedVisibility>>>()
const emptyRoster: readonly Selection[] = []

/** Reuses a visibility probe's roster nodes, with any state derived from the candidate scoped to this synchronous read. */
function withVisibilityRoot(
  index: CatalogueIndex,
  options: EvaluateOptions,
  read: (root: Node, census: Census, counter: { next: number }) => boolean,
) {
  const census = new Census(0, false)
  const rosters = remember(visibilityRoots, index, () => new WeakMap())
  const contexts = remember(rosters, options.roster ?? emptyRoster, () => new Map())
  const { root, next } = remember(contexts, JSON.stringify([options.primaryCatalogueId, options.mustering ?? false]), () => {
    const counter = { next: 0 }
    return { root: candidateRoot(index, options, census, counter), next: counter.next }
  })
  const children = root.children
  try {
    return read(root, census, { next })
  } finally {
    root.children = children
    root.under = root.grants = root.primaries = root.candidateGrants = undefined
  }
}

function candidateRoot(index: CatalogueIndex, options: EvaluateOptions, census: Census, counter: { next: number }): Node {
  const root: Node = {
    target: options.mustering ? { id: index.forces[0]?.id ?? 'roster', name: index.forces[0]?.name } : { id: 'roster' },
    order: counter.next++,
    catalogueId: options.primaryCatalogueId,
    link: null,
    id: 'roster',
    count: 1,
    fielded: 1,
    parent: null,
    children: [],
  }
  root.children = (options.roster ?? [])
    .map((selection) => build(selection, root, index, census, counter))
    .filter((each): each is Node => each !== null)
  return root
}

/** What the census says of a saved selection the catalogue no longer defines. */
export const unknownSelectionNote = (id: string) => `unknown selection id ${id}`

function build(selection: Selection, parent: Node, index: CatalogueIndex, census: Census, counter: { next: number }): Node | null {
  const definition = index.definitions.get(selection.id)
  if (!definition) {
    census.note(unknownSelectionNote(selection.id))
    return null
  }
  const link = isLink(definition) ? definition : null
  const target = link ? index.definitions.get(link.targetId) : definition
  if (!target) {
    census.note(`link ${definition.id} points at missing ${link?.targetId}`)
    return null
  }

  const count = selection.count ?? 1
  const fielded = fieldedCount(definition, index.definitions.get(parent.id), index, count, parent.fielded, perStoredAt(parent, index))
  const node: Node = { target, order: counter.next++, link, id: selection.id, count, fielded, parent, children: [] }
  node.children = (selection.selections ?? [])
    .map((child) => build(child, node, index, census, counter))
    .filter((child): child is Node => child !== null)
  return node
}

const isLink = (definition: Definition): definition is EntryLink => 'targetId' in definition

/** What the totals a node holds scale by. */
const perStoredAt = (node: Node, index: CatalogueIndex): number =>
  fieldedPerStored(index.definitions.get(node.id), index, node.count, node.fielded, node.parent ? perStoredAt(node.parent, index) : 1)

/** Only entries carry an entry type; a group is the container around them. */
const isGroup = (node: Node) => node.target.type === undefined

/** The nearest selection above a node, skipping groups: they organise the catalogue, not the roster. */
function entryParent(node: Node): Node | null {
  let parent = node.parent
  while (parent && isGroup(parent)) parent = parent.parent
  return parent
}

/** Selection groups organize the catalogue but do not add roster depth. Preserve their ancestry for group conditions; `deep` follows `includeChildSelections`. */
function selectionsUnder(node: Node, deep: boolean): Node[] {
  const cached = node.under?.[deep ? 1 : 0]
  if (cached) return cached
  const found: Node[] = []
  const walk = (current: Node) => {
    for (const child of current.children) {
      if (isGroup(child)) {
        walk(child)
        continue
      }
      found.push(child)
      if (deep) walk(child)
    }
  }
  walk(node)
  node.under ??= [undefined, undefined]
  node.under[deep ? 1 : 0] = found
  return found
}

/** The forces at or under a node. */
function forcesUnder(node: Node): Node[] {
  const found = node.force ? [node] : []
  for (const child of node.children) found.push(...forcesUnder(child))
  return found
}

/** Whether a selection was chosen from a group with this id, however deeply nested the groups are. */
function inGroup(node: Node, groupId: string): boolean {
  for (let parent = node.parent; parent && isGroup(parent); parent = parent.parent) {
    if (parent.target.id === groupId || parent.id === groupId) return true
  }
  return false
}

/** The node's own definitions, target first: a link's constraints and modifiers add to its target's. */
function sourcesOf(node: Node): Definition[] {
  return node.link ? [node.target, node.link] : [node.target]
}

function costsOf(node: Node, root: Node, index: CatalogueIndex, census: Census): Map<string, number> {
  // A link's costs replace its target's for the types it names; everything else carries over.
  const base = new Map<string, number>()
  for (const source of sourcesOf(node)) {
    for (const cost of source.costs ?? []) base.set(cost.typeId, cost.value)
  }

  const modifiers = modifiersOf(node).toSorted((left, right) => Number(right.type === 'set') - Number(left.type === 'set'))
  for (const modifier of modifiers) {
    if (!index.costTypes.has(modifier.field)) continue
    const times = repeatCount(modifier, node, root, index, census)
    if (times === 0) continue
    const value = Number(modifier.value)
    if (!Number.isFinite(value)) {
      census.note(`cost modifier ${modifier.type} with non-numeric value`)
      continue
    }
    const next = modified(base.get(modifier.field) ?? 0, modifier.type, value, times)
    if (next === undefined) census.note(`cost modifier type ${modifier.type}`)
    else base.set(modifier.field, next)
  }

  return base
}

/** A number after an arithmetic modifier applies `times` over; undefined for any other type. */
function modified(current: number, type: Modifier['type'], amount: number, times: number): number | undefined {
  if (type === 'set') return amount
  if (type === 'increment') return current + amount * times
  if (type === 'decrement') return current - amount * times
  if (type === 'multiply') return current * amount ** times
  if (type === 'divide') return amount === 0 ? 0 : current / amount ** times
  return undefined
}

/** A category's or force's own modifiers and its groups' modifiers, without the groups' gates. */
const withGroupModifiers = (source: { modifiers?: Modifier[]; modifierGroups?: ModifierGroup[] }) => [
  ...(source.modifiers ?? []),
  ...(source.modifierGroups ?? []).flatMap((group) => group.modifiers ?? []),
]

/** Every modifier that applies to this node, with modifier groups flattened and gated. */
function modifiersOf(node: Node): Modifier[] {
  return (node.modifiers ??= flattenedModifiers(sourcesOf(node)))
}

/**
 * How many times a modifier applies: zero when its conditions fail, otherwise one,
 * or once per `repeats` of whatever it counts — which is how a per-model cost is written.
 */
function repeatCount(modifier: Modifier, node: Node, root: Node, index: CatalogueIndex, census: Census): number {
  if (!passes(modifier, node, root, index, census)) return 0
  if (!modifier.repeats?.length) return 1
  return modifier.repeats.reduce((total, repeat) => total + repeatTimes(repeat, node, root, index, census), 0)
}

function repeatTimes(repeat: Repeat, node: Node, root: Node, index: CatalogueIndex, census: Census): number {
  const measured = measure(repeat, node, root, index, census)
  const per = repeat.value || 1
  const ratio = measured / per
  const times = repeat.roundUp ? Math.ceil(ratio) : Math.floor(ratio)
  return Math.max(0, times) * (repeat.repeats ?? 1)
}

/**
 * `subject` is the selection a question is being asked *about*, which is not always
 * the node being examined: a local condition group judges every candidate in a scope
 * against the one being priced, and `before` means nothing without both.
 */
function passes(
  gated: { conditions?: Condition[]; conditionGroups?: ConditionGroup[] },
  node: Node,
  root: Node,
  index: CatalogueIndex,
  census: Census,
  subject: Node = node,
) {
  const conditions = gated.conditions ?? []
  const groups = gated.conditionGroups ?? []
  if (!conditions.length && !groups.length) return true
  return (
    conditions.every((condition) => holds(condition, node, root, index, census, subject)) &&
    groups.every((group) => groupHolds(group, node, root, index, census, subject))
  )
}

function groupHolds(group: ConditionGroup, node: Node, root: Node, index: CatalogueIndex, census: Census, subject: Node = node): boolean {
  // Visibility returns only the answer; full evaluation also visits branches that can report unsupported rules.
  if (!census.reportsUnhandled && (group.type === 'and' || group.type === 'or')) {
    const decisive = group.type === 'or'
    const conditions = group.conditions ?? []
    const nested = group.conditionGroups ?? []
    const local = group.localConditionGroups ?? []
    if (!conditions.length && !nested.length && !local.length) return false
    if (conditions.some((condition) => holds(condition, node, root, index, census, subject) === decisive)) return decisive
    if (nested.some((each) => groupHolds(each, node, root, index, census, subject) === decisive)) return decisive
    if (local.some((each) => localHolds(each, node, root, index, census) === decisive)) return decisive
    return !decisive
  }
  const results = [
    ...(group.conditions ?? []).map((condition) => holds(condition, node, root, index, census, subject)),
    ...(group.conditionGroups ?? []).map((nested) => groupHolds(nested, node, root, index, census, subject)),
    ...(group.localConditionGroups ?? []).map((local) => localHolds(local, node, root, index, census)),
  ]
  // An empty group means its contents were not understood, not that it is
  // satisfied. Failing closed keeps an unparsed gate from adding points.
  if (!results.length) {
    census.note('condition group with nothing readable in it')
    return false
  }
  if (group.type === 'and') return results.every(Boolean)
  if (group.type === 'or') return results.some(Boolean)
  const met = results.filter(Boolean).length
  const counted = groupCounts(group.type, met, group.value)
  if (counted !== undefined) return counted
  if (group.type === 'count') {
    if (group.min === undefined && group.max === undefined) {
      census.note('count condition group without bounds')
      return false
    }
    return met >= (group.min ?? 0) && met <= (group.max ?? Number.POSITIVE_INFINITY)
  }
  census.note(`condition group type ${group.type}`)
  return false
}

/**
 * How many selections in the scope look like the thing the inner conditions
 * describe, compared against a count. Each candidate is judged as if it were the
 * subject, which is what makes "am I the second of these?" expressible.
 */
function localHolds(group: LocalConditionGroup, node: Node, root: Node, index: CatalogueIndex, census: Census): boolean {
  const origins =
    group.scope === 'parent' && group.includeChildForces && node.parent?.force
      ? [node.parent]
      : resolveScope(group.scope, node, root, index, census)
  if (!origins.length) return false

  const candidates = new Set<Node>()
  for (const origin of origins) {
    for (const candidate of selectionsUnder(origin, group.includeChildSelections === true)) {
      if (matches(candidate, group.childId, root, index, census)) candidates.add(candidate)
    }
  }

  // Each candidate is judged against the node being priced, which is what lets
  // "is there one of these before me" be answered at all.
  const met = [...candidates].filter((candidate) => passes(group, candidate, root, index, census, node)).length
  const counted = groupCounts(group.type, met, group.value)
  if (counted !== undefined) return counted
  if (group.type === 'and') return met === candidates.size
  if (group.type === 'or') return met > 0
  census.note(`local condition group type ${group.type}`)
  return false
}

function holds(condition: Condition, node: Node, root: Node, index: CatalogueIndex, census: Census, subject: Node = node): boolean {
  // Ordering is about position rather than about counting anything.
  if (condition.type === 'before') return node.order < subject.order
  if (condition.type === 'after') return node.order > subject.order

  // `instanceOf` reads both ways depending on the scope: "am I one of these" with a
  // scope of self, "is there one of these in here" with a scope of the roster. Both
  // are satisfied by counting the scope alongside its contents.
  const asks = condition.type === 'instanceOf' || condition.type === 'notInstanceOf'
  const measured = measure(asks ? { ...condition, includeSelf: true } : condition, node, root, index, census)
  switch (condition.type) {
    case 'instanceOf':
      return measured > 0
    case 'notInstanceOf':
      return measured === 0
    case 'atLeast':
    case 'atMost':
    case 'equalTo':
    case 'greaterThan':
    case 'lessThan':
      return compares(condition.type, measured, condition.value)!
    // A new condition type breaks this rather than being quietly treated as met.
    default: {
      const unhandled: never = condition.type
      census.note(`condition type ${String(unhandled)}`)
      return false
    }
  }
}

type Measurable = {
  field: string
  scope: string
  childId?: string
  includeChildSelections?: boolean
  /** Counts the scope itself, not only what is in it. What `instanceOf` needs. */
  includeSelf?: boolean
}

/** Counts selections, or sums a cost, within a scope. The heart of every condition and constraint. */
function measure(spec: Measurable, node: Node, root: Node, index: CatalogueIndex, census: Census): number {
  // Not a place in the roster but a question about it: which book is this list from.
  if (spec.scope === 'primary-catalogue') {
    if (!root.catalogueId) {
      census.note('scope primary-catalogue without a catalogue to compare')
      return 0
    }
    return spec.childId === root.catalogueId ? 1 : 0
  }

  const origins = resolveScope(spec.scope, node, root, index, census)
  if (!origins.length) return 0

  // How many of each match the scope holds: above its holder, a weapon stored once for each of two identical models is
  // two weapons. A per-parent count stays as stored, since `carriers` scales that limit instead.
  const fieldedWithin = spec.scope !== 'parent' && spec.scope !== 'self'
  // Asked of the ancestors, `instanceOf` is about the bearer's own lineage: the roster above it holds every other unit.
  const lineageOnly = spec.includeSelf && spec.scope === 'ancestor'
  if (spec.field === 'selections' && origins.length === 1) {
    const origin = origins[0]!
    let total = 0
    if (spec.includeSelf && matches(origin, spec.childId, root, index, census)) total += origin.count
    if (lineageOnly) return total
    const fielded = fieldedWithin && origin.fielded > 0
    for (const candidate of selectionsUnder(origin, spec.includeChildSelections === true)) {
      if (matches(candidate, spec.childId, root, index, census)) total += fielded ? candidate.fielded / origin.fielded : candidate.count
    }
    return total
  }
  const seen = new Map<Node, number>()
  for (const origin of origins) {
    if (spec.includeSelf && matches(origin, spec.childId, root, index, census)) seen.set(origin, origin.count)
    if (lineageOnly) continue
    for (const candidate of selectionsUnder(origin, spec.includeChildSelections === true)) {
      if (!seen.has(candidate) && matches(candidate, spec.childId, root, index, census))
        seen.set(candidate, fieldedWithin && origin.fielded > 0 ? candidate.fielded / origin.fielded : candidate.count)
    }
  }
  if (spec.field === 'selections') return [...seen.values()].reduce((total, held) => total + held, 0)
  // Attachments live on saved picks, outside the selection tree. Only profile
  // projection supplies them; ordinary evaluation validates them separately.
  if (spec.field === 'associations') return census.associations
  if (index.costTypes.has(spec.field)) {
    return [...seen.keys()].reduce((total, each) => total + (costOf(each, spec.field) ?? 0) * each.count, 0)
  }
  if (spec.field === 'forces') {
    // Counts the forces of the kind being asked about, which is how Crusade-only content is gated.
    return origins.flatMap((origin) => forcesUnder(origin)).filter((force) => matches(force, spec.childId, root, index, census)).length
  }
  census.note(`measured field ${spec.field}`)
  return 0
}

/** The base cost `costsOf` starts from: a link's cost replaces its target's. */
const costOf = (node: Node, typeId: string) =>
  sourcesOf(node)
    .flatMap((source) => source.costs ?? [])
    .findLast((cost: Cost) => cost.typeId === typeId)?.value

function matches(node: Node, childId: string | undefined, root: Node, index: CatalogueIndex, census: Census): boolean {
  if (!childId || childId === 'any') return true
  if (ENTRY_TYPES.has(childId)) {
    const type = node.target.type
    return childId === 'model-or-unit' ? type === 'model' || type === 'unit' : type === childId
  }
  return node.target.id === childId || node.id === childId || inGroup(node, childId) || inCategory(node, childId, root, index, census)
}

const grantTargets = new WeakMap<CatalogueIndex, Set<string>>()

function collectGrantTargets(sources: Iterable<Definition>, targets: Set<string>) {
  for (const source of sources)
    for (const modifier of flattenedModifiers([source]))
      if (modifier.field === 'category' && typeof modifier.value === 'string') targets.add(modifier.value)
}

function mayGrant(categoryId: string, root: Node, index: CatalogueIndex) {
  const targets = remember(grantTargets, index, () => {
    const found = new Set<string>()
    collectGrantTargets(index.definitions.values(), found)
    return found
  })
  return targets.has(categoryId) || root.candidateGrants?.has(categoryId)
}

/**
 * Whether this selection carries a keyword. Conditions test membership far more
 * often than identity — "is this inside a model of my own faction" is a category
 * test — so ignoring category links makes every such test answer no.
 *
 * A keyword the data hands out or takes away answers for itself; everything else
 * is what the entry's own links write down.
 */
function inCategory(node: Node, categoryId: string, root: Node, index: CatalogueIndex, census: Census): boolean {
  // A named selection queried as a keyword rarely has any grants in the catalogue.
  if (!census.reportsUnhandled && !mayGrant(categoryId, root, index)) return isLinkedCategory(node, categoryId)
  const granted = grantsOf(root, index, census).get(node)?.get(categoryId)
  return granted ?? isLinkedCategory(node, categoryId)
}

const isLinkedCategory = (node: Node, categoryId: string) =>
  sourcesOf(node).some((source) => (source.categoryLinks ?? []).some((link) => link.targetId === categoryId))

const linkedCategories = (node: Node) =>
  new Set(sourcesOf(node).flatMap((source) => (source.categoryLinks ?? []).map((link) => link.targetId)))

/**
 * The keywords the data grants and withdraws, read once for the whole tree.
 *
 * Most keywords are written as category links, but a book also hands them out
 * conditionally: a Chaplain in Terminator Armour is DEATHWING only when Dark
 * Angels is the book the list is built from, and an enhancement gated on that
 * keyword cannot be offered to a list that does not carry it. A grant is not
 * always about the entry holding it — `scope` aims one at a parent, a model or the
 * root entry — so this is read from the top rather than per node.
 */
function grantsOf(root: Node, index: CatalogueIndex, census: Census): Map<Node, Map<string, boolean>> {
  if (root.grants) return root.grants
  const grants = new Map<Node, Map<string, boolean>>()
  /*
   * Published empty before the pass reads anything, because a grant's own conditions
   * can ask about keywords, including the ones this pass is deciding. An empty map
   * answers every one of those from the written links, which is what keeps the pass
   * finite and its answer independent of the order the tree is walked in: a grant may
   * depend on what the data writes down, never on another grant.
   */
  root.grants = grants
  root.primaries = new Map()
  const decided: { target: Node; categoryId: string; present: boolean; primary: boolean }[] = []
  for (const node of descendants(root)) {
    for (const modifier of modifiersOf(node)) {
      if (modifier.field !== 'category') continue
      // `set-primary` links the keyword as well as shelving the datasheet under it, as
      // Bridgehead Strike makes Tempestus Scions Battleline; `unset-primary` only unshelves.
      if (modifier.type === 'unset-primary') continue
      if (modifier.type !== 'add' && modifier.type !== 'remove' && modifier.type !== 'set-primary') {
        census.note(`category modifier ${modifier.type}`)
        continue
      }
      if (typeof modifier.value !== 'string') {
        census.note(`category modifier ${modifier.type} without a keyword`)
        continue
      }
      if (repeatCount(modifier, node, root, index, census) === 0) continue
      for (const target of aimedAt(modifier, node, root, index, census)) {
        decided.push({ target, categoryId: modifier.value, present: modifier.type !== 'remove', primary: modifier.type === 'set-primary' })
      }
    }
  }
  // Written order decides between a grant and a withdrawal of the same keyword — the
  // Adepta Sororitas give Saint Potentia hers and take it away again on one entry —
  // so these are applied in the order they were read, after every one has been read.
  for (const { target, categoryId, present, primary } of decided) {
    const held = grants.get(target) ?? new Map<string, boolean>()
    held.set(categoryId, present)
    grants.set(target, held)
    if (primary) root.primaries.set(target, [...(root.primaries.get(target) ?? []), categoryId])
  }
  return grants
}

/** The selections a keyword modifier is aimed at: where its scope lands, narrowed by what it affects. */
function aimedAt(modifier: Modifier, node: Node, root: Node, index: CatalogueIndex, census: Census): Node[] {
  const origins = resolveScope(modifier.scope ?? 'self', node, root, index, census)
  if (!modifier.affects) return origins
  const reach = parseAffects(modifier.affects.split('.'))
  if (reach.group) {
    // A grant landing on a whole unit gives that unit the keyword, whether the datasheet
    // writes it ("This unit has Mobile") or an enhancement aims at its bearer's datasheet
    // ("Models in the bearer's unit have Skitarii"). Below the unit, which group is meant
    // is not something the data says, and guessing hands the keyword to the wrong selections.
    if (origins.every((origin) => origin.parent?.force)) return origins
    const keyword = String(modifier.value)
    census.note(
      `${node.link?.name ?? node.target.name ?? node.target.id}: cannot tell which units ${modifier.type === 'remove' ? 'lose' : 'gain'} ${index.categories.get(keyword)?.name ?? keyword}`,
    )
    return []
  }
  const found = new Set<Node>()
  for (const origin of origins) {
    if (reach.includeSelf) found.add(origin)
    // A force is transparent to `selectionsUnder`, so reaching across the roster's
    // forces needs nothing beyond walking it.
    if (reach.includeEntries || reach.forces) for (const child of selectionsUnder(origin, reach.recursive)) found.add(child)
  }
  return [...found].filter((each) => reach.filters.every((filter) => matches(each, filter, root, index, census)))
}

/**
 * Where a condition looks. An entry id means "me, or the nearest ancestor with
 * that id" — which is how a unit's own modifiers count the models inside it.
 *
 * Returns a list because `ancestor` means every ancestor, not one of them.
 */
function resolveScope(scope: string, node: Node, root: Node, index: CatalogueIndex, census: Census): Node[] {
  switch (scope) {
    case 'self':
      return [node]
    case 'parent': {
      // A datasheet sits directly in the force, and what it asks about its parent it
      // means about itself: an enhancement is a child of the unit that bears it, so
      // reading the force here would let one character's relic change another's weapons.
      // A group standing between them — a library of enhancements reached through
      // one link — is catalogue organisation rather than a roster selection, so it
      // is not the parent either: skipping past it is what keeps "the bearer's
      // unit" reaching the bearer instead of stopping at the library it chose from.
      const parent = entryParent(node)
      if (!parent || parent.force || parent === root) return [node]
      return [parent]
    }
    case 'roster':
      return [root]
    case 'force': {
      for (let current: Node | null = node; current; current = current.parent) {
        if (current.force) return [current]
      }
      return [root]
    }
    case 'ancestor':
      return ancestors(node)
    case 'root-entry':
      return [rootEntry(node)]
    // The enclosing unit, which is what a per-model cost is nearly always counted in.
    // The `-self` spelling is the same question: `enclosing` counts the node itself,
    // which is what including self means.
    case 'unit':
    case 'unit-self':
    case 'model':
    case 'model-self':
    case 'model-or-unit':
    case 'model-or-unit-self':
    case 'upgrade':
      return enclosing(node, scope.startsWith('model-or-unit') ? ['model', 'unit'] : [scope.replace(/-self$/, '')])
    case 'root-entry-self':
      return [rootEntry(node)]
    case 'primary-catalogue':
      census.note('scope primary-catalogue')
      return []
    default: {
      for (let current: Node | null = node; current; current = current.parent) {
        if (current.target.id === scope || current.id === scope) return [current]
      }
      if (index.definitions.has(scope)) return []
      census.note(`unresolved scope ${scope}`)
      return []
    }
  }
}

/** The nearest enclosing selection of one of these entry types, counting the node itself. */
function enclosing(node: Node, types: readonly string[]): Node[] {
  for (let current: Node | null = node; current; current = current.parent) {
    const type = current.target.type
    if (type && types.includes(type)) return [current]
  }
  return []
}

function ancestors(node: Node): Node[] {
  const chain: Node[] = []
  for (let current = node.parent; current && !current.force; current = current.parent) chain.push(current)
  return chain
}

function rootEntry(node: Node): Node {
  let current = node
  while (current.parent && !current.parent.force && current.parent.parent) current = current.parent
  return current
}

/**
 * A datasheet's maximum on its own selections in `parent` caps the force holding it, as
 * BattleScribe reads it. `resolveScope` answers `parent` with the datasheet itself, which
 * conditions rely on but which makes such a cap count nothing.
 */
function ownLimit(constraint: Constraint, node: Node, root: Node): Constraint {
  if (constraint.scope !== 'parent' || constraint.type !== 'max' || constraint.field !== 'selections' || constraint.childId)
    return constraint
  const parent = entryParent(node)
  return !parent || parent.force || parent === root ? { ...constraint, scope: 'force' } : constraint
}

function violations(node: Node, root: Node, index: CatalogueIndex, census: Census): EvaluationError[] {
  if (node === root) return []
  const errors: EvaluationError[] = []
  const name = node.target.name ?? node.target.id

  const check = (constraint: Constraint, childId: string, entryId = node.target.id, entryName = name, extra: readonly Modifier[] = []) => {
    // Who a character joins is not in the selection tree, so this cannot count it:
    // `attachmentErrors` holds the whole answer, and reading zero attachments here
    // reported every such rule as broken.
    if (constraint.field === 'associations') return
    const limit = constraintValue(constraint, node, root, index, census, extra) * carriers(constraint, node, index)
    if (limit < 0) return
    if (constraint.percentValue) {
      census.note('constraint percentValue')
      return
    }
    const measured = measure({ ...constraint, childId }, node, root, index, census)
    if (constraint.type === 'min' && measured < limit) {
      errors.push({ entryId, entryName, message: `needs at least ${limit}, has ${measured}` })
    }
    if (constraint.type === 'max' && measured > limit) {
      errors.push({ entryId, entryName, message: `allows at most ${limit}, has ${measured}`, limit: { max: limit, measured } })
    }
  }
  // A non-shared entry constraint identifies its link rather than every link to the target.
  for (const constraint of sourcesOf(node).flatMap((source) => source.constraints ?? []))
    check(ownLimit(constraint, node, root), constraint.shared === false ? node.id : node.target.id)
  for (const categoryId of linkedCategories(node)) {
    const category = index.categories.get(categoryId)
    if (!category) continue
    const extra = withGroupModifiers(category)
    for (const constraint of category.constraints ?? []) {
      if (constraint.type === 'max' && constraint.field !== index.pointsTypeId)
        check(constraint, categoryId, category.id, category.name, extra)
    }
  }
  return errors
}

/**
 * How many times over a per-parent limit applies: once for every model holding the
 * child when its count is the unit's total, once otherwise. Groups hold no carrier
 * count of their own, so the models holding it are the nearest entry above them.
 */
function carriers(constraint: Constraint, node: Node, index: CatalogueIndex): number {
  if (constraint.scope !== 'parent') return 1
  const holder = entryParent(node)
  return scaleOf(
    node.link ?? node.target,
    node.parent ? index.definitions.get(node.parent.id) : undefined,
    index,
    Math.max(1, holder?.count ?? 1),
  )
}

/** A constraint's limit after any modifier aimed at it by id — how points limits change per game size. */
function constraintValue(
  constraint: Constraint,
  node: Node,
  root: Node,
  index: CatalogueIndex,
  census: Census,
  extra: readonly Modifier[] = [],
): number {
  let value = constraint.value
  for (const modifier of [...modifiersOf(node), ...extra]) {
    if (modifier.field !== constraint.id) continue
    const times = repeatCount(modifier, node, root, index, census)
    if (times === 0) continue
    const amount = Number(modifier.value)
    if (!Number.isFinite(amount)) continue
    value = modified(value, modifier.type, amount, times) ?? value
  }
  return value
}

function descendants(node: Node): Node[] {
  const all: Node[] = [node]
  for (const child of node.children) all.push(...descendants(child))
  return all
}
