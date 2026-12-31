import type { CombatCarrier } from './combatLoadout'
import type { ModelKind } from './unitShape'
import { vsModelKinds } from './unitChoices'
import type { VsPick } from './roster'
import type { Counts, VsDataDefinitions } from './vsDataConstruction'
import { carried, modelCounts, vsAbilityBearers, type VsRosterUnit } from './vsDataRoster'
import type { HeldWargear } from './battle'
import { groupBy } from './collections'
import { digestOf } from './digest'

/**
 * `carriers` group the models by what each carries, the shape the battle's model lines and the simulator read; `unitWide`
 * holds what the unit has rather than a model.
 */
export type VsBuiltUnit = {
  unit: VsRosterUnit
  size: { min: number; max: number; models: number; options?: number[] }
  carriers: CombatCarrier[]
  models: ModelKind[]
  wargear: HeldWargear[]
  /** The earlier rules version the unit is read in, where its list's own no longer holds the pick. */
  rulesVersion?: string
}

type Line = { model: string; models: number; each: Map<string, number>; extra: Map<string, number> }

const add = (into: Map<string, number>, id: string, n: number) => into.set(id, (into.get(id) ?? 0) + n)
const bundled = (definitions: VsDataDefinitions, id: string) => Object.keys(definitions.get('wargear', id)?.data.includes ?? {}).length > 0

/** Nested bundles are expanded, so wargear counts once under its own name. */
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

export const vsPickedUnit = (unitId: string, pick: VsPick): VsRosterUnit => ({
  unit: unitId,
  models: pick.models,
  options: pick.options,
  ...(pick.enhancement ? { enhancement: pick.enhancement } : {}),
  ...(pick.allegiance ? { allegiance: pick.allegiance } : {}),
  ...(pick.warlord ? { warlord: pick.warlord } : {}),
})

