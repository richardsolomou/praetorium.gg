/** Read from VS Data's definitions rather than from the built unit, because what a unit *may* take is a property of the data. */

import type { ModelKind } from './unitShape'
import type { VsDataDefinitions } from './vsDataConstruction'
import { pointsAt } from './vsDataPoints'
import {
  beforeEnhancement,
  enhancementAdmits,
  keywordsOf,
  modelBounds,
  modelCounts,
  musteredCharacter,
  type VsRoster,
  type VsRosterUnit,
  wargearPoints,
} from './vsDataRoster'
import { vsFirstFielding, vsUnitOptions, vsUnitSize, vsWithChoice } from './vsDataUnit'

export type UnitChoice = {
  /** A `/`-joined path the caller can round-trip. */
  key: string
  name: string
  /** Empty when nothing is taken, which an optional group starts out as. */
  chosen: string
  /** An enhancement is a choice a list may simply decline. */
  optional: boolean
  /**
   * The group hangs off a model the squad need not include, so emptying it takes the carrier away instead of being a
   * violation.
   */
  carried: boolean
  /** One is an either-or; more is a squad dividing itself, which wants a count against each option. */
  room: number
  /** Counted across the group's carriers. */
  least?: number
  /** Each model has multiple slots in this group, separate from its other equipment. */
  multiplePerModel?: true
  /**
   * Its options replace only their own wargear, so a press trades only between them and shares its models with no other
   * choice.
   */
  ownSlot?: true
  /** What it gives comes on top of what the model holds, as VS Data's "wargear" options do. */
  addsOnly?: true
  /** Other choices each model may answer only one of with this one, as a Tempestus Scion's swap and its add-ons. */
  oneWith?: string[]
  /** In VS Data's reference words: "Only for a unit that takes Flamer." */
  prerequisites?: string[]
  /** The place on the model, or the role in the squad, every choice fills, as Sponsons. */
  slotLabel?: string
  /** What each choice takes away from its carrier, and what each piece of it costs. */
  replaces?: { name: string; count: number; points: number }[]
  /** At the unit's size, by choice ID; `each` is what one block allows where a cap grows with the unit. */
  caps?: { choices: string[]; max: number; each: number; perModels?: number }[]
  /** Limits on named wargear it shares with other options, at the unit's size. */
  joint?: { choices: string[]; max: number }[]
  /** Taking an option also sets the squad's size, as Jakhals' "8 chainblades" and "17 chainblades" do. */
  bundlesModels?: true
  /** The bundle to hold at each size: the one closest to the weapons held now. */
  bundleBySize?: Record<number, string>
  /**
   * "All models in this unit can each have…" is one decision, and the data calls a squad holding both an error, so without
   * this the pane would offer counts and only object once used.
   */
  uniform: boolean
  /**
   * `profile` is set when the option is a model rather than a piece of wargear, and
   * names the kind of model it is one loadout of.
   */
  options: {
    id: string
    name: string
    points: number
    count: number
    min: number
    max: number
    /** The option its group names as the ordinary allocation to replace first. */
    default?: boolean
    /** A sibling selection can lower this minimum as part of the same edit. */
    mutableMin?: boolean
    /** Taking any of this option closes every other one, so the squad takes it all together or not at all. */
    wholeSquad?: true
    profile?: string | null
  }[]
  /**
   * Null when the choice is every model's; `profile` is the unit profile the model shares with its siblings, which
   * separates the kinds a datasheet names from the per-loadout entries the catalogue splits each into.
   */
  owner: { id: string; name: string; profile: string | null } | null
}

/** `required` marks a unit that must be the army's Warlord whenever it is taken. */
export type UnitToggle = { key: string; name: string; selected: boolean; required?: true; kind?: 'warlord' }

// Prices from older builds and offline downloads expose only the generated label until they are refreshed.
export const isWarlordToggle = (toggle: Pick<UnitToggle, 'kind' | 'name'>) =>
  toggle.kind === 'warlord' || (toggle.kind === undefined && toggle.name === 'Warlord')

