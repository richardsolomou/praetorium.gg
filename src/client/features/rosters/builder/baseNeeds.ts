import { escapeRegExp } from '../../../../core/text'
import { sameWargear } from '../../../../core/wargearNames'
import type { VsDataBaseSize, VsDataSingleBase, VsDataUnit } from '../../../../shared/vsData'
import { flyingBaseDiameter } from '../../../../shared/vsDataBaseSizes'
import { loadoutFixedCount, loadoutRowCount, modelCount, type LoadoutUnit } from './loadoutModel'

/** One base size, without the choice between sizes the sources leave to the player. */
export type PlainBase = Exclude<VsDataSingleBase, { alternatives: unknown }>

/** One kind of base a loadout needs: how many, where VS Data says whose it is, its sizes, and the models or wargear that take it. */
export type BaseNeed = { count: number | null; sizes: PlainBase[]; who: string | null }

type CountedUnit = Pick<LoadoutUnit, 'models' | 'choices'> & { size: Pick<LoadoutUnit['size'], 'models'> }
type VsUnit = Pick<VsDataUnit, 'bases' | 'models' | 'defaultModels'>

/** A kind of model in the unit: its name, how many where that is known, and how many of them hold some wargear. */
type Kind = { name: string; count: number | null; holding: (wargear: readonly string[]) => number | null }

const plains = (size: VsDataSingleBase): PlainBase[] => (typeof size === 'object' && 'alternatives' in size ? size.alternatives : [size])
const key = (name: string) => name.toLowerCase().replace(/s$/, '')
/** A model's name without the wargear a loadout or the base data tells it apart by. */
const withoutWargear = (name: string) => name.split(/ (?:w\/|with) /i)[0]!
/** The model a base names, by its full name. */
const sameName = (named: string, kind: string) => key(named) === key(kind)
/** That model with some wargear, as "Jakhal w/ mauler chainblade" is a Jakhal. */
const armedAs = (named: string, kind: string) => new RegExp(`^${escapeRegExp(named)}s? (w/|with) `, 'i').test(kind)
/** The wargear a name tells its model apart by, as "Bolt Sniper Rifle" and "Bolt Pistol" in "… with Bolt Sniper Rifle and Bolt Pistol". */
const armsOf = (name: string) =>
  name
    .split(/ (?:w\/|with) /i)
    .slice(1)
    .join(' ')
    .split(/, | and /)
    .filter(Boolean)
/**
 * The same model where the loadout names less of its wargear than VS Data does, as the loadout's "Kill Team
 * Infiltrator w/ bolt sniper rifle" is VS Data's "Kill Team Infiltrator with Bolt Sniper Rifle, Bolt Pistol and …".
 */
const armedLike = (named: string, kind: string) => {
  const arms = armsOf(kind)
  return sameHead(named, kind) && arms.length > 0 && arms.every((arm) => armsOf(named).some((each) => sameWargear(arm, each)))
}
/** The same model by name alone, once no line names the kind with its wargear. */
function sameHead(named: string, kind: string) {
  return key(withoutWargear(named)) === key(withoutWargear(kind))
}
const sum = (counts: readonly (number | null)[]) =>
  counts.reduce<number | null>((total, count) => (total === null || count === null ? null : total + count), 0)

/** The loadout's kinds of model, with what each holds through its wargear and choices. */
function loadoutKinds(unit: CountedUnit): Kind[] {
  return unit.models.map((model) => {
    const count = modelCount(model, unit.choices)
    const pieces = (wargear: readonly string[]) =>
      model.fixed
        .filter((piece) => wargear.some((name) => sameWargear(piece.name, name)))
        .reduce((n, piece) => n + loadoutFixedCount(model, piece, unit.choices), 0) +
      model.rows
        .filter((row) => (row.pieces ?? [row.name]).some((piece) => wargear.some((name) => sameWargear(piece, name))))
        .reduce((n, row) => n + loadoutRowCount(row, unit.choices), 0)
    // A model holding two of the pieces, or a pair, still stands on one base.
    return { name: model.name, count, holding: (wargear) => Math.min(count, pieces(wargear)) }
  })
}