/**
 * Each selection goes to one model of its option's carrier, the group holding the fewest of its pieces, then the largest,
 * among those still holding what it replaces. Without a carrier, the replaced wargear can point
 * to a unique model kind. Other carrierless options belong to the unit itself (`models: 0`).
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
    // A replacement may name a model's kit without repeating the model ID. A unit's own kit
    // or an ambiguous replacement supplies no evidence that one model can take it.
    const replacing =
      lost.size && !holds(unitWide, lost) ? new Set(lines.filter((line) => holds(line.each, lost)).map((line) => line.model)) : undefined
    const carrier = option.data.carrier ?? (replacing?.size === 1 ? [...replacing][0] : undefined)
    for (const [choice, n] of Object.entries(pick.options[option.id] ?? {})) {
      if (!(n > 0)) continue
      const gained = leaves(definitions, { [choice]: 1 })
      if (carrier === undefined) {
        for (const [id, k] of lost) add(unitWide, id, -k * n)
        for (const [id, k] of gained) add(unitWide, id, k * n)
        continue
      }
      // A second copy goes to a model only once every one that can take the option holds one, as the builder's sheet counts
      // them (`vsAbilityBearers`).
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

  const nameOfWargear = (id: string) => definitions.get('wargear', id)?.name ?? id
  const named = (held: Iterable<readonly [string, number]>) => {
    const rows = new Map<string, { count: number; records: NonNullable<HeldWargear['records']> }>()
    for (const [id, count] of held) {
      const name = nameOfWargear(id)
      const row = rows.get(name) ?? { count: 0, records: [] }
      row.count += count
      if (count > 0) row.records.push({ id, count })
      rows.set(name, row)
    }
    return [...rows].flatMap(([name, { count, records }]) => {
      // Some old picks use a second ID for the same piece when they remove it. Preserve
      // their net displayed total without assigning the residual copies to a record.
      if (count <= 0) return []
      return [{ name, count, records, recorded: records.reduce((sum, record) => sum + record.count, 0) === count }]
    })
  }
  const totalOf = (line: Line) => {
    const total = new Map<string, number>()
    for (const [id, n] of line.each) add(total, id, n * line.models)
    for (const [id, n] of line.extra) add(total, id, n)
    return total
  }
  // A carrier's weapon keeps the wargear it is, so the simulator finds its stat lines by ID.
  const armed = (held: ReadonlyMap<string, number>) => {
    if ([...held.values()].every((count) => count >= 0))
      return [...held].flatMap(([id, count]) => (count > 0 ? [{ name: nameOfWargear(id), count, wargear: [id] }] : []))
    return named(held).flatMap(({ name, count, records, recorded }) =>
      recorded
        ? records.map(({ id, count: copies }) => ({ name, count: copies, wargear: [id] }))
        : [{ name, count, wargear: records.map(({ id }) => id) }],
    )
  }
  const nameOf = (modelId: string) => definitions.get('model', modelId)?.name ?? modelId
  // A carrier holds the abilities its wargear brings, so an effect only their bearer gains reaches these models alone, with
  // how many bringing pieces each carries, as a Coldstar Commander's two Shield Drones.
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
  const profiles = definitions.unitProfilesOf(unitId)
  const loadoutOf = (line: Line, total: ReadonlyMap<string, number>) =>
    JSON.stringify([
      line.model,
      profiles
        .filter(({ data }) => data.models?.includes(line.model) ?? profiles.length === 1)
        .map(({ id }) => id)
        .sort(),
      // The server and an offline device may use different locales when they build the same pick.
      [...total.keys()].sort().flatMap((id) => {
        const count = total.get(id)!
        return count > 0 ? [[id, count / line.models]] : []
      }),
    ])
  const fielded: CombatCarrier[] = [
    ...lines.map((line) => {
      const total = totalOf(line)
      return {
        name: nameOf(line.model),
        model: line.model,
        models: line.models,
        ...([...total.values()].every((count) => count >= 0) ? { loadout: loadoutOf(line, total) } : {}),
        weapons: armed(total),
        ...abilitiesOf(total, (id, n) => ((line.each.get(id) ?? 0) > 0 ? line.models : Math.min(n, line.models))),
      }
    }),
    ...(unitWide.size
      ? [{ name: unit?.name ?? unitId, models: 0, weapons: armed(unitWide), ...abilitiesOf(unitWide, () => 1), unitWide: true }]
      : []),
  ]
  const loadouts = [...new Set(fielded.flatMap(({ loadout }) => (loadout ? [loadout] : [])))].sort()
  // Keep different kits separate even if their fingerprints coincide. Sorting the full keys
  // gives the server and device the same suffixes for the same build.
  const fingerprints = new Map(
    [...groupBy(loadouts, digestOf)].flatMap(([digest, keys]) =>
      keys.map((key, index) => [key, keys.length === 1 ? digest : `${digest}:${index + 1}`] as const),
    ),
  )
  // Read from the pick as the builder's sheet counts it (`vsAbilityBearers`), since the lines above can stack two models'
  // pieces on one, as two Shas'ui with a Shield Drone each once one of them swaps a weapon.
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
  const carriers = fielded.map(({ loadout, ...source }) => {
    const carrier = loadout ? { ...source, loadout: fingerprints.get(loadout)! } : source
    if (!carrier.copies) return carrier
    const kept = Object.entries(carrier.copies).filter(
      ([ability, n]) => carrier.model !== undefined && copiesOn(ability, carrier.model) === n,
    )
    if (kept.length === Object.keys(carrier.copies).length) return carrier
    const { copies: _uncounted, ...rest } = carrier
    return kept.length ? { ...rest, copies: Object.fromEntries(kept) } : rest
  })
  const held = named([...carried(definitions, picked)].filter(([id]) => !bundled(definitions, id))).map(
    ({ name, count, records, recorded }): HeldWargear => ({
      name,
      count,
      ...(recorded
        ? {
            records: records.map((record) => {
              const unitCount = Math.min(record.count, unitWide.get(record.id) ?? 0)
              return unitCount > 0 ? { ...record, unitCount } : record
            }),
          }
        : {}),
    }),
  )
  const sizes = [...(unit?.data.sizes ?? [])].toSorted((left, right) => left - right)
  const total = [...counts.values()].reduce((sum, n) => sum + n, 0)
  const options = steppedSizes(sizes)
  return {
    unit: picked,
    size: { min: sizes[0] ?? total, max: sizes.at(-1) ?? total, models: total, ...(options ? { options } : {}) },
    carriers,
    models: vsModelKinds(definitions, picked, army),
    wargear: held,
  }
}

/** On both its datasheet and its carriers, which its bearer-only effects match. */
export const vsAbilityId = (ability: string) => `vs:${ability}`

/** Names the line a datasheet prints for the bearers, among a line's models, of an ability they hold (`vsAbilityId`). */
export const vsBearerLineId = (lineId: string, held: string) => `${lineId}|${held}`

/** Adds the count where more than one, so a Shas'vre with two Shield Drones stands apart from a Shas'ui with one. */
export const vsHeldCopies = (ability: string, copies = 1) => (copies > 1 ? `${ability}×${copies}` : ability)

/** None where it fields every size from its smallest to its largest. */
export function steppedSizes(sizes: readonly number[]): number[] | undefined {
  const sorted = sizes.toSorted((left, right) => left - right)
  return sorted.length > 1 && sorted.at(-1)! - sorted[0]! + 1 !== sorted.length ? sorted : undefined
}
