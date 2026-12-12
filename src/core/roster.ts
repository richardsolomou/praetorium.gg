/** Saved picks are rebuilt and repriced against the current catalogue. */

import { byId } from './collections'
import { type CatalogueIndex, type Definition, resolve } from './catalogue'
import { isCollective, storesUnitTotal } from './collective'
import { childrenOf, MAX_DEPTH, maximumCount, maximumCountAt, type Option, pointsOf, requiredCount } from './definitions'
import { evaluate, type EvaluateOptions, type Selection, selectionCountBoundsAt } from './evaluate'
import { defaultSelection, expand, withChoice } from './expand'
import { allAt, at as selectionAt, countAt, updateSelection, withCounts } from './selection'
import { type ChoiceOptions, isUnitCompositionChoice, type UnitChoice, unitChoices, type UnitToggle, unitToggles } from './unitChoices'
import { boundedGroups, companionGroups, modelCountOf, sizeOf, type UnitSize } from './unitSize'
import { withModelCount, withUnitChoice, withUnitSpread } from './unitSpread'
import { type VsBuiltUnit, vsBuiltUnit } from './vsDataBuild'
import type { VsDataDefinitions } from './vsDataConstruction'

export const ROSTER_PICKS_MAX = 100

/**
 * What a player picked, in the form a saved list keeps.
 */
export type RosterPick = {
  entryId: string
  /** The catalogue that owns an allied unit; absent for the primary force. */
  catalogueId?: string
  models?: number
  choices?: Record<string, string>
  /**
   * How many of each option a group holds, for groups that hold more than one.
   *
   * "Eight keep the gauss blaster, two take tesla carbines" is a squad splitting
   * one group between two options, which a single chosen id cannot say.
   */
  spreads?: Record<string, Record<string, number>>
  /** Optional single entries such as Warlord, keyed by their catalogue path. */
  toggles?: Record<string, number>
  /** The position of the unit this one joins in the saved pick list. */
  attachedTo?: number
  /** The position of the transport this unit starts the battle in; kept on the unit a character joined, never on the character. */
  embarkedIn?: number
  /** The player's name for this unit, shown beside the datasheet name rather than replacing it. */
  nickname?: string
  /** The owner's private preparation note; see `withoutUnitNotes`. */
  note?: string
  /** Saved before a choice started on the option its card prints: a choice it never made stays on the cheapest, as it was. */
  floor?: true
  /**
   * The unit as VS Data's definitions field it, for a datasheet VS Data defines exactly: its model counts, its taken
   * selections, and its Enhancement, allegiance and Warlord model by VS Data ID, read against the VS Data unit `entryId`
   * names through `catalogue/legacy-ids/units.json`. A pick with it reads `models`, `choices`, `spreads` and `toggles` from
   * it instead, and keeps every other field.
   */
  vs?: VsPick
  /**
   * The frozen translation of a pick saved before VS Data, as the server attached it on a read: the builder prices, shows
   * and edits the pick from it until the player edits the pick, which saves it as `vs`. It is never stored (the pick
   * schema drops it), so every save, comparison and battle reads the pick as it is stored.
   */
  translatedVs?: VsPick
  /**
   * The retained rules version a pick's `vs` was saved in, where its list was later converted or copied into another:
   * the version a reader falls back to when the list's own no longer holds the pick.
   */
  rulesVersion?: string
}

/**
 * VS Data's saved roster unit (`VsRosterUnit`) without the unit, which the pick's datasheet names, or its size, which its
 * models give. A unit holds one Enhancement at most, an upgrade counting as one, as the core rules say.
 */
export type VsPick = {
  models: Record<string, number>
  options: Record<string, Record<string, number>>
  enhancement?: string
  allegiance?: string
  warlord?: string
  /**
   * Where a translation placed an item the saved pick named no carrier for, for the player to check: `item` is the chosen
   * option choice's VS Data ID, which may be a bundle holding the item, and `kind` the model ID of the kind carrying it.
   * Changing the unit's wargear or size drops it.
   */
  carrierGuessed?: { item: string; kind: string }
}

type BuildContext = ChoiceOptions & {
  /** Build at the floor of every choice, as `defaultSelection` does with `floor`. */
  floor?: boolean
  spreads?: Readonly<Record<string, Record<string, number>>>
  toggles?: Readonly<Record<string, number>>
}

/** A built pick. Its catalogue tree is optional: a reader that still needs one reads it through `catalogueTreeOf`. */
export type BuiltUnit = {
  selection?: Selection
  size: UnitSize
  choices: UnitChoice[]
  toggles: UnitToggle[]
  /** A VS pick's unit as VS Data fields it, which its size, models, wargear and points are read from. */
  vs?: VsBuiltUnit
  /**
   * A VS pick's loadout tree holds only the wargear its catalogue-mapped choices arm, so it lacks the weapons a choice no
   * catalogue option stands for gives, which its `vs` carriers hold.
   */
  treeLacksVsWeapons?: true
}

/**
 * A unit the catalogue alone builds, which always has its tree. `left` is each saved choice or group, by key, beneath a
 * Unit Composition option the unit isn't built at that the build moves onto nothing of the option it is: nothing there
 * matches it alone, the pick also saves the choice or group it would move onto (as twenty Cadian Shock Troops saved
 * with their own special weapons leave the ten's), or it holds an option that one lacks. The pick still saves it, for
 * the player to switch back to.
 */
export type CatalogueUnit = BuiltUnit & { selection: Selection; left?: readonly string[] }

/** A built pick's catalogue tree, for a reader that still needs one; every build makes one today. */
export function catalogueTreeOf(unit: { selection?: Selection }): Selection {
  if (!unit.selection) throw new Error('This unit has no catalogue tree.')
  return unit.selection
}