/**
 * The unit's models from VS Data, where the loadout shows no model cards because the unit has nothing to choose: its
 * defaults where they field this size, else each model's least where that fills it, else every model's most, else the
 * one model whose count can vary takes the rest. A count no rule settles stays unknown.
 */
function compositionKinds(unit: VsUnit, total: number): Kind[] {
  const defaults = new Map(unit.defaultModels ?? [])
  const byDefault = defaults.size > 0 && sum([...defaults.values()]) === total
  const least = sum(unit.models.map((model) => model.min))!
  const varying = unit.models.filter((model) => model.max > model.min)
  const room = sum(varying.map((model) => model.max - model.min))!
  const countOf = (model: VsUnit['models'][number]): number | null => {
    if (byDefault) return defaults.get(model.name) ?? 0
    if (least === total || model.max === model.min) return model.min
    if (least + room === total) return model.max
    if (varying.length === 1 && total - least <= room) return model.min + total - least
    return null
  }
  return unit.models.map((model) => {
    const count = countOf(model)
    return {
      name: model.name,
      count,
      holding: (wargear) => (model.wargear.some(([name]) => wargear.some((each) => sameWargear(name, each))) ? count : 0),
    }
  })
}

/** Names with how many of each, as "Kill Team Sergeant, Deathwatch Veteran ×3". */
function counted(kinds: readonly Kind[]) {
  const byName = new Map<string, number | null>()
  for (const kind of kinds) {
    const name = withoutWargear(kind.name)
    byName.set(name, sum([byName.get(name) ?? 0, kind.count]))
  }
  return [...byName].map(([name, count]) => (count !== null && count > 1 ? `${name} ×${count}` : name)).join(', ')
}

/**
 * The bases a unit needs as it is loaded out, from VS Data's sizes and the loadout's model and wargear counts: each
 * line counts the models it names, wargear moves the models holding it to its own size, and a line naming nobody takes
 * whoever is left. A count the loadout cannot settle is left out, and where the counts would not add up to the unit's
 * models every count is. Null where VS Data gives the unit no base, or leaves any of its stat lines without one.
 */
