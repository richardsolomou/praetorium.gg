import type { Bounds, Counts, Definition, PointsSnapshot, VsDataDefinitions } from './vsDataConstruction'
import {
  armyOpens,
  checkVsUnit,
  modelBounds,
  modelCounts,
  optionBounds,
  optionRequirements,
  type VsProblem,
  type VsRosterUnit,
} from './vsDataRoster'

/**
 * One of a unit's options as the player meets it: its scaled bounds at the unit's size, what it replaces, and each choice
 * with how many are taken and the most its caps leave room for. `open` is false until the option it requires is taken, and
 * for good, with room for none, where the army the unit is taken in closes it.
 *
 * Every function here takes that army, the roster's VS Data `faction`, last. Where it is not given, an option gated on the
 * army is undecided (`armyOpens`): it stays offered with what is taken of it but has no minimum, so no edit fills or drops it.
 */
export type VsUnitOption = {
  id: string
  name: string
  carrier: string | null
  carriers: number
  bounds: Bounds
  taken: number
  replaces: Counts
  /** Each cap at the unit's size, with what one block of it allows where it grows with the unit. */
  caps: { choices: string[]; max: number; each: number; perModels?: number }[]
  /** Limits at the unit's size on named wargear this option shares with others, as a cyclone counting among heavy weapons. */
  joint: { choices: string[]; max: number }[]
  uniform: boolean
  substitutes: string[]
  open: boolean
  choices: { id: string; name: string; count: number; most: number }[]
}

const sum = (counts: Iterable<number>) => [...counts].reduce((total, n) => total + n, 0)
const sizeOf = (definitions: VsDataDefinitions, picked: VsRosterUnit) => sum(modelCounts(definitions, picked).values())

/**
 * The unit as its datasheet first fields it, at its smallest size: its `defaultModels` and `defaults`, else each model's
 * minimum, in the composition of that size nearest them where its compositions decide. A default of an option the army
 * closes is left out; an undecided one stays, as every other edit keeps it.
 */
export function vsFirstFielding(definitions: VsDataDefinitions, unitId: string, army?: string): VsRosterUnit {
  const unit = definitions.get('unit', unitId)
  if (!unit) return { unit: unitId }
  const smallest = Math.min(...unit.data.sizes)
  const least = new Map(
    definitions.modelsOf(unitId).map((model) => [model.id, unit.data.defaultModels?.[model.id] ?? modelBounds(model.data, smallest).min]),
  )
  const models = Object.fromEntries(composed(definitions, unitId, least, smallest))
  const options = Object.fromEntries(
    Object.entries(unit.data.defaults ?? {}).flatMap(([id, counts]) => {
      const option = definitions.get('roster-option', id)
      return option && armyOpens(option.data, army) === false ? [] : [[id, { ...counts }]]
    }),
  )
  return withMinima(definitions, { unit: unitId, models, options }, army)
}