/** Names compared by their letters and digits alone, without the "upgrade" BSData adds to some. */
const sameName = (name: string) =>
  name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/\bupgrade$/, '')
    .replace(/[^a-z0-9]/g, '')

/**
 * A VS pick built: VS Data's unit, beside the datasheet's own build, where the catalogue has one, at its size with its
 * Warlord, Enhancement and allegiance, which whatever still reads the catalogue's selection tree (keywords, abilities, attachments, the simulator,
 * the BattleScribe export) reads in its place. The pick's own `choices`, `spreads` and `toggles`, where a translated pick
 * keeps them, arm that tree; `vs` overrules them on its size, Warlord, Enhancement and allegiance.
 * `enhancementOption` is the catalogue option the frozen maps file `vs.enhancement` under in the list's Detachments.
 */
export function buildVsUnit(
  pick: RosterPick & { vs: VsPick },
  index: CatalogueIndex,
  vs: { definitions: VsDataDefinitions; unit: string; enhancementOption?: string },
  context?: ChoiceOptions,
): BuiltUnit | null {
  const built = vsBuiltUnit(vs.definitions, vs.unit, pick.vs)
  const own = { ...context, spreads: pick.spreads, toggles: pick.toggles, floor: pick.floor }
  const plain = buildUnit(pick.entryId, index, built.size.models, pick.choices, own)
  // A unit only VS Data defines has no catalogue tree; VS Data alone fields it.
  if (!plain) return { size: { ...built.size, path: [] }, choices: [], toggles: [], vs: built }
  const special = (choice: UnitChoice) => /enhancement|upgrade/i.test(choice.name)
  const choices = Object.fromEntries(
    Object.entries(pick.choices ?? {}).filter(([key]) => !plain.choices.some((choice) => choice.key === key && special(choice))),
  )
  const holder = plain.choices.find((choice) => special(choice) && choice.options.some((option) => option.id === vs.enhancementOption))
  if (holder && vs.enhancementOption) choices[holder.key] = vs.enhancementOption
  const allegiance = pick.vs.allegiance && sameName(vs.definitions.get('allegiance', pick.vs.allegiance)?.name ?? pick.vs.allegiance)
  const sworn =
    allegiance &&
    plain.choices
      .flatMap((choice) => choice.options.map((option) => ({ key: choice.key, option })))
      .find(({ option }) => sameName(option.name) === allegiance || sameName(option.name).endsWith(allegiance))
  if (sworn) choices[sworn.key] = sworn.option.id
  const warlord = plain.toggles.find((toggle) => toggle.name === 'Warlord')
  const toggles = warlord ? { ...pick.toggles, [warlord.key]: pick.vs.warlord ? 1 : 0 } : pick.toggles
  const shell = buildUnit(pick.entryId, index, built.size.models, choices, { ...own, toggles })
  if (!shell) return null
  return { ...shell, size: { ...shell.size, ...built.size, options: built.size.options }, vs: built }
}

/**
 * The unit as the data hands it over, with the player's choices taken and resized to
 * `models`.
 *
 * One choice can close another: a sergeant given a combi-weapon has no hand left for
 * a power fist, and the catalogue says so by dropping that group's limit to nothing.
 * A choice the data will no longer accept is let go of rather than kept and reported,
 * because the player has already said what they want instead.
 */
export function buildUnit(
  entryId: string,
  index: CatalogueIndex,
  models?: number,
  choices?: Readonly<Record<string, string>>,
  context?: BuildContext,
): CatalogueUnit | null {
  const first = assemble(entryId, index, models, choices, context)
  if (!first || !Object.keys(choices ?? {}).length) return first
  const closed = new Set(
    evaluate([first.selection], index, context)
      .errors.filter((error) => error.limit?.max === 0)
      .map((error) => error.entryId),
  )
  if (!closed.size) return first
  const kept = Object.entries(choices ?? {}).filter(([key]) => {
    const groupId = key.split('/').at(-1)
    const definition = groupId ? index.definitions.get(groupId) : undefined
    return !definition || !closed.has(resolve(definition, index).id)
  })
  if (kept.length === Object.keys(choices ?? {}).length) return first
  return assemble(entryId, index, models, Object.fromEntries(kept), context) ?? first
}