export const hasWarlordToggle = (toggles: readonly Pick<UnitToggle, 'kind' | 'name' | 'selected'>[]) =>
  toggles.some((toggle) => isWarlordToggle(toggle) && toggle.selected)

/** Another unit of the list holds the Warlord, which a VS pick's model that must hold it then yields. */
export type ChoiceOptions = { warlordElsewhere?: true }

const MODEL_COUNT = /^\d+\s+models?$/i

/** Older catalogue groups name their composition, or list only model counts as with Wolf Scouts. VS sizes come from the unit record. */
export const isLegacyUnitCompositionChoice = ({ name, options }: { name: string; options: readonly { name?: string }[] }) =>
  name.trim().toLowerCase() === 'unit composition' ||
  (options.length > 0 && options.every((option) => MODEL_COUNT.test(option.name?.trim() ?? '')))

export const VS_MODELS = 'models'
export const VS_ENHANCEMENT = 'enhancement'
export const VS_UPGRADE = 'upgrade'
export const VS_ALLEGIANCE = 'allegiance'

/**
 * `units` are read for the conditions that name a Warlord; `warlordElsewhere` is set where another unit, VS pick or not,
 * holds it.
 */
export type VsChoiceContext = {
  roster?: Pick<VsRoster, 'faction' | 'detachments' | 'grantingDetachments'> & { units?: VsRoster['units'] }
  warlordElsewhere?: boolean
  /** Given where the list decides this apart from the Detachments it holds. */
  offered?: (enhancement: string) => boolean
}

const rosterOf = (context: VsChoiceContext): VsRoster => ({
  faction: context.roster?.faction ?? '',
  detachments: context.roster?.detachments ?? [],
  ...(context.roster?.grantingDetachments ? { grantingDetachments: context.roster.grantingDetachments } : {}),
  units: context.roster?.units ?? [],
})
const wargearName = (definitions: VsDataDefinitions, id: string) => definitions.get('wargear', id)?.name ?? id

/**
 * `sworn` names the allegiance a catalogue datasheet stands for (one Soul Grinder datasheet per god); a required allegiance
 * with several choices is left for the player, as the app asks, rather than taking the first.
 */
export function vsFirstPick(definitions: VsDataDefinitions, unitId: string, context: VsChoiceContext = {}, sworn?: string): VsRosterUnit {
  const detachments = context.roster?.detachments ?? []
  const offers = definitions.get('unit', unitId)?.data.allegiances ?? []
  const required = offers.find((offer) => offer.required && (!offer.detachment || detachments.includes(offer.detachment)))
  const offer = sworn ? offers.find((candidate) => candidate.choices.includes(sworn)) : required
  const allegiance = sworn && offer ? sworn : required?.choices.length === 1 ? required.choices[0] : undefined
  const army = context.roster?.faction
  const first = vsFirstFielding(definitions, unitId, army)
  if (!allegiance) return first
  const weapon = offer?.requires?.[allegiance]
  const option =
    weapon && vsUnitOptions(definitions, first, army).find((candidate) => candidate.choices.some((choice) => choice.id === weapon))
  const held = option ? Object.values(first.options?.[option.id] ?? {}).reduce((total, count) => total + count, 0) : 0
  const armed = option && weapon ? vsWithChoice(definitions, first, option.id, { [weapon]: held || 1 }, army) : first
  return { ...armed, allegiance }
}

/** Only when there are two or more models to divide the unit's size between. */
function freeModels(definitions: VsDataDefinitions, picked: VsRosterUnit) {
  const size = vsUnitSize(definitions, picked)
  const free = definitions
    .modelsOf(picked.unit)
    .map((model) => ({ model, bounds: modelBounds(model.data, size) }))
    .filter(({ bounds }) => bounds.min < bounds.max)
  return free.length > 1 ? free : []
}

/**
 * In the shape the builder draws a BSData unit's; a choice's maximum counts the option's other choices it can trade for, so
 * a full option still swaps.
 */