/** Every option of the unit at its current size and models. */
export function vsUnitOptions(definitions: VsDataDefinitions, picked: VsRosterUnit, army?: string): VsUnitOption[] {
  const counts = modelCounts(definitions, picked)
  const total = sum(counts.values())
  const takenOf = (optionId: string, only?: readonly string[]) =>
    sum(Object.entries(picked.options?.[optionId] ?? {}).flatMap(([wargear, n]) => (!only || only.includes(wargear) ? [n] : [])))
  const groups = (definitions.get('unit', picked.unit)?.data.optionGroups ?? []).map((group) => {
    const carriers = group.carrier ? (counts.get(group.carrier) ?? 0) : total
    const blocks = carriers === 0 ? 0 : group.per === 'carrier' ? carriers : group.per ? Math.floor(total / group.per.models) : 1
    const most = group.bySize?.find((row) => row.size === total)?.max ?? group.max * blocks
    const taken = sum(group.options.map(({ option, choices, weight = 1 }) => weight * takenOf(option, choices)))
    // A limit on named wargear across options, each counted once, is one the builder can say of that wargear.
    const named = group.options.length > 1 && group.options.every(({ choices, weight = 1 }) => choices?.length && weight === 1)
    const joint = named ? { choices: [...new Set(group.options.flatMap(({ choices }) => choices!))], max: most } : null
    return { members: group.options, room: most - taken, joint }
  })
  return definitions.optionsOf(picked.unit).map((option) => {
    const { data } = option
    const carriers = data.carrier ? (counts.get(data.carrier) ?? 0) : total
    const chosen = picked.options?.[option.id] ?? {}
    const opens = armyOpens(data, army)
    const scaled = optionBounds(option, total, carriers)
    const bounds = opens === true ? scaled : { min: 0, max: opens === false ? 0 : scaled.max }
    const caps = (data.caps ?? []).map((cap) => {
      const sized = cap.bySize?.find((row) => row.size === total)
      const blocks = carriers === 0 ? 0 : cap.per === 'carrier' ? carriers : cap.per ? Math.floor(total / cap.per.models) : 1
      const max = sized && carriers > 0 ? sized.max : cap.max * blocks
      // Only a cap that grows by blocks of models is said per block; one set by the unit's size or its carriers is its maximum.
      const perModels = !(sized && carriers > 0) && cap.per && cap.per !== 'carrier' ? cap.per.models : undefined
      return { choices: cap.choices, max, each: perModels ? cap.max : max, ...(perModels ? { perModels } : {}) }
    })
    const taken = sum(Object.values(chosen))
    return {
      id: option.id,
      name: option.name,
      carrier: data.carrier ?? null,
      carriers,
      bounds,
      taken,
      replaces: data.replaces ?? {},
      caps,
      joint: groups.flatMap(({ members, joint }) => (joint && members.some((member) => member.option === option.id) ? [joint] : [])),
      uniform: Boolean(data.uniform),
      substitutes: data.substitutes ?? [],
      open:
        opens !== false &&
        optionRequirements(data).every((requirement) =>
          requirement.choices.some((choice) => (picked.options?.[requirement.option]?.[choice] ?? 0) > 0),
        ),
      choices: data.choices.map((id) => {
        const count = chosen[id] ?? 0
        // Room the option and each cap on this choice leave, counting what is already taken of it.
        const capRoom = caps
          .filter((cap) => cap.choices.includes(id))
          .map((cap) => cap.max - sum(cap.choices.map((choice) => chosen[choice] ?? 0)) + count)
        const groupRoom = groups.flatMap(({ members, room }) => {
          const member = members.find(
            (candidate) => candidate.option === option.id && (!candidate.choices || candidate.choices.includes(id)),
          )
          return member ? [Math.floor(room / (member.weight ?? 1)) + count] : []
        })
        return {
          id,
          name: definitions.get('wargear', id)?.name ?? id,
          count,
          most: Math.min(bounds.max - taken + count, ...capRoom, ...groupRoom),
        }
      }),
    }
  })
}

/** The unit with an option's choices set to `counts`; a choice it leaves out is no longer taken. */
export function vsWithChoice(
  definitions: VsDataDefinitions,
  picked: VsRosterUnit,
  optionId: string,
  counts: Readonly<Record<string, number>>,
  army?: string,
): VsRosterUnit {
  const options = { ...picked.options }
  const kept = Object.fromEntries(Object.entries(counts).filter(([, n]) => n > 0))
  if (Object.keys(kept).length) options[optionId] = kept
  else delete options[optionId]
  return withoutClosed(definitions, { ...picked, options }, army)
}

/**
 * The unit fielded at `size`: each model at its bounds for that size, the one model whose count is free taking the rest,
 * and every option trimmed to what the new size allows, its minimum met from its first choice. Where the size changes and
 * the unit's compositions decide, the models take the composition of the new size nearest them (`composed`).
 */
export function vsResized(definitions: VsDataDefinitions, picked: VsRosterUnit, size: number, army?: string): VsRosterUnit {
  return refitted(definitions, picked, size, sum(modelCounts(definitions, picked).values()) !== size, army)
}

/**
 * The unit with the model counts the player set, refitted at `size` as `vsResized` fits it, but never moved into a
 * composition: a count none of its compositions fields stays for the checker to refuse, rather than becoming another.
 */
export function vsRegrouped(definitions: VsDataDefinitions, picked: VsRosterUnit, size: number, army?: string): VsRosterUnit {
  return refitted(definitions, picked, size, false, army)
}

/**
 * The unit after a press changing its models to `wanted`, which none of its compositions fields: moved to the nearest one
 * the press leads towards, refitted as `vsResized` fits it, as one Hunting Wolf fewer than three Wolf Guard Headtakers and
 * three wolves is six Headtakers. A composition of the size it keeps comes first, then of the nearest size, as a Death Korps
 * squad of nine gives its Heavy Weapons Team up for two more Grenadiers. Every model the press adds must grow and every one
 * it takes must shrink, so the unit never moves against the press; null where no composition does both.
 */