function assemble(
  entryId: string,
  index: CatalogueIndex,
  models?: number,
  choices?: Readonly<Record<string, string>>,
  context?: BuildContext,
): CatalogueUnit | null {
  const base = defaultSelection(entryId, index, context)
  if (!base) return null

  // Choices first: an option can bring its own bodies, so sizing has to see them.
  const chosen = Object.entries(choices ?? {})
    .toSorted(([left], [right]) => left.split('/').length - right.split('/').length)
    .reduce((tree, [key, optionId]) => withUnitChoice(tree, key, optionId, index, context), base)
  const { sizes: fixedSizes, bundleKey } = fixedComposition(entryId, chosen, index, context)
  const fit = (tree: Selection) => (bundleKey ? withFittedModelGroups(entryId, tree, index, context) : tree)
  // A bundle the player picked already says how many models it fields.
  const requestedModels =
    bundleKey && choices?.[bundleKey]
      ? undefined
      : models === undefined || !fixedSizes.length
        ? models
        : fixedSizes.reduce((nearest, size) => (Math.abs(size - models) < Math.abs(nearest - models) ? size : nearest))
  // Saved keys beneath a composition option the unit isn't sized at, which the build moves onto nothing (`CatalogueUnit`).
  const leftBehind: string[] = []
  const sized =
    requestedModels === undefined
      ? fit(chosen)
      : withModelComposition(entryId, fit(chosen), requestedModels, new Set(Object.keys(choices ?? {})), fit, index, context)
  const composed = Object.entries(choices ?? {}).reduce((tree, [key, optionId]) => {
    if (!fixedSizes.length) return tree
    const request = compositionRequest(sized, key, index)
    if (!request || (request !== 'unplaced' && request.key === key)) return tree
    const replacement = request === 'unplaced' ? undefined : request.options.get(optionId)
    if (request !== 'unplaced' && replacement && choices?.[request.key] === undefined)
      return withUnitChoice(tree, request.key, replacement, index, context)
    leftBehind.push(key)
    return tree
  }, sized)
  const measured = sizeOf(composed, index)
  const composedSize = fixedSizes.length ? { ...measured, min: fixedSizes[0]!, max: fixedSizes.at(-1)!, options: fixedSizes } : measured
  const modelOption = (optionId: string) => {
    const definition = index.definitions.get(optionId)
    return definition && resolve(definition, index).type === 'model'
  }
  const modelGroup = (key: string) => {
    const definition = index.definitions.get(key.split('/').at(-1) ?? '')
    return definition && childrenOf(definition, index).some((option) => modelOption(option.id))
  }
  const compositionChoices = fixedSizes.length && context?.spreads ? unitChoices(entryId, composed, index, context) : []
  // Expand loadouts before their nested weapons; settle model allocations afterwards,
  // because a specialist's weapons determine how many bodies its parent group needs.
  const requests = Object.entries(context?.spreads ?? {})
    .flatMap(([key, counts]): [string, Record<string, number>][] => {
      if (!fixedSizes.length) return [[key, counts]]
      const request = compositionRequest(composed, key, index)
      if (!request) return []
      if (request !== 'unplaced' && request.key === key) return [[key, counts]]
      if (
        request === 'unplaced' ||
        context?.spreads?.[request.key] !== undefined ||
        Object.entries(counts).some(([id, count]) => count > 0 && !request.options.has(id))
      ) {
        leftBehind.push(key)
        return []
      }
      const choice = compositionChoices.find((candidate) => candidate.key === request.key)
      const mapped = Object.fromEntries<number>([
        ...(choice?.options.map((option) => [option.id, 0] as const) ?? []),
        ...Object.entries(counts).flatMap(([id, count]) => {
          const replacement = request.options.get(id)
          return replacement ? [[replacement, count] as const] : []
        }),
      ])
      let excess = Math.max(0, Object.values(mapped).reduce((sum, count) => sum + count, 0) - (choice?.room ?? Infinity))
      for (const [id, count] of Object.entries(mapped).toSorted((one, other) => other[1] - one[1])) {
        const removed = Math.min(count, excess)
        mapped[id] = count - removed
        excess -= removed
      }
      return [[request.key, mapped]]
    })
    .toSorted(([left], [right]) => {
      const leftModels = Boolean(modelGroup(left))
      const rightModels = Boolean(modelGroup(right))
      return Number(leftModels) - Number(rightModels) || (left.split('/').length - right.split('/').length) * (leftModels ? -1 : 1)
    })
  // A model is counted by the wargear it must carry, never by an upgrade it may go without.
  const governed = (key: string, optionId: string) =>
    modelOption(optionId) &&
    requests.some(([other]) => {
      const group = index.definitions.get(other.split('/').at(-1) ?? '')
      return other.startsWith(`${key}/${optionId}/`) && group !== undefined && requiredCount(group, index) > 0
    })
  const applySpread = (tree: Selection, [key, counts]: [string, Record<string, number>]) => {
    const removedParent = requests.some(([parent, held]) =>
      Object.entries(held).some(([optionId, count]) => count === 0 && !modelOption(optionId) && key.startsWith(`${parent}/${optionId}/`)),
    )
    if (removedParent) return tree
    const own = Object.entries(counts).filter(([optionId]) => !governed(key, optionId))
    return own.length ? withUnitSpread(tree, key, Object.fromEntries(own), index, context) : tree
  }
  const spread = fit(requests.reduce(applySpread, composed))
  const toggled = withCounts(
    spread,
    Object.entries(context?.toggles ?? {}).map(([key, count]) => ({ path: key.split('/'), count })),
  )
  const size = modelCountOf(toggled, index) === modelCountOf(composed, index) ? composedSize : sizeOf(toggled, index)
  const fittedContext = fixedSizes.length ? { ...context, spreads: Object.fromEntries(requests) } : context

  if (requestedModels === undefined || !size.path.length || requestedModels === size.models) {
    const fitted = refit(toggled, index, 1, context)
    return withLeft(finishUnit(entryId, settleProfileWeaponSwaps(fitted, index, context), size, index, fittedContext), leftBehind)
  }

  const wanted = Math.min(Math.max(requestedModels, size.min), size.max)
  const squadSized = withSquadResized(toggled, size.path, wanted - size.models, index)
  const resized = grownCompanions(squadSized, size.path, requestedModels - wanted, index, context)
  const resizedModel = `${size.path.join('/')}/`
  // A spread the smaller squad could not hold is asked again at the size requested, since a limit can depend on it,
  // as a Neophyte squad arms its second pair of heavy weapons only at twenty models and ten Purifiers field four specialists.
  const carried = (key: string) => allAt(resized, key.split('/').slice(0, -1)).reduce((total, model) => total + (model.count ?? 1), 0)
  const asked = (counts: Record<string, number>) => Object.values(counts).reduce((total, count) => total + count, 0)
  const capGrew = (key: string) => {
    const path = key.split('/')
    const group = index.definitions.get(path.at(-1) ?? '')
    if (!group) return false
    return (maximumCountAt(resized, path, group, index, context) ?? 0) > (maximumCountAt(toggled, path, group, index, context) ?? 0)
  }
  const restored = requests
    .filter(([key, counts]) => (modelGroup(key) ? capGrew(key) : key.startsWith(resizedModel) || carried(key) < asked(counts)))
    .reduce(applySpread, resized)
  const selection = refit(restored, index, 1, context)
  return withLeft(
    finishUnit(
      entryId,
      settleProfileWeaponSwaps(selection, index, context),
      { ...size, models: wanted + modelCountOf(resized, index) - modelCountOf(squadSized, index) },
      index,
      fittedContext,
    ),
    leftBehind,
  )
}