export function vsUnitChoices(definitions: VsDataDefinitions, picked: VsRosterUnit, context: VsChoiceContext = {}): UnitChoice[] {
  const unit = definitions.get('unit', picked.unit)
  if (!unit) return []
  const counts = modelCounts(definitions, picked)
  const free = freeModels(definitions, picked)
  const choices: UnitChoice[] = []
  if (free.length)
    choices.push({
      key: VS_MODELS,
      name: 'Models',
      chosen: '',
      optional: false,
      carried: false,
      room: free.reduce((total, { model }) => total + counts.get(model.id)!, 0),
      uniform: false,
      owner: null,
      options: free.map(({ model, bounds }) => ({
        id: model.id,
        name: model.name,
        points: 0,
        count: counts.get(model.id)!,
        min: bounds.min,
        max: bounds.max,
        profile: model.id,
      })),
    })
  const priceOf = (item: string, option?: string) => wargearPoints(definitions, unit, item, option)
  // Options whose every choice each model takes at most one of together, as a Tempestus Scion's swap and its add-ons.
  const perModel = (unit.data.optionGroups ?? [])
    .filter((group) => group.per === 'carrier' && group.max === 1 && group.options.every((member) => !member.choices && !member.weight))
    .map((group) => group.options.map((member) => member.option))
  const army = context.roster?.faction
  for (const option of vsUnitOptions(definitions, picked, army)) {
    if (!option.open || (option.bounds.max === 0 && option.taken === 0)) continue
    const full = option.taken >= option.bounds.max
    const swapped = (id: string) => {
      const alone = vsWithChoice(definitions, picked, option.id, { [id]: option.choices.find((choice) => choice.id === id)!.count }, army)
      return vsUnitOptions(definitions, alone, army)
        .find((candidate) => candidate.id === option.id)
        ?.choices.find((choice) => choice.id === id)?.most
    }
    const definition = definitions.get('roster-option', option.id)!
    const perCarrier = definition.data.per === 'carrier' ? definition.data.choose.max : option.bounds.max
    const oneWith = [...new Set(perModel.filter((group) => group.includes(option.id)).flat())].filter((id) => id !== option.id)
    choices.push({
      key: option.id,
      name: option.name,
      chosen: option.choices.find((choice) => choice.count > 0)?.id ?? '',
      optional: option.bounds.min === 0,
      carried: false,
      room: option.bounds.max,
      ...(option.bounds.min > 0 ? { least: option.bounds.min } : {}),
      ...(option.carrier && perCarrier > 1 ? { multiplePerModel: true as const } : {}),
      ownSlot: true,
      ...(!Object.keys(definition.data.replaces ?? {}).length ? { addsOnly: true as const } : {}),
      ...(oneWith.length ? { oneWith } : {}),
      ...(definition.data.slotLabel ? { slotLabel: definition.data.slotLabel } : {}),
      replaces: Object.entries(option.replaces).map(([id, count]) => ({ name: wargearName(definitions, id), count, points: priceOf(id) })),
      caps: option.caps,
      ...(option.joint.length ? { joint: option.joint } : {}),
      uniform: option.uniform && !option.substitutes.length,
      owner: null,
      options: option.choices.map((choice) => ({
        id: choice.id,
        name: choice.name,
        points: priceOf(choice.id, option.id),
        count: choice.count,
        min: 0,
        max: Math.max(choice.count, full ? (swapped(choice.id) ?? choice.most) : choice.most),
        // A uniform option with substitutes takes its main choice whole and its substitutes a few at a time.
        ...(option.uniform && option.substitutes.length && !option.substitutes.includes(choice.id) ? { wholeSquad: true as const } : {}),
      })),
    })
  }
  const roster = rosterOf(context)
  const keywords = keywordsOf(definitions, roster, beforeEnhancement(picked))
  const held = new Set(picked.enhancement ? [picked.enhancement] : [])
  const admitted = definitions
    .all('enhancement')
    .filter(
      (enhancement) =>
        held.has(enhancement.id) ||
        (roster.detachments.includes(enhancement.data.detachment) &&
          (context.offered?.(enhancement.id) ?? true) &&
          enhancementAdmits(definitions, enhancement, picked, keywords)),
    )
  // The builder asks for a unit's Enhancement and its Detachment upgrade separately, as each Detachment prints them, though
  // a unit holds one of either.
  for (const [key, name, upgrade] of [
    [VS_ENHANCEMENT, 'Enhancements', false],
    [VS_UPGRADE, 'Upgrades', true],
  ] as const) {
    const enhancements = admitted.filter((enhancement) => (enhancement.data.type === 'upgrade') === upgrade)
    if (!enhancements.length) continue
    choices.push({
      key,
      name,
      chosen: enhancements.find((enhancement) => held.has(enhancement.id))?.id ?? '',
      optional: true,
      carried: false,
      room: 1,
      uniform: false,
      owner: null,
      options: enhancements.map((enhancement) => {
        const faction = definitions.get('detachment', enhancement.data.detachment)?.data.faction ?? ''
        const found = pointsAt(definitions.points, {
          kind: 'enhancement',
          faction,
          detachment: enhancement.data.detachment,
          enhancement: enhancement.id,
        })
        const count = held.has(enhancement.id) ? 1 : 0
        return { id: enhancement.id, name: enhancement.name, points: found.ok ? found.points : 0, count, min: 0, max: 1 }
      }),
    })
  }
  const offers = (unit.data.allegiances ?? []).filter((offer) => !offer.detachment || roster.detachments.includes(offer.detachment))
  const allegiances = [...new Set([...offers.flatMap((offer) => offer.choices), ...(picked.allegiance ? [picked.allegiance] : [])])]
  if (allegiances.length)
    choices.push({
      key: VS_ALLEGIANCE,
      name: 'Allegiance',
      chosen: picked.allegiance ?? '',
      optional: !offers.some((offer) => offer.required),
      carried: false,
      room: 1,
      uniform: false,
      owner: null,
      options: allegiances.map((id) => ({
        id,
        name: definitions.get('allegiance', id)?.name ?? id,
        points: 0,
        count: id === picked.allegiance ? 1 : 0,
        min: 0,
        max: 1,
      })),
    })
  return choices
}