export function vsRecomposed(
  definitions: VsDataDefinitions,
  picked: VsRosterUnit,
  wanted: Readonly<Record<string, number>>,
  army?: string,
): VsRosterUnit | null {
  const held = modelCounts(definitions, picked)
  const size = sum(held.values())
  const pressed = new Map<string, Bounds>()
  for (const [model, n] of Object.entries(wanted)) {
    const before = held.get(model) ?? 0
    if (n !== before) pressed.set(model, n > before ? { min: before + 1, max: Infinity } : { min: 0, max: before - 1 })
  }
  const sizes = (definitions.get('unit', picked.unit)?.data.sizes ?? []).toSorted(
    (left, right) => Math.abs(left - size) - Math.abs(right - size),
  )
  for (const next of sizes) {
    const models = nearestComposition(definitions, picked.unit, new Map([...held, ...Object.entries(wanted)]), next, pressed)
    if (models) return refitted(definitions, { ...picked, models: Object.fromEntries(models) }, next, false, army)
  }
  return null
}

function refitted(definitions: VsDataDefinitions, picked: VsRosterUnit, size: number, compose: boolean, army?: string): VsRosterUnit {
  const models = definitions.modelsOf(picked.unit)
  const counts = modelCounts(definitions, picked)
  const next = new Map(models.map((model) => [model.id, clamp(counts.get(model.id) ?? 0, modelBounds(model.data, size))]))
  for (const model of models) {
    const over = size - sum(next.values())
    if (over === 0) break
    const bounds = modelBounds(model.data, size)
    next.set(model.id, clamp(next.get(model.id)! + over, bounds))
  }
  const resized = { ...picked, models: Object.fromEntries(compose ? composed(definitions, picked.unit, next, size) : next) }
  return withMinima(definitions, trimmed(definitions, resized, army), army)
}

/** What is wrong with the unit's models and wargear alone. */
export function vsUnitProblems(definitions: VsDataDefinitions, picked: VsRosterUnit, army?: string): VsProblem[] {
  const problems: VsProblem[] = []
  checkVsUnit(definitions, picked, (code, message) => problems.push({ code, message }), army)
  return problems
}

/** How many models the unit fields. */
export const vsUnitSize = sizeOf

const clamp = (n: number, { min, max }: Bounds) => Math.min(Math.max(n, min), max)

/**
 * `counts` where they field `size` within each model's own bounds and in one of the unit's compositions, or where it
 * states none; else the composition that fields `size` nearest them, so Grenadiers grown from seven and a Heavy Weapons
 * Team to ten field nine Grenadiers, and back at nine take their team again.
 */
function composed(definitions: VsDataDefinitions, unitId: string, counts: ReadonlyMap<string, number>, size: number) {
  const compositions = definitions.get('unit', unitId)?.data.compositions
  const models = definitions.modelsOf(unitId)
  const fits = (composition: Record<string, Bounds>, held: ReadonlyMap<string, number>) =>
    models.every((model) => {
      const n = held.get(model.id) ?? 0
      return n >= (composition[model.id]?.min ?? 0) && n <= (composition[model.id]?.max ?? 0)
    })
  if (!compositions?.length) return counts
  // Counts are kept only where every model is within its own bounds at the size as well as one composition's.
  const allowed = models.every((model) => {
    const { min, max } = modelBounds(model.data, size)
    const n = counts.get(model.id) ?? 0
    return n >= min && n <= max
  })
  if (sum(counts.values()) === size && allowed && compositions.some((composition) => fits(composition, counts))) return counts
  return nearestComposition(definitions, unitId, counts, size) ?? counts
}

/**
 * The composition that fields `size` nearest `counts`, each model `within` its bounds where given. A composition is read
 * only where each model's own bounds at the size meet the composition's; each model keeps as many as both allow, and the
 * rest go to models in model-ID order. Nearest is the fewest models moved, then the earlier composition in the release.
 */