/** A built unit with the saved keys its build left behind, where there are any; set in place to keep its lazy toggles. */
const withLeft = (unit: CatalogueUnit, left: readonly string[]): CatalogueUnit => (left.length ? Object.assign(unit, { left }) : unit)

/** Resizes the squad, passing what its own group cannot take to the unit's other required model groups, as twenty Boyz take a second Nob. */
function withSquadResized(selection: Selection, squad: readonly string[], change: number, index: CatalogueIndex): Selection {
  const groups = boundedGroups(selection, index)
  const own = groups.find((group) => group.adjust.join('/') === squad.join('/'))
  const companions = own ? companionGroups(groups, own) : []
  const clamped = (group: { min: number; max: number; total: number }, wanted: number) =>
    Math.min(group.max, Math.max(group.min, group.total + wanted)) - group.total
  const resize = (tree: Selection, path: readonly string[], by: number) =>
    withModelCount(tree, path, Math.max(0, countAt(tree, path) + by), index)
  const taken = own && companions.length ? clamped(own, change) : change
  let left = change - taken
  return companions.reduce(
    (tree, group) => {
      const by = clamped(group, left)
      left -= by
      return by ? resize(tree, group.adjust, by) : tree
    },
    resize(selection, squad, taken),
  )
}

/** A full squad can open another of its fixed companions, as twenty Neurogaunts field a second Nodebeast, for a list asking for more than the squad holds. */
function grownCompanions(selection: Selection, squad: readonly string[], spare: number, index: CatalogueIndex, context?: BuildContext) {
  const modelPaths = (node: Selection, trail: string[]): string[][] =>
    (node.selections ?? []).flatMap((child) => {
      const here = [...trail, child.id]
      const definition = index.definitions.get(child.id)
      return [...(definition && resolve(definition, index).type === 'model' ? [here] : []), ...modelPaths(child, here)]
    })
  let grown = selection
  let left = spare
  for (const path of modelPaths(selection, [])) {
    const definition = index.definitions.get(path.at(-1)!)!
    const count = countAt(grown, path)
    if (left <= 0 || path.join('/') === squad.join('/') || maximumCount(definition, index) !== count) continue
    const opened = Math.min(left, Math.max(0, (maximumCountAt(grown, path, definition, index, context) ?? count) - count))
    if (!opened) continue
    grown = withCounts(grown, [{ path, count: count + opened }])
    left -= opened
  }
  return grown
}

function settleProfileWeaponSwaps(selection: Selection, index: CatalogueIndex, context: BuildContext = {}): Selection {
  const roster = context.roster?.includes(selection) ? context.roster : [...(context.roster ?? []), selection]
  const updates: { path: string[]; count: number }[] = []
  const walk = (node: Selection, path: string[]) => {
    const definition = index.definitions.get(node.id)
    const target = definition && resolve(definition, index)
    if (definition && target && (target.type === 'model' || path.length === 0)) {
      for (const child of childrenOf(definition, index)) {
        if (
          !child.definition.modifiers?.some(
            (modifier) =>
              (modifier.field.startsWith('profile-default-') || modifier.field.startsWith('profile-swap-')) &&
              modifier.conditions?.some((condition) => condition.scope === 'roster'),
          )
        )
          continue
        const required = requiredCount(child.definition, index, { ...context, roster })
        const maximum = maximumCount(child.definition, index, { ...context, roster })
        if (required !== maximum) continue
        const childPath = [...path, child.id]
        if (countAt(selection, childPath) !== required) updates.push({ path: childPath, count: required })
      }
    }
    for (const child of node.selections ?? []) walk(child, [...path, child.id])
  }
  walk(selection, [])
  return updates.length ? withCounts(selection, updates) : selection
}

/** Fixed model-count alternatives offered by a unit-composition choice, and that choice's key when its options bundle their models. */
function fixedComposition(
  entryId: string,
  selection: Selection,
  index: CatalogueIndex,
  context?: ChoiceOptions,
): { sizes: number[]; bundleKey: string | null } {
  for (const choice of unitChoices(entryId, selection, index, context)) {
    if ((!isUnitCompositionChoice(choice) && !choice.bundlesModels) || choice.room !== 1 || choice.options.length < 2) continue
    const fielded = (tree: Selection) =>
      modelCountOf(choice.bundlesModels ? withFittedModelGroups(entryId, tree, index, context) : tree, index)
    const counts = [fielded(selection), ...choice.options.map((option) => fielded(withChoice(selection, choice.key, option.id, index)))]
    const sizes = [...new Set(counts)].toSorted((left, right) => left - right)
    if (sizes.length > 1) return { sizes, bundleKey: choice.bundlesModels ? choice.key : null }
  }
  return { sizes: [], bundleKey: null }
}

/** Models in a bundle beyond its largest kind, as a "1 mauler chainblade, 16 chainblades" has one. */
function bundleSpecialists(optionId: string, index: CatalogueIndex): number {
  const definition = index.definitions.get(optionId)
  const counts = definition
    ? childrenOf(definition, index)
        .filter((child) => resolve(child.definition, index).type === 'model')
        .map((child) => requiredCount(child.definition, index))
    : []
  return counts.reduce((total, count) => total + count, 0) - Math.max(0, ...counts)
}