/**
 * `granted` models may hold the Warlord though they otherwise could not, `required` ones must; a faction whose rosters take
 * no Detachment, as a Titan Legion's, names both itself.
 */
function warlordModels(definitions: VsDataDefinitions, roster: Pick<VsRoster, 'faction' | 'detachments'>) {
  const without = roster.detachments.length ? undefined : definitions.get('faction', roster.faction)?.data.withoutDetachments
  const detachments = roster.detachments.flatMap((id) => definitions.get('detachment', id)?.data ?? [])
  return {
    granted: new Set([...detachments.flatMap((detachment) => detachment.warlords ?? []), ...(without?.warlords ?? [])]),
    required: new Set([...detachments.flatMap((detachment) => detachment.requiredWarlords ?? []), ...(without?.warlords ?? [])]),
  }
}

/**
 * A press sets `counts` over the `current` it was made against; a uniform option's one main choice fills every carrier that
 * takes no substitute.
 */
export function vsWithSpread(
  definitions: VsDataDefinitions,
  picked: VsRosterUnit,
  optionId: string,
  current: Readonly<Record<string, number>>,
  counts: Readonly<Record<string, number>>,
  army?: string,
): VsRosterUnit {
  const next = { ...current, ...counts }
  const option = vsUnitOptions(definitions, picked, army).find((candidate) => candidate.id === optionId)
  if (!option?.uniform || !option.substitutes.length)
    return withTiedOptions(definitions, vsWithChoice(definitions, picked, optionId, next, army), optionId, army)
  const substitute = (id: string) => option.substitutes.includes(id)
  const raised = option.choices.find((choice) => !substitute(choice.id) && (next[choice.id] ?? 0) > (current[choice.id] ?? 0))
  const main = raised ?? option.choices.find((choice) => !substitute(choice.id) && (next[choice.id] ?? 0) > 0)
  const kept = Object.fromEntries(option.substitutes.map((id) => [id, (raised ? current : next)[id] ?? 0]))
  const held = Object.values(kept).reduce((total, n) => total + n, 0)
  const mains = option.choices.flatMap((choice) =>
    substitute(choice.id) ? [] : [[choice.id, choice === main ? option.bounds.max - held : 0]],
  )
  return withTiedOptions(
    definitions,
    vsWithChoice(definitions, picked, optionId, { ...Object.fromEntries(mains), ...kept }, army),
    optionId,
    army,
  )
}