function nearestComposition(
  definitions: VsDataDefinitions,
  unitId: string,
  counts: ReadonlyMap<string, number>,
  size: number,
  within?: ReadonlyMap<string, Bounds>,
) {
  const models = definitions.modelsOf(unitId).toSorted((left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0))
  let nearest: { counts: Map<string, number>; distance: number } | undefined
  for (const composition of definitions.get('unit', unitId)?.data.compositions ?? []) {
    const bounds = new Map(
      models.map((model) => {
        const own = modelBounds(model.data, size)
        const fielded = composition[model.id] ?? { min: 0, max: 0 }
        const { min, max } = within?.get(model.id) ?? own
        return [model.id, { min: Math.max(own.min, fielded.min, min), max: Math.min(own.max, fielded.max, max) }]
      }),
    )
    // A model whose own bounds miss the composition's, or the ones asked for, can't field it at all.
    if ([...bounds.values()].some(({ min, max }) => min > max)) continue
    const next = new Map(models.map((model) => [model.id, clamp(counts.get(model.id) ?? 0, bounds.get(model.id)!)]))
    for (const model of models) {
      const over = size - sum(next.values())
      if (over === 0) break
      next.set(model.id, clamp(next.get(model.id)! + over, bounds.get(model.id)!))
    }
    if (sum(next.values()) !== size) continue
    const distance = sum(models.map((model) => Math.abs(next.get(model.id)! - (counts.get(model.id) ?? 0))))
    if (!nearest || distance < nearest.distance) nearest = { counts: next, distance }
  }
  return nearest?.counts
}

/**
 * The unit cut, one selection at a time, to what its options, caps and option groups allow at its size: each cut takes
 * the last choice still past its room, so a shared limit loses only its overflow. A uniform option then holds all of
 * its one choice again.
 */
function trimmed(definitions: VsDataDefinitions, picked: VsRosterUnit, army?: string): VsRosterUnit {
  let unit = picked
  for (;;) {
    const over = vsUnitOptions(definitions, unit, army)
      .flatMap((option) => option.choices.map((choice) => ({ option, choice })))
      .findLast(({ choice }) => choice.count > Math.max(choice.most, 0))
    if (!over) break
    const counts = Object.fromEntries(over.option.choices.map((choice) => [choice.id, choice.count]))
    counts[over.choice.id] = over.choice.count - 1
    unit = vsWithChoice(definitions, unit, over.option.id, counts, army)
  }
  // A cut that met one limit can leave room another cut made, so each choice takes back what it still fits.
  for (const option of vsUnitOptions(definitions, unit, army))
    for (const choice of option.choices) {
      const before = picked.options?.[option.id]?.[choice.id] ?? 0
      for (let count = choice.count + 1; count <= before; count++) {
        const held = unit.options?.[option.id] ?? {}
        const next = vsWithChoice(definitions, unit, option.id, { ...held, [choice.id]: count }, army)
        if (vsUnitProblems(definitions, next, army).length > vsUnitProblems(definitions, unit, army).length) break
        unit = next
      }
    }
  for (const option of vsUnitOptions(definitions, unit, army)) {
    const held = option.uniform && option.choices.find((choice) => choice.count > 0 && !option.substitutes.includes(choice.id))
    if (!held) continue
    const counts = Object.fromEntries(option.choices.map((choice) => [choice.id, choice.count]))
    counts[held.id] = option.bounds.max - sum(option.substitutes.map((id) => counts[id] ?? 0))
    unit = vsWithChoice(definitions, unit, option.id, counts, army)
  }
  return unit
}

/**
 * Each open option with a minimum takes its first choice for the selections it lacks. This goes beyond VS Data on
 * purpose: a release names a first loadout only in the unit's `defaults`, and where it names none, as for a Soul
 * Grinder's wargear (`soul-grinder-wargear`, the one such option in the current release), the official app has the
 * player choose. Praetorium fills it so a new unit starts as lists have always built it. A group of options with a
 * minimum is never filled: the player chooses, and the check says so. An option the army closes, or one it leaves
 * undecided, has no minimum to fill.
 */
function withMinima(definitions: VsDataDefinitions, picked: VsRosterUnit, army?: string): VsRosterUnit {
  let unit = picked
  for (const option of vsUnitOptions(definitions, unit, army)) {
    const lacking = option.bounds.min - option.taken
    if (lacking <= 0 || !option.open) continue
    const first = option.choices[0]
    if (!first) continue
    const counts = Object.fromEntries(option.choices.map((choice) => [choice.id, choice.count]))
    counts[first.id] = counts[first.id]! + (option.uniform ? option.bounds.max - option.taken : lacking)
    unit = vsWithChoice(definitions, unit, option.id, counts, army)
  }
  return unit
}