/** A choice's bundles, those closest to the weapons held now first. */
function nearestBundlesFirst(choice: UnitChoice, index: CatalogueIndex): UnitChoice['options'] {
  const held = bundleSpecialists(choice.options.find((option) => option.count > 0)?.id ?? '', index)
  const distance = (option: UnitChoice['options'][number]) => Math.abs(bundleSpecialists(option.id, index) - held)
  return choice.options.toSorted((one, other) => distance(one) - distance(other))
}

/** Holds each group of models to what the squad's size allows, as twenty Jakhals field two Dishonoured where ten field one. */
function withFittedModelGroups(entryId: string, selection: Selection, index: CatalogueIndex, context?: ChoiceOptions): Selection {
  return unitChoices(entryId, selection, index, context).reduce((tree, choice) => {
    if (choice.options.some((option) => option.profile === undefined)) return tree
    const held = choice.options.reduce((total, option) => total + option.count, 0)
    const bounds = selectionCountBoundsAt(tree, choice.key.split('/'), index, context)
    if (!bounds) return tree
    const wanted = Math.min(bounds.maximum ?? held, Math.max(held, bounds.minimum))
    if (wanted === held) return tree
    const ordered = choice.options.toSorted(
      (one, other) => other.count - one.count || Number(other.default ?? 0) - Number(one.default ?? 0),
    )
    let left = wanted
    const counts = Object.fromEntries(
      ordered.map((option) => {
        const kept = Math.min(option.count, left)
        left -= kept
        return [option.id, kept]
      }),
    )
    counts[ordered[0]!.id]! += left
    return withUnitSpread(tree, choice.key, counts, index, context)
  }, selection)
}

/**
 * Carry equipment between fixed compositions only when its catalogue names and types match uniquely.
 * A container named for its composition's size ("9 Shock Troopers" beside "18 Shock Troopers") is
 * followed when exactly one container of its type leads on to the rest of the saved path. `'unplaced'` where the key
 * is beneath a composition option the unit isn't built at and nothing of the one it is matches it alone, as the
 * 10-model squad's "9 Shock Troopers" group itself has no match among the 20-model squad's.
 */
function compositionRequest(
  selection: Selection,
  key: string,
  index: CatalogueIndex,
): { key: string; options: Map<string, string> } | 'unplaced' | null {
  const equivalent = (id: string, options: readonly Option[]) => {
    const source = index.definitions.get(id)
    if (!source) return undefined
    const target = resolve(source, index)
    const matches = options.filter((option) => {
      const candidate = resolve(option.definition, index)
      return candidate.name === target.name && candidate.type === target.type
    })
    return options.find((option) => option.id === id) ?? (matches.length === 1 ? matches[0] : undefined)
  }
  const ids = key.split('/')
  let movedOff = false
  const walk = (
    parent: Definition | undefined,
    at: number,
    path: string[],
    changed: boolean,
  ): { path: string[]; parent: Definition } | null => {
    if (changed) movedOff = true
    if (!parent) return null
    if (at === ids.length) return { path, parent }
    const id = ids[at]!
    const target = resolve(parent, index)
    const options = childrenOf(parent, index)
    const composition =
      target.type === undefined &&
      isUnitCompositionChoice({
        name: target.name ?? '',
        options: options.map((option) => ({ name: resolve(option.definition, index).name })),
      })
    const held = composition ? selectionAt(selection, path)?.selections?.filter((child) => (child.count ?? 1) > 0) : undefined
    const next: Option | undefined =
      held?.length === 1
        ? options.find((option) => option.id === held[0]!.id)
        : changed
          ? equivalent(id, options)
          : options.find((option) => option.id === id)
    if (next) return walk(next.definition, at + 1, [...path, next.id], changed || next.id !== id)
    const source = index.definitions.get(id)
    if (!changed || !source || at === ids.length - 1) return null
    const type = resolve(source, index).type
    const routes = options
      .filter((option) => resolve(option.definition, index).type === type)
      .flatMap((option) => walk(option.definition, at + 1, [...path, option.id], true) ?? [])
    return routes.length === 1 ? routes[0]! : null
  }
  const found = walk(index.definitions.get(selection.id), 0, [], false)
  if (!found) return movedOff ? 'unplaced' : null
  const { path, parent } = found
  const original = index.definitions.get(key.split('/').at(-1) ?? '')
  if (!original) return null
  const destination = childrenOf(parent, index)
  const options = childrenOf(original, index).flatMap((option) => {
    const replacement = equivalent(option.id, destination)
    return replacement ? [[option.id, replacement.id] as const] : []
  })
  return { key: path.join('/'), options: new Map(options) }
}

/**
 * Whether a unit fields a saved choice's option where its key puts it, the key naming a path through the datasheet.
 * The build files a saved choice under whatever path its key names, so a stale key is in the tree it made but not here.
 * A lone upgrade's key already ends in the upgrade it saves. A model split across selections may carry it on any of them.
 */
export function fieldsSavedChoice(selection: Selection, key: string, optionId: string, index: CatalogueIndex) {
  const steps = key.split('/')
  const path = steps.at(-1) === optionId ? steps : [...steps, optionId]
  let holder = index.definitions.get(selection.id)
  for (const id of path) {
    holder = holder && childrenOf(holder, index).find((child) => child.id === id)?.definition
    if (!holder) return false
  }
  return allAt(selection, path).some((held) => (held.count ?? 1) > 0)
}

export function resolveUnitChoice(selection: Selection, key: string, optionId: string, index: CatalogueIndex) {
  const request = compositionRequest(selection, key, index)
  if (request === 'unplaced') return null
  const replacement = request?.options.get(optionId)
  return request && replacement ? { key: request.key, optionId: replacement } : null
}

