import type { CombatCarrier } from './combatLoadout'
import type { ModelKind } from './modelKinds'
import { vsModelKinds } from './unitChoices'
import type { VsPick } from './roster'
import type { Counts, VsDataDefinitions } from './vsDataConstruction'
import { carried, modelCounts, vsAbilityBearers, type VsRosterUnit } from './vsDataRoster'

/**
 * A unit fielded by VS Data's definitions: its saved selections, its size, and what its models carry, by VS Data's
 * names. `carriers` are its models grouped by what each one carries, the shape the battle's model lines and the
 * simulator read; `unitWide` holds what the unit has rather than a model.
 */
export type VsBuiltUnit = {
  unit: VsRosterUnit
  size: { min: number; max: number; models: number; options?: number[] }
  carriers: CombatCarrier[]
  models: ModelKind[]
  wargear: { name: string; count: number }[]
  /** The earlier rules version whose VS Data the unit is read in, where its list's own no longer holds the pick. */
  rulesVersion?: string
}

type Line = { model: string; models: number; each: Map<string, number>; extra: Map<string, number> }

const add = (into: Map<string, number>, id: string, n: number) => into.set(id, (into.get(id) ?? 0) + n)
const bundled = (definitions: VsDataDefinitions, id: string) => Object.keys(definitions.get('wargear', id)?.data.includes ?? {}).length > 0

/** A bundle's contents in its place, as many deep as it nests, so wargear counts once under its own name. */
function leaves(definitions: VsDataDefinitions, counts: Counts, n = 1, into = new Map<string, number>()) {
  for (const [id, k] of Object.entries(counts)) {
    if (bundled(definitions, id)) leaves(definitions, definitions.get('wargear', id)!.data.includes!, n * k, into)
    else add(into, id, n * k)
  }
  return into
}

const holds = (each: ReadonlyMap<string, number>, lost: ReadonlyMap<string, number>) =>
  [...lost].every(([id, n]) => (each.get(id) ?? 0) >= n)

const changed = (each: ReadonlyMap<string, number>, lost: ReadonlyMap<string, number>, gained: ReadonlyMap<string, number>) => {
  const next = new Map(each)
  for (const [id, n] of lost) add(next, id, -n)
  for (const [id, n] of gained) add(next, id, n)
  return next
}

/** A VS pick as the roster unit VS Data prices and checks. */
export const vsPickedUnit = (unitId: string, pick: VsPick): VsRosterUnit => ({
  unit: unitId,
  models: pick.models,
  options: pick.options,
  ...(pick.enhancement ? { enhancement: pick.enhancement } : {}),
  ...(pick.allegiance ? { allegiance: pick.allegiance } : {}),
  ...(pick.warlord ? { warlord: pick.warlord } : {}),
})

/**
 * The unit a VS pick fields. Each selection goes to one model of its option's carrier, taken from the group holding the
 * fewest of its pieces, then the largest, among those still holding what it replaces, so "two of ten swap their bolter
 * for a plasma gun" is two models apart from eight, and two Shield Drones go to two Shas'ui whatever else they swap; a
 * selection no model can take, as a second piece one model holds, stays on its carrier's first group. An option without
 * a carrier belongs to the unit's only model where it fields one, else to the model holding what it replaces, else to the
 * unit. What the unit holds stands on no model (`models: 0`), as the catalogue's unit equipment does. `army` is the
 * roster's VS Data faction, which opens or closes the options its model kinds offer (`vsModelKinds`).
 */