/**
 * Options tied by `uniformOptions`, as a sergeant's and the squad's, take the same main choice on every carrier without a
 * substitute.
 */
function withTiedOptions(definitions: VsDataDefinitions, picked: VsRosterUnit, optionId: string, army?: string): VsRosterUnit {
  const tied = (definitions.get('unit', picked.unit)?.data.uniformOptions ?? []).filter((group) => group.includes(optionId)).flat()
  if (!tied.length) return picked
  const options = vsUnitOptions(definitions, picked, army)
  const source = options.find((option) => option.id === optionId)!
  const main = source.choices.find((choice) => choice.count > 0 && !source.substitutes.includes(choice.id))?.id
  return options
    .filter((option) => option.id !== optionId && tied.includes(option.id) && option.carriers > 0)
    .reduce((unit, option) => {
      const held = option.choices.filter((choice) => option.substitutes.includes(choice.id))
      const room = option.bounds.max - held.reduce((total, choice) => total + choice.count, 0)
      const counts = Object.fromEntries([
        ...held.map((choice) => [choice.id, choice.count] as const),
        ...(main && option.choices.some((choice) => choice.id === main) ? [[main, room] as const] : []),
      ])
      return vsWithChoice(definitions, unit, option.id, counts, army)
    }, picked)
}

/** One the roster grants or requires, else its one leader, else its first model. */
export function vsWarlordModel(
  definitions: VsDataDefinitions,
  unitId: string,
  roster: Pick<VsRoster, 'faction' | 'detachments'>,
): string | undefined {
  const models = definitions.modelsOf(unitId)
  const { granted, required } = warlordModels(definitions, roster)
  const able = models.filter((model) => model.data.warlord !== false)
  const leaders = able.filter((model) => model.data.max === 1)
  return (
    models.find((model) => granted.has(model.id) || required.has(model.id)) ??
    able.find((model) => model.data.keywords?.some((keyword) => keyword.toUpperCase() === 'CHARACTER')) ??
    (leaders.length === 1 ? leaders[0] : able[0])
  )?.id
}

/**
 * Keyed by the model that holds it, and offered to a CHARACTER of the roster's own book or a model the roster grants the
 * role.
 */
export function vsUnitToggles(definitions: VsDataDefinitions, picked: VsRosterUnit, context: VsChoiceContext = {}): UnitToggle[] {
  const unit = definitions.get('unit', picked.unit)
  if (!unit) return []
  const roster = rosterOf(context)
  const models = definitions.modelsOf(unit.id).map((model) => model.id)
  // A model VS Data keeps from the role holds it only where the roster grants it.
  const able = definitions.modelsOf(unit.id).some((model) => model.data.warlord !== false)
  const own = [roster.faction, definitions.get('faction', roster.faction)?.data.parent]
  const warlord = picked.warlord ?? vsWarlordModel(definitions, unit.id, roster)
  if (!warlord) return []
  // The Warlord's model holds the unit's keywords and its own, as a Command Squad's Commander is its one CHARACTER.
  const character = musteredCharacter(definitions, roster, picked, warlord)
  const allied = definitions.get('faction', roster.faction)?.data.allies?.some((ally) => ally.units.includes(unit.id))
  const { granted, required } = warlordModels(definitions, roster)
  if (!models.some((id) => granted.has(id)) && (!able || !character || allied || !own.includes(unit.data.faction))) return []
  // A model that must be the Warlord yields it to another unit already holding it, as one of two such models must.
  const flagged = !context.warlordElsewhere && definitions.modelsOf(unit.id).some((model) => model.data.warlord === 'required')
  const must = models.some((id) => required.has(id)) || flagged
  return [
    {
      key: warlord,
      kind: 'warlord',
      name: 'Warlord',
      selected: picked.warlord !== undefined,
      ...(must ? { required: true as const } : {}),
    },
  ]
}