function finishUnit(entryId: string, selection: Selection, size: UnitSize, index: CatalogueIndex, context?: BuildContext): CatalogueUnit {
  const choices = unitChoices(entryId, selection, index, context)
  const completed = choices.reduce((tree, choice) => {
    const path = choice.key.split('/')
    const group = index.definitions.get(path.at(-1) ?? '')
    const named = group && 'defaultSelectionEntryId' in group ? group.defaultSelectionEntryId : undefined
    const option =
      choice.options.find((candidate) => candidate.id === named) ?? choice.options.toSorted((left, right) => left.points - right.points)[0]
    const selectedLoadout = path.slice(0, -1).some((id, at) => {
      const definition = index.definitions.get(id)
      return definition && resolve(definition, index).type === 'upgrade' && countAt(selection, path.slice(0, at + 1)) > 0
    })
    const missingRequired =
      selectedLoadout &&
      !choice.optional &&
      choice.room === 1 &&
      option?.points === 0 &&
      choice.options.every((candidate) => candidate.count === 0)
    // The group the unit is sized by is filled by its own models, not by defaulting an option.
    const sizing = choice.key === size.path.slice(0, -1).join('/')
    const defaultedComposition =
      isUnitCompositionChoice(choice) && choice.optional && choice.options.length === 1 && option?.points === 0 && !sizing
    if ((!missingRequired && !defaultedComposition) || !option || context?.spreads?.[choice.key] !== undefined) return tree
    return withUnitSpread(tree, choice.key, { [option.id]: defaultedComposition ? option.max : 1 }, index, context)
  }, selection)
  const completedChoices = completed === selection ? choices : unitChoices(entryId, completed, index, context)
  // When growing an identical squad, or one holding an option the whole squad takes, copy that loadout to new models; preserve an imported split and report its illegality separately.
  const settled = completedChoices.reduce((tree, choice) => {
    const held = choice.options.filter((option) => option.count > 0)
    const asked = context?.spreads?.[choice.key] ?? {}
    const stated = choice.options.filter((option) => (asked[option.id] ?? 0) > 0)
    const sweeping = held.find((option) => option.wholeSquad)
    const chosen = choice.uniform
      ? stated.length > 1
        ? undefined
        : (stated[0] ?? held.toSorted((one, other) => other.count - one.count)[0])
      : sweeping && stated.every((option) => option === sweeping)
        ? sweeping
        : undefined
    if (held.length < 2 || !chosen) return tree
    return withUnitSpread(
      tree,
      choice.key,
      Object.fromEntries(choice.options.map((option) => [option.id, option.id === chosen.id ? choice.room : 0])),
      index,
      context,
    )
  }, completed)
  const armed = withUnitRequiredWargear(settled, index, context)

  const settledChoices = armed === completed ? completedChoices : unitChoices(entryId, armed, index, context)
  const bundleBySize = (choice: UnitChoice) => {
    const sizes = new Map<number, string>()
    for (const option of nearestBundlesFirst(choice, index)) {
      const fitted = withFittedModelGroups(entryId, withChoice(settled, choice.key, option.id, index), index, context)
      const models = modelCountOf(fitted, index)
      if (!sizes.has(models)) sizes.set(models, option.id)
    }
    return Object.fromEntries(sizes)
  }

  let toggles: UnitToggle[] | undefined
  return {
    selection: armed,
    size,
    choices: settledChoices.map((choice) => (choice.bundlesModels ? { ...choice, bundleBySize: bundleBySize(choice) } : choice)),
    get toggles() {
      return (toggles ??= unitToggles(entryId, armed, index, context))
    },
  }
}

/** Picks a fixed composition whose expanded models exactly match the requested size. */
function withModelComposition(
  entryId: string,
  selection: Selection,
  models: number,
  explicit: ReadonlySet<string>,
  fit: (selection: Selection) => Selection,
  index: CatalogueIndex,
  context?: BuildContext,
): Selection {
  if (modelCountOf(selection, index) === models) return selection
  const scaled = withProportionalModels(selection, models, index)
  if (modelCountOf(scaled, index) === models) return scaled
  // Only a pick that saved neither choices nor spreads is resized afresh, growing its bodies first. One that saved choices
  // is sized as it was when saved, with any spreads laid out after: a VS Data pick translated from saved choices, as
  // Bullgryn with mauls, or Sword Brethren saved with an Upgrade beside their brothers' weapons, whose spreads hold no
  // count for the brother with lightning claws they were saved with. Only one that saved spreads alone grows just the
  // models those spreads hold.
  const spreads = !explicit.size && Object.keys(context?.spreads ?? {}).length ? context?.spreads : undefined
  const afresh = !explicit.size && !spreads
  const fitted = withOptionalModels(selection, models, index, afresh, spreads)
  if (modelCountOf(fitted, index) === models) return fitted
  for (const choice of unitChoices(entryId, selection, index, context)) {
    if ((explicit.has(choice.key) && !isUnitCompositionChoice(choice)) || choice.room !== 1) continue
    const options = choice.bundlesModels ? nearestBundlesFirst(choice, index) : choice.options
    for (const option of options) {
      // A saved pick takes no model it did not save, here as in `withOptionalModels`: its squad grows in its own resize.
      if (unsavedModel(spreads, choice.key, option.id, index)) continue
      const candidate = fit(withChoice(selection, choice.key, option.id, index))
      if (modelCountOf(candidate, index) === models) return candidate
      const completed = withOptionalModels(candidate, models, index, afresh, spreads)
      if (modelCountOf(completed, index) === models) return completed
    }
  }
  return selection
}