/** The unit without the options whose requirement it no longer takes, or that its army closes. */
function withoutClosed(definitions: VsDataDefinitions, picked: VsRosterUnit, army?: string): VsRosterUnit {
  const closed = vsUnitOptions(definitions, picked, army).filter((option) => !option.open && option.taken > 0)
  if (!closed.length) return picked
  const options = { ...picked.options }
  for (const option of closed) delete options[option.id]
  return withoutClosed(definitions, { ...picked, options }, army)
}

/** One unit's own records: the unit, its models and options, and the wargear they name, bundles' contents included. */
export type VsUnitRecords = {
  unit: Definition<'unit'>
  models: Definition<'model'>[]
  options: Definition<'roster-option'>[]
  wargear: Definition<'wargear'>[]
  /**
   * What the unit's wargear costs, so an edit can be priced on the device (`vsWargearPoints`); empty where none of it is
   * priced, and absent only from records a device saved before they carried it.
   */
  points?: PointsSnapshot[]
  /** The army the unit is taken in, which its edits pass on, where one of its options is gated on the army. */
  army?: string
}

/** The unit's wargear prices alone, from the one snapshot `pointsAt` reads the unit in. */
function wargearPrices(definitions: VsDataDefinitions, unit: Definition<'unit'>): PointsSnapshot[] {
  for (const { id, factions } of definitions.points) {
    const faction = factions.find((candidate) => candidate.id === unit.data.faction)
    const priced = faction?.units.find((candidate) => candidate.id === unit.id)
    if (faction && priced)
      return priced.wargear?.length ? [{ id, factions: [{ id: faction.id, detachments: [], units: [{ ...priced, tiers: [] }] }] }] : []
  }
  return []
}

/** What editing one unit in an `army` reads, small enough to hand a device with the unit's price. */
export function vsUnitRecords(definitions: VsDataDefinitions, unitId: string, army?: string): VsUnitRecords | null {
  const unit = definitions.get('unit', unitId)
  if (!unit) return null
  const models = definitions.modelsOf(unitId)
  const options = definitions.optionsOf(unitId)
  const wargear = new Map<string, Definition<'wargear'>>()
  const name = (id: string) => {
    const found = definitions.get('wargear', id)
    if (!found || wargear.has(id)) return
    wargear.set(id, found)
    for (const inner of Object.keys(found.data.includes ?? {})) name(inner)
  }
  for (const id of [
    ...Object.keys(unit.data.wargear ?? {}),
    ...models.flatMap((model) => Object.keys(model.data.wargear)),
    ...options.flatMap((option) => [...option.data.choices, ...Object.keys(option.data.replaces ?? {})]),
  ])
    name(id)
  // Only a unit with an army-gated option carries the army, so every other unit's records stay as they were.
  const gated = army && options.some((option) => armyOpens(option.data, undefined) === undefined)
  return { unit, models, options, wargear: [...wargear.values()], points: wargearPrices(definitions, unit), ...(gated ? { army } : {}) }
}

/** Definitions holding one unit's records alone, which every function here reads as it reads the whole release. */
export function vsUnitDefinitions(records: VsUnitRecords): VsDataDefinitions {
  const byKind: Record<string, ReadonlyMap<string, Definition>> = {
    unit: new Map([[records.unit.id, records.unit]]),
    model: new Map(records.models.map((model) => [model.id, model])),
    'roster-option': new Map(records.options.map((option) => [option.id, option])),
    wargear: new Map(records.wargear.map((piece) => [piece.id, piece])),
  }
  const ofUnit = <T extends Definition>(unit: string, list: T[]) => (unit === records.unit.id ? list : [])
  return {
    release: '',
    get: (kind, id) => byKind[kind]?.get(id) as never,
    all: (kind) => [...(byKind[kind]?.values() ?? [])] as never,
    modelsOf: (unit) => ofUnit(unit, records.models),
    optionsOf: (unit) => ofUnit(unit, records.options),
    // Editing a unit reads none of its profiles.
    unitProfilesOf: () => [],
    weaponProfilesOf: () => [],
    unavailable: new Set(),
    current: (unit) => unit,
    points: records.points ?? [],
    // Editing a unit reads none of its keywords.
    keywordChangesOf: () => undefined,
    changesKeywords: false,
  }
}