export function vsBuiltUnit(definitions: VsDataDefinitions, unitId: string, pick: VsPick, army?: string): VsBuiltUnit {
  const unit = definitions.get('unit', unitId)
  const picked = vsPickedUnit(unitId, pick)
  const models = definitions.modelsOf(unitId)
  const counts = modelCounts(definitions, picked)
  const lines: Line[] = models.flatMap((model) => {
    const count = counts.get(model.id) ?? 0
    return count > 0 ? [{ model: model.id, models: count, each: leaves(definitions, model.data.wargear), extra: new Map() }] : []
  })
  const unitWide = leaves(definitions, unit?.data.wargear ?? {})
  for (const option of definitions.optionsOf(unitId)) {
    const lost = leaves(definitions, option.data.replaces ?? {})
    // One kind of model is not one model: Plasmacyte belongs to the unit, not a split-off Destroyer.
    const only = models.length === 1 && lines.length === 1 && lines[0]!.models === 1 ? lines[0]!.model : undefined
    const carrier = option.data.carrier ?? only ?? lines.find((line) => lost.size > 0 && holds(line.each, lost))?.model
    for (const [choice, n] of Object.entries(pick.options[option.id] ?? {})) {
      if (!(n > 0)) continue
      const gained = leaves(definitions, { [choice]: 1 })
      if (carrier === undefined) {
        for (const [id, k] of gained) add(unitWide, id, k * n)
        continue
      }
      // How many of the choice's pieces each of a line's models already holds, so a second copy goes to a model only once
      // every one that can take the option holds one, as the builder's sheet counts them (`vsAbilityBearers`).
      const holding = (line: Line) => [...gained.keys()].reduce((sum, id) => sum + (line.each.get(id) ?? 0), 0)
      let left = n
      while (left > 0) {
        const line = lines
          .filter((candidate) => candidate.model === carrier && holds(candidate.each, lost))
          .reduce<Line | undefined>(
            (best, candidate) =>
              !best || holding(candidate) < holding(best) || (holding(candidate) === holding(best) && candidate.models > best.models)
                ? candidate
                : best,
            undefined,
          )
        if (!line) break
        const taking = Math.min(left, line.models)
        const each = changed(line.each, lost, gained)
        if (taking === line.models) line.each = each
        else {
          line.models -= taking
          lines.push({ model: carrier, models: taking, each, extra: new Map() })
        }
        left -= taking
      }
      const first = lines.find((line) => line.model === carrier)
      if (left > 0 && first) for (const [id, k] of changed(new Map(), lost, gained)) add(first.extra, id, k * left)
    }
  }

  const named = (held: ReadonlyMap<string, number>) => {
    const byName = new Map<string, number>()
    for (const [id, n] of held) add(byName, definitions.get('wargear', id)?.name ?? id, n)
    return [...byName].flatMap(([name, count]) => (count > 0 ? [{ name, count }] : []))
  }
  const totalOf = (line: Line) => {
    const total = new Map<string, number>()
    for (const [id, n] of line.each) add(total, id, n * line.models)
    for (const [id, n] of line.extra) add(total, id, n)
    return total
  }
  // A carrier's weapon keeps the wargear it is, so the simulator finds its stat lines by ID.
  const armed = (held: ReadonlyMap<string, number>) =>
    named(held).map((weapon) => ({
      ...weapon,
      wargear: [...held].filter(([id, n]) => n > 0 && (definitions.get('wargear', id)?.name ?? id) === weapon.name).map(([id]) => id),
    }))
  const nameOf = (modelId: string) => definitions.get('model', modelId)?.name ?? modelId
  // A carrier holds the abilities its wargear brings, so an effect only their bearer gains reaches these models alone, and
  // how many of the pieces bringing each its bearers carry apiece, as a Coldstar Commander's two Shield Drones.
  const abilitiesOf = (held: ReadonlyMap<string, number>, bearersOf: (id: string, n: number) => number) => {
    const abilities: Record<string, number> = {}
    const pieces: Record<string, number> = {}
    for (const [id, n] of held)
      if (n > 0)
        for (const rule of definitions.get('wargear', id)?.data.rules ?? []) {
          abilities[vsAbilityId(rule)] = Math.max(abilities[vsAbilityId(rule)] ?? 0, bearersOf(id, n))
          pieces[vsAbilityId(rule)] = (pieces[vsAbilityId(rule)] ?? 0) + n
        }
    const copies = Object.fromEntries(
      Object.entries(abilities).flatMap(([ability, bearers]) => {
        const each = bearers > 0 ? Math.floor(pieces[ability]! / bearers) : 0
        return each > 1 ? [[ability, each]] : []
      }),
    )
    return Object.keys(abilities).length ? { abilities, ...(Object.keys(copies).length ? { copies } : {}) } : {}
  }
  const fielded: CombatCarrier[] = [
    ...lines.map((line) => ({
      name: nameOf(line.model),
      model: line.model,
      models: line.models,
      weapons: armed(totalOf(line)),
      ...abilitiesOf(totalOf(line), (id, n) => ((line.each.get(id) ?? 0) > 0 ? line.models : Math.min(n, line.models))),
    })),
    ...(unitWide.size
      ? [{ name: unit?.name ?? unitId, models: 0, weapons: armed(unitWide), ...abilitiesOf(unitWide, () => 1), unitWide: true }]
      : []),
  ]
  // A carrier keeps the copies the builder's sheet counts for its model (`vsAbilityBearers`), read from the pick: the lines
  // above can stack two models' pieces on one, as two Shas'ui with a Shield Drone each once one of them swaps a weapon.
  const sheetCopies = new Map<string, ReadonlyMap<string, number | undefined>>()
  const copiesOn = (ability: string, model: string) => {
    let byModel = sheetCopies.get(ability)
    if (!byModel) {
      const bearers = vsAbilityBearers(definitions, picked, ability.slice(vsAbilityId('').length))
      byModel = new Map(bearers.map((group) => [group.model.id, group.copies]))
      sheetCopies.set(ability, byModel)
    }
    return byModel.get(model)
  }
  const carriers = fielded.map((carrier) => {
    if (!carrier.copies) return carrier
    const kept = Object.entries(carrier.copies).filter(
      ([ability, n]) => carrier.model !== undefined && copiesOn(ability, carrier.model) === n,
    )
    if (kept.length === Object.keys(carrier.copies).length) return carrier
    const { copies: _uncounted, ...rest } = carrier
    return kept.length ? { ...rest, copies: Object.fromEntries(kept) } : rest
  })
  const held = new Map([...carried(definitions, picked)].filter(([id]) => !bundled(definitions, id)))
  const sizes = [...(unit?.data.sizes ?? [])].toSorted((left, right) => left - right)
  const total = [...counts.values()].reduce((sum, n) => sum + n, 0)
  const options = steppedSizes(sizes)
  return {
    unit: picked,
    size: { min: sizes[0] ?? total, max: sizes.at(-1) ?? total, models: total, ...(options ? { options } : {}) },
    carriers,
    models: vsModelKinds(definitions, picked, army),
    wargear: named(held),
  }
}

/** The id a VS Data ability a VS pick holds takes on its datasheet and its carriers, which its bearer-only effects match. */
export const vsAbilityId = (ability: string) => `vs:${ability}`

/** The id of the line a datasheet prints for the bearers, among a line's models, of an ability they hold (`vsAbilityId`). */
export const vsBearerLineId = (lineId: string, held: string) => `${lineId}|${held}`

/**
 * What a bearer line holds (`vsBearerLineId`) for an ability whose bearers carry `copies` of the piece bringing it: the
 * ability, with the count where more than one, so a Shas'vre with two Shield Drones stands apart from a Shas'ui with one.
 */
export const vsHeldCopies = (ability: string, copies = 1) => (copies > 1 ? `${ability}×${copies}` : ability)

/** The sizes a unit steps between, or none where it fields every size from its smallest to its largest. */
export function steppedSizes(sizes: readonly number[]): number[] | undefined {
  const sorted = sizes.toSorted((left, right) => left - right)
  return sorted.length > 1 && sorted.at(-1)! - sorted[0]! + 1 !== sorted.length ? sorted : undefined
}