/** Scales every bounded model group together when the requested composition is an exact multiple. */
function withProportionalModels(selection: Selection, models: number, index: CatalogueIndex): Selection {
  const current = modelCountOf(selection, index)
  if (!current || models <= current || models % current !== 0) return selection
  const factor = models / current
  const groups = boundedGroups(selection, index)
  if (!groups.length) return selection
  const overrides = groups.map((group) => ({ path: group.adjust, count: countAt(selection, group.adjust) * factor }))
  if (overrides.some((override, position) => override.count > groups[position]!.max)) return selection
  const scaled = withCounts(selection, overrides)
  return modelCountOf(scaled, index) === models ? scaled : selection
}

type ModelSlot = { path: string[]; definition: Definition; current: number; max: number; required: boolean }

/**
 * Fills bounded model slots when they are the exact remainder of a requested composition.
 *
 * A squad grows its bodies here only when it is resized `afresh`. A saved pick leaves them to the squad's own resize once
 * its choices and spreads are in place, and one with saved `spreads` grows only its groups' defaults and the models it
 * saved. Grown here first, ten Intercessors saved with a grenade launcher
 * filled with plain Intercessors and had no room left for it, and a Crisis team saved with a drone on one suit lost it.
 * A model it did not save is never added, so a squad saved with its weapons alone takes no grenade launcher either.
 */
function withOptionalModels(
  selection: Selection,
  models: number,
  index: CatalogueIndex,
  afresh: boolean,
  spreads?: Readonly<Record<string, Record<string, number>>>,
): Selection {
  let remaining = models - modelCountOf(selection, index)
  if (remaining <= 0) return selection

  // A squad grows by the model its group defaults to, then by the body its size is counted in, before it takes on a
  // kind it may go without, because the MFM adjustment in `src/shared/unitPoints.ts` is measured against that default
  // build. Four Reavers are three riders and their Champion, not two riders and a Blaster, and eleven Neophyte Hybrids
  // carry another firearm, not the Cult Icon.
  const growthOrder = (slot: ModelSlot) => {
    const parent = index.definitions.get(slot.path.at(-2) ?? '')
    if (parent && 'defaultSelectionEntryId' in parent && parent.defaultSelectionEntryId === slot.path.at(-1)) return 0
    return slot.required ? 1 : 2
  }
  // A model offered on its own is its own choice, keyed by its path; one in a group is keyed by the group.
  const asked = (slot: ModelSlot) => {
    const id = slot.path.at(-1)!
    return (spreads?.[slot.path.join('/')]?.[id] ?? spreads?.[slot.path.slice(0, -1).join('/')]?.[id] ?? 0) > 0
  }
  const slots = modelSlots(selection, afresh ? sizeOf(selection, index).path : [], index)
    .filter((slot) => !spreads || growthOrder(slot) === 0 || asked(slot))
    .toSorted((one, other) => growthOrder(one) - growthOrder(other))
  let result = selection
  for (const slot of slots) {
    if (!remaining) break
    const parentPath = slot.path.slice(0, -1)
    const parent = index.definitions.get(parentPath.at(-1) ?? '')
    const cap = parent && resolve(parent, index).type === undefined ? maximumCount(parent, index) : null
    const occupied = selectionAt(result, parentPath)?.selections?.reduce((total, child) => total + (child.count ?? 1), 0) ?? 0
    const room = cap === null ? remaining : Math.max(0, cap - occupied)
    const added = Math.min(remaining, slot.max - slot.current, room)
    if (added <= 0) continue
    const count = slot.current + added
    // A body the squad already fields keeps what it was given, as the squad's own resize keeps it.
    if (slot.required) result = withModelCount(result, slot.path, count, index)
    else {
      const shallow = withCounts(result, [{ path: slot.path, count }])
      result = updateSelection(shallow, slot.path, () => expand(slot.path.at(-1)!, slot.definition, index, MAX_DEPTH, count, new Set(), 1))
    }
    remaining -= added
  }
  return remaining ? selection : result
}

/** A model a saved pick's choice offers that the pick neither saved nor takes by default, so sizing must not add it. */
function unsavedModel(
  spreads: Readonly<Record<string, Record<string, number>>> | undefined,
  key: string,
  optionId: string,
  index: CatalogueIndex,
): boolean {
  if (!spreads || (spreads[key]?.[optionId] ?? 0) > 0) return false
  const option = index.definitions.get(optionId)
  const group = index.definitions.get(key.split('/').at(-1) ?? '')
  if (group && 'defaultSelectionEntryId' in group && group.defaultSelectionEntryId === optionId) return false
  return option !== undefined && resolve(option, index).type === 'model'
}

/**
 * The models a unit can field more of: those it may go without, and the body its size is counted in.
 * Another model it must field, such as a second Nob, is the squad's companion and grows only with the squad.
 */
function modelSlots(selection: Selection, body: readonly string[], index: CatalogueIndex): ModelSlot[] {
  const found: ModelSlot[] = []
  const walk = (node: Selection, trail: string[], depth: number, seen: Set<string>) => {
    const definition = index.definitions.get(node.id)
    if (!definition) return
    const target = resolve(definition, index)
    if (depth <= 0 || seen.has(target.id)) return
    const visited = new Set(seen).add(target.id)
    const present = byId(node.selections ?? [])

    for (const child of childrenOf(definition, index)) {
      const inner = resolve(child.definition, index)
      const here = [...trail, child.id]
      const held = present.get(child.id)
      if (inner.type === 'model') {
        const min = requiredCount(child.definition, index)
        const current = held?.count ?? 0
        const isBody = Boolean(held) && here.join('/') === body.join('/')
        // A body often states only its minimum and leaves the maximum to its group, whose room then bounds it.
        const max = maximumCount(child.definition, index) ?? (isBody && target.type === undefined ? maximumCount(definition, index) : null)
        if ((min === 0 || isBody) && max !== null && max > current)
          found.push({ path: here, definition: child.definition, current, max, required: min > 0 })
        continue
      }
      if (inner.type === undefined && !held) {
        const models = childrenOf(child.definition, index).filter((option) => resolve(option.definition, index).type === 'model')
        if (models.length === 1) {
          const model = models[0]!
          const min = requiredCount(model.definition, index)
          const max = maximumCount(model.definition, index)
          if (min === 0 && max !== null && max > 0) {
            found.push({ path: [...here, model.id], definition: model.definition, current: 0, max, required: false })
          }
        }
        continue
      }
      if (held) walk(held, here, depth - 1, visited)
    }
  }
  walk(selection, [], MAX_DEPTH, new Set())
  return found
}