export function baseNeeds(vsUnit: VsUnit | null | undefined, unit: CountedUnit | null): BaseNeed[] | null {
  const bases = vsUnit?.bases
  if (!vsUnit || !bases?.length || !unit || bases.some((base) => base.size === null)) return null
  const total = unit.size.models
  const fromLoadout = loadoutKinds(unit)
  const fromVsData = fromLoadout.length ? [] : compositionKinds(vsUnit, total)
  // A unit VS Data names no models for is its models, all alike.
  const kinds = fromLoadout.length ? fromLoadout : fromVsData.length ? fromVsData : [{ name: '', count: total, holding: () => null }]

  const lines: { names: readonly string[] | null; size: VsDataBaseSize; kinds: Kind[] }[] = []
  const flatten = (size: VsDataBaseSize, names: readonly string[] | null) => {
    if (typeof size === 'object' && 'byModel' in size) size.byModel.forEach((part) => flatten(part.size, part.models))
    else lines.push({ names, size, kinds: [] })
  }
  bases.forEach((base) => flatten(base.size!, base.models ?? null))

  // Each kind stands on the first line that names it: by its full name first, so a kill team's veterans told apart by
  // their wargear find their own lines before a line naming the model alone takes them, then as that model with some
  // wargear, then as that model with the wargear it is told apart by, then by the model's name alone.
  const left = new Set(kinds)
  for (const same of [sameName, armedAs, armedLike, sameHead])
    for (const line of lines)
      for (const kind of left)
        if (line.names?.some((name) => same(name, kind.name))) {
          line.kinds.push(kind)
          left.delete(kind)
        }
  // Whoever no line names stands on the one line naming nobody, or else the one line that found no one.
  const rest =
    lines.filter((line) => !line.names).length === 1 ? lines.filter((line) => !line.names) : lines.filter((line) => !line.kinds.length)
  if (left.size && rest.length === 1) rest[0]!.kinds.push(...left)
  const placed = !left.size || rest.length === 1

  const needs: BaseNeed[] = lines.flatMap((line) => {
    // A line no model stands on is a model the unit leaves out, unless some model went unplaced and may be that one.
    const count = line.kinds.length ? sum(line.kinds.map((kind) => kind.count)) : placed ? 0 : null
    const who = line.names ? (line.kinds.length && counted(line.kinds)) || line.names.join(', ') : null
    const size = line.size
    if (!(typeof size === 'object' && 'withWargear' in size)) return [{ count, sizes: plains(size as VsDataSingleBase), who }]
    const held = size.withWargear.map((part) => ({
      count: line.kinds.length ? sum(line.kinds.map((kind) => kind.holding(part.wargear))) : placed ? 0 : null,
      sizes: plains(part.size),
      who: part.wargear.join(', '),
    }))
    const others = count === null ? null : sum([count, ...held.map((part) => (part.count === null ? null : -part.count))])
    return [
      { count: others, sizes: plains(size.size), who: who ?? (held.some((part) => part.count !== 0) ? 'Everyone else' : null) },
      ...held,
    ]
  })

  // Rows of the same size read as one, so Boyz and their Nob are one row of ten.
  const merged: BaseNeed[] = []
  for (const need of needs.filter((each) => each.count !== 0)) {
    const same = merged.find((each) => JSON.stringify(each.sizes) === JSON.stringify(need.sizes))
    if (!same) merged.push({ ...need })
    else {
      same.count = sum([same.count, need.count])
      // "Everyone else" means nothing beside the models it merged with.
      const names = [same.who, need.who].filter((who) => who && who !== 'Everyone else')
      same.who = names.length ? names.join(', ') : (same.who ?? need.who)
    }
  }
  // Where every model has a line and one row alone has no count, it holds whoever the others don't: Shadow Spectres and
  // their Exarch share one size, so however they split, that row is the whole unit.
  const unknown = merged.filter((need) => need.count === null)
  const known = sum(merged.filter((need) => need.count !== null).map((need) => need.count))!
  if (placed && unknown.length === 1 && total - known > 0) unknown[0]!.count = total - known
  // A count is shown only where the counts account for every model once.
  const counts = merged.map((need) => need.count)
  const trusted = placed && counts.every((count) => count === null || count > 0) && (counts.includes(null) || sum(counts) === total)
  return trusted ? merged : merged.map((need) => ({ ...need, count: null }))
}

/** A base as round or oval millimetres, with whether it flies, so a named flying base reads as its size too. */
export function baseFootprint(
  size: PlainBase,
): { width: number; depth: number; flying: boolean; approximate: boolean; kind?: 'large' | 'small' } | null {
  if (typeof size !== 'object') return null
  if ('flyingBase' in size) {
    const diameter = flyingBaseDiameter(size)
    return { width: diameter, depth: diameter, flying: true, approximate: false, kind: size.flyingBase }
  }
  const [width, depth] = 'diameter' in size ? [size.diameter, size.diameter] : [size.length, size.width]
  return { width, depth, flying: Boolean(size.flying), approximate: Boolean(size.approximate) }
}

/** A base's size, as "32mm" or "60×35.5mm", and what kind of base it is, as "oval" or "small flying base". */
export function baseLabel(size: PlainBase): { size: string; note: string | null } {
  if (size === 'hull') return { size: 'Hull', note: null }
  if (size === 'unique') return { size: 'Unique', note: null }
  const at = baseFootprint(size)!
  const oval = at.width !== at.depth
  const flying = at.flying ? (at.kind ? `${at.kind} flying base` : 'flying base') : null
  return {
    size: `${at.approximate ? '~' : ''}${oval ? `${at.width}×${at.depth}` : at.width}mm`,
    note: [oval ? 'oval' : null, flying].filter(Boolean).join(' ') || null,
  }
}