/**
 * Default wargear is shown less what the taken options replace; an option no model carries joins the unit's one kind of
 * model, or sits below its models where it has several.
 */
export function vsModelKinds(definitions: VsDataDefinitions, picked: VsRosterUnit, army?: string): ModelKind[] {
  const unit = definitions.get('unit', picked.unit)
  if (!unit) return []
  const counts = modelCounts(definitions, picked)
  const countable = new Set(freeModels(definitions, picked).map(({ model }) => model.id))
  const models = definitions.modelsOf(unit.id).filter((model) => counts.get(model.id)! > 0 || countable.has(model.id))
  const lone = models.length === 1 ? models[0]!.id : undefined
  const open = vsUnitOptions(definitions, picked, army).filter((option) => option.open && (option.bounds.max > 0 || option.taken > 0))
  // A unit with nothing to choose shows its wargear as one summary, as the pane shows a catalogue unit's.
  if (!open.length && !countable.size) return []
  const held = new Map(models.map((model) => [model.id, new Map<string, number>()]))
  const carry = (bag: Map<string, number>, id: string, n: number) => {
    const inside = definitions.get('wargear', id)?.data.includes
    if (inside) for (const [piece, k] of Object.entries(inside)) carry(bag, piece, n * k)
    else bag.set(id, (bag.get(id) ?? 0) + n)
  }
  for (const model of models)
    for (const [id, n] of Object.entries(model.data.wargear)) carry(held.get(model.id)!, id, n * counts.get(model.id)!)
  const unitWargear = models[0] && held.get(models[0].id)
  if (unitWargear) for (const [id, n] of Object.entries(unit.data.wargear ?? {})) carry(unitWargear, id, n)
  for (const option of open) {
    const bag =
      (option.carrier && held.get(option.carrier)) ||
      [...held.values()].find((candidate) => Object.keys(option.replaces).every((id) => (candidate.get(id) ?? 0) > 0))
    if (bag) for (const [id, n] of Object.entries(option.replaces)) carry(bag, id, -n * option.taken)
  }
  return models.map((model) => {
    const count = counts.get(model.id)!
    const each = new Map<string, number>()
    for (const [id, n] of Object.entries(model.data.wargear)) carry(each, id, n)
    return {
      name: model.name,
      fixed: [...held.get(model.id)!].map(([id, n]) => {
        const per = each.get(id)
        const plain = per !== undefined && n === per * count
        return {
          name: wargearName(definitions, id),
          wargearIds: [id],
          ...(plain ? {} : { count: Math.max(0, n) }),
          ...(plain && per !== 1 ? { each: { [model.id]: per } } : {}),
        }
      }),
      members: [{ id: model.id, choiceKey: countable.has(model.id) ? VS_MODELS : null, baseCount: count }],
      rows: open
        .filter((option) => (option.carrier ?? lone) === model.id)
        .flatMap((option) =>
          option.choices.map((choice) => {
            const inside = new Map<string, number>()
            if (definitions.get('wargear', choice.id)?.data.includes) carry(inside, choice.id, 1)
            const pieces = [...inside].map(([id, n]) => [wargearName(definitions, id), n] as const)
            const many = pieces.filter(([, n]) => n > 1)
            return {
              choiceKey: option.id,
              optionId: choice.id,
              name: choice.name,
              wargearIds: inside.size ? [...inside.keys()] : [choice.id],
              ...(pieces.length ? { pieces: pieces.map(([name]) => name) } : {}),
              ...(many.length ? { each: Object.fromEntries(many) } : {}),
            }
          }),
        ),
    }
  })
}