/**
 * A model's group the unit's own wargear makes it fill, as a Hesyr carries whichever ranged
 * weapon the rest of the squad took: expanding the model alone cannot see the squad, so it starts empty.
 */
function withUnitRequiredWargear(selection: Selection, index: CatalogueIndex, options: EvaluateOptions = {}): Selection {
  let tree = selection
  const visit = (node: Selection, path: readonly string[]) => {
    const definition = index.definitions.get(node.id)
    if (definition && resolve(definition, index).type === 'model' && (node.count ?? 1) > 0) {
      for (const group of childrenOf(definition, index)) {
        if (resolve(group.definition, index).type !== undefined || node.selections?.some((held) => held.id === group.id)) continue
        const required = childrenOf(group.definition, index).find(
          (option) => (selectionCountBoundsAt(tree, [...path, group.id, option.id], index, options)?.minimum ?? 0) > 0,
        )
        if (required) tree = withUnitChoice(tree, [...path, group.id].join('/'), required.id, index, options)
      }
    }
    for (const child of node.selections ?? []) visit(child, [...path, child.id])
  }
  visit(selection, [])
  return tree === selection ? selection : refit(tree, index, 1, options)
}

/**
 * Fills every per-model group to the number of models holding it.
 *
 * A squad's weapons are collective — one number for the whole unit — so growing the
 * squad leaves them behind, and a ten-model squad ends up carrying five guns. The
 * group is always full: reducing one option means increasing another, which is what
 * "eight blasters and two carbines" means and what the data's per-model minimum
 * insists on. Anything a player has deliberately put in the group stays; only the
 * shortfall moves, and it goes to the option the data names as the default.
 */
function refit(selection: Selection, index: CatalogueIndex, carriers: number, options: EvaluateOptions = {}): Selection {
  const definition = index.definitions.get(selection.id)
  const target = definition ? resolve(definition, index) : undefined
  const held = target?.type === undefined ? carriers : Math.max(1, selection.count ?? 1)

  const children = (selection.selections ?? []).map((child) => {
    const childDefinition = index.definitions.get(child.id)
    const inner = childDefinition ? resolve(childDefinition, index) : undefined
    // A group of collective wargear: fill it, without disturbing what is chosen.
    // Only wargear — a group of models is what the squad's own size means, and
    // filling that would overrule the number of models asked for.
    if (inner?.type === undefined && (child.selections ?? []).length) {
      const groupOptions = childDefinition ? childrenOf(childDefinition, index) : []
      const wargear = groupOptions.filter(
        (option) => isCollective(option.definition, index) && resolve(option.definition, index).type === 'upgrade',
      )
      // Only what the data insists every model carries. An optional group is a
      // choice for the player, and filling it puts points on a list nobody asked
      // for — the same reason `defaultSelection` leaves optional upgrades out.
      const need = childDefinition && wargear.length ? requiredCount(childDefinition, index) * held : 0
      const named = inner && 'defaultSelectionEntryId' in inner ? inner.defaultSelectionEntryId : undefined
      const filled = need > 0 ? fill(child, need, named, groupOptions, index) : child
      return refit(filled, index, held, options)
    }
    // A mandatory upgrade stored as the unit's total: one per model, as the data asks.
    // Models are excluded for the same reason groups of them are — how many bodies a
    // squad fields is the squad's size, and refitting it would overrule the size asked for.
    if (childDefinition && definition && storesUnitTotal(childDefinition, definition, index) && inner?.type === 'upgrade') {
      const need = requiredCount(childDefinition, index) * held
      const maximum = maximumCount(childDefinition, index, options)
      const ceiling = maximum === null ? Number.POSITIVE_INFINITY : maximum * held
      const count =
        target?.type === 'model' && held === 1 && maximum !== null && maximum > requiredCount(childDefinition, index)
          ? Math.min(ceiling, child.count ?? 1)
          : need
      return refit(need > 0 ? { ...child, count: Math.max(need, count) } : child, index, held, options)
    }
    return refit(child, index, held, options)
  })

  return children.length ? { ...selection, selections: children } : selection
}

/**
 * Moves a group's shortfall onto its default option.
 *
 * The default is the one the data names, and failing that the cheapest — the same
 * order `defaultSelection` fills a group in, and for the same reason: filling with
 * the priciest option puts points on a list nobody asked for.
 */
function fill(group: Selection, room: number, defaultId: string | undefined, options: readonly Option[], index: CatalogueIndex): Selection {
  const held = group.selections ?? []
  const total = held.reduce((sum, option) => sum + (option.count ?? 0), 0)
  // Never trims: holding more than the minimum is the player's business, and only
  // the shortfall is this function's.
  if (total >= room || !held.length) return group

  const price = (selection: Selection) => {
    const option = options.find((candidate) => candidate.id === selection.id)
    return option ? pointsOf(option, index) : 0
  }
  const cheapest = held.toSorted((left, right) => price(left) - price(right))[0]!
  const moving = held.find((option) => option.id === defaultId) ?? cheapest

  const adjusted = Math.max(0, (moving.count ?? 0) + (room - total))
  return { ...group, selections: held.map((option) => (option === moving ? { ...option, count: adjusted } : option)) }
}
