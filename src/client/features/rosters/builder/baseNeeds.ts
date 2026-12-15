import { escapeRegExp } from '../../../../core/text'
import { sameWargear } from '../../../../core/wargearNames'
import type { CombatCarrier } from '../../../../core/combatLoadout'
import type { VsDataBaseSize, VsDataSingleBase, VsDataUnit } from '../../../../shared/vsData'
import { flyingBaseDiameter } from '../../../../shared/vsDataBaseSizes'
import { loadoutFixedCount, loadoutRowCount, modelCount, type LoadoutUnit } from './loadoutModel'

/** One base size, without the choice between sizes the sources leave to the player. */
export type PlainBase = Exclude<VsDataSingleBase, { alternatives: unknown }>

/** One kind of base a loadout needs: how many, where VS Data says whose it is, its sizes, and the models or wargear that take it. */
export type BaseNeed = { count: number | null; sizes: PlainBase[]; who: string | null }

type CountedUnit = Pick<LoadoutUnit, 'models' | 'choices'>

/**
 * A kind of model the pick fields: its name, how many, and how many of them certainly hold some wargear, or null where
 * the pick doesn't say which of them do.
 */
export type BaseKind = { name: string; count: number; holding: (wargear: readonly string[]) => number | null }

const plains = (size: VsDataSingleBase): PlainBase[] => (typeof size === 'object' && 'alternatives' in size ? size.alternatives : [size])
const key = (name: string) => name.toLowerCase().replace(/s$/, '')
/** A model's name without the wargear a loadout or the base data tells it apart by. */
const withoutWargear = (name: string) => name.split(/ (?:w\/|with) /i)[0]!
/** The wargear a name tells its model apart by, as "Bolt Sniper Rifle" and "Bolt Pistol" in "… with Bolt Sniper Rifle and Bolt Pistol". */
const armsOf = (name: string) =>
  name
    .split(/ (?:w\/|with) /i)
    .slice(1)
    .join(' ')
    .split(/, | and /)
    .filter(Boolean)
const sameHead = (named: string, kind: string) => key(withoutWargear(named)) === key(withoutWargear(kind))
const names = (wargear: readonly string[], piece: string) => wargear.some((name) => sameWargear(piece, name))

/**
 * How a base line can name a kind, most specific first: by its full name; as the model with the wargear the kind is told
 * apart by, where VS Data spells out more of it ("Kill Team Infiltrator w/ bolt sniper rifle" is VS Data's "Kill Team
 * Infiltrator with Bolt Sniper Rifle, Bolt Pistol and …"); as the bare model the kind is that model with some wargear
 * of ("Jakhal w/ mauler chainblade" is a Jakhal); and by the model's name alone.
 */
const MATCHES: ((named: string, kind: string) => boolean)[] = [
  (named, kind) => key(named) === key(kind),
  (named, kind) => {
    const arms = armsOf(kind)
    return sameHead(named, kind) && armsOf(named).length > 0 && arms.length > 0 && arms.every((arm) => names(armsOf(named), arm))
  },
  (named, kind) => new RegExp(`^${escapeRegExp(named)}s? (w/|with) `, 'i').test(kind),
  sameHead,
]

const sum = (counts: readonly (number | null)[]) =>
  counts.reduce<number | null>((total, count) => (total === null || count === null ? null : total + count), 0)

type BaseLine = { names: readonly string[] | null; size: VsDataBaseSize }

/** VS Data's base lines, with a size per model group read as a line naming those models. */
function baseLines(bases: NonNullable<VsDataUnit['bases']>): BaseLine[] {
  const lines: BaseLine[] = []
  const flatten = (size: VsDataBaseSize, named: readonly string[] | null) => {
    if (typeof size === 'object' && 'byModel' in size) size.byModel.forEach((part) => flatten(part.size, part.models))
    else lines.push({ names: named, size })
  }
  bases.forEach((base) => flatten(base.size!, base.models ?? null))
  return lines
}

/** The one size every line takes, where no wargear changes it, so the whole pick stands on it whichever models it fields. */
function sharedSize(lines: readonly BaseLine[]): VsDataSingleBase | null {
  const [first] = lines
  if (!first || (typeof first.size === 'object' && 'withWargear' in first.size)) return null
  const size = JSON.stringify(first.size)
  return lines.every((line) => JSON.stringify(line.size) === size) ? (first.size as VsDataSingleBase) : null
}

/** Whether which models a pick fields decides the bases it needs, so they can't be counted without its models. */
export const basesTellModelsApart = (bases: VsDataUnit['bases']) =>
  Boolean(bases?.length) && bases!.every((base) => base.size !== null) && sharedSize(baseLines(bases!)) === null

/**
 * The loadout's model cards as kinds. A model holds wargear it took through a choice, since a choice counts the models
 * taking it; and wargear every model of the card carries one of. Where some carry more than one, or one model could
 * hold two of the pieces a base names, the pick doesn't say how many models hold it.
 */
export function loadoutKinds(unit: CountedUnit): BaseKind[] {
  return unit.models.map((model) => {
    const count = modelCount(model, unit.choices)
    return {
      name: model.name,
      count,
      holding: (wargear) => {
        const fixed = model.fixed.filter((piece) => names(wargear, piece.name))
        const rows = model.rows.filter((row) => (row.pieces ?? [row.name]).some((piece) => names(wargear, piece)))
        const held = [
          ...fixed.map((piece) => (piece.each ? null : loadoutFixedCount(model, piece, unit.choices))),
          ...rows.map((row) => loadoutRowCount(row, unit.choices)),
        ].filter((n) => n !== 0)
        if (!held.length) return 0
        const holders = held.length === 1 ? held[0]! : null
        return holders !== null && holders <= count ? holders : null
      },
    }
  })
}

/**
 * The pick's resolved models, from the loadout's read, for a unit the loadout shows no model cards for because it has
 * nothing to choose: each line of models as priced, which says how many of each model there are but not, for wargear
 * some of them hold, which. A pick VS Data built counts only from VS Data's own lines, each naming its VS Data model:
 * the catalogue's tree for the same datasheet can field other models, as a Canis Rex's tree also holds Sir Hekhtur.
 */
export function carrierKinds(
  read: { carriers: readonly CombatCarrier[]; vsCarriers?: readonly CombatCarrier[] } | null | undefined,
  vsPick: boolean,
): BaseKind[] {
  const lines = ((vsPick ? read?.vsCarriers : read?.carriers) ?? []).filter((carrier) => !carrier.unitWide)
  if (vsPick && lines.some((carrier) => !carrier.model)) return []
  return lines.map((carrier) => ({
    name: carrier.name,
    count: carrier.models,
    holding: (wargear) => (carrier.weapons.some((weapon) => weapon.count > 0 && names(wargear, weapon.name)) ? null : 0),
  }))
}

/**
 * The models a loadout counts bases from: its model cards, or, for a unit the loadout shows none for because it has
 * nothing to choose, the models its pick resolved to, from the loadout's read (`carrierKinds`).
 */
export function pickKinds(unit: CountedUnit, read: Parameters<typeof carrierKinds>[0], vsPick: boolean): BaseKind[] {
  return unit.models.length ? loadoutKinds(unit) : carrierKinds(read, vsPick)
}

/** Names with how many of each, as "Kill Team Sergeant, Deathwatch Veteran ×3", each as `label` gives it. */
function counted(kinds: readonly BaseKind[], label: (name: string) => string = withoutWargear) {
  const byName = new Map<string, number>()
  for (const kind of kinds) byName.set(label(kind.name), (byName.get(label(kind.name)) ?? 0) + kind.count)
  return [...byName].map(([name, count]) => (count > 1 ? `${name} ×${count}` : name)).join(', ')
}

/**
 * The bases a pick needs, from VS Data's sizes and the pick's own models: each line counts the models it names, wargear
 * moves the models certainly holding it to its own size, and a line naming nobody takes whoever no line names. A count
 * shows only where it is certain: a model no line or more than one size could name leaves every count out, and where the
 * counts would not add up to the pick's models, none show. Null where VS Data gives the unit no base, or leaves any of
 * its stat lines without one.
 */
export function baseNeeds(bases: VsDataUnit['bases'], kinds: readonly BaseKind[], models: number): BaseNeed[] | null {
  if (!bases?.length || bases.some((base) => base.size === null)) return null
  // A pick of no models needs no base, whatever models a read made for its last state still count.
  if (models === 0) return []
  const fielded = kinds.filter((kind) => kind.count > 0)
  // A pick that names no models is its models, all alike.
  const pick = fielded.length ? fielded : [{ name: '', count: models, holding: () => null }]
  // Models counted for another state of the pick, as while a resized pick's datasheet loads, add up to another total, so
  // their counts say nothing of this pick's, not even in a line's names.
  const total = sum(pick.map((kind) => kind.count)) === models ? models : null

  const lines = baseLines(bases).map((line) => ({ ...line, kinds: [] as BaseKind[] }))

  const sizeOf = (line: (typeof lines)[number]) => JSON.stringify(line.size)
  // Where every line takes one size, the whole pick stands on it, whichever models the lines name: a Bike Squad's
  // Sergeant, whom no line names, rides the bikers' base too, and an Attack Bike it doesn't field needs none. The row
  // names the pick's own models where it has them, and nobody where no line names anyone. Until then it names the lines'
  // models only where every line names some: Hell's Last's unnamed line holds the heroes beside Minka Lesk.
  const shared = sharedSize(lines)
  if (shared) {
    const named = lines.every((line) => line.names?.length) ? [...new Set(lines.flatMap((line) => line.names!))].join(', ') : null
    const who = lines.some((line) => line.names?.length) ? (total !== null && fielded.length && counted(fielded)) || named : null
    return [{ count: total, sizes: plains(shared), who }]
  }

  // Each kind takes the line its most specific match names. It stays unplaced where lines of different sizes name it
  // alike, or where it names no wargear and another size names its model with some: its models may be split between them.
  const unmatched: BaseKind[] = []
  let unplaced = false
  for (const kind of pick) {
    const found = MATCHES.map((match) => lines.filter((line) => line.names?.some((named) => match(named, kind.name)))).find(
      (candidates) => candidates.length,
    )
    if (!found) {
      unmatched.push(kind)
      continue
    }
    const size = sizeOf(found[0]!)
    const split =
      !armsOf(kind.name).length &&
      lines.some((line) => sizeOf(line) !== size && line.names?.some((named) => armsOf(named).length > 0 && sameHead(named, kind.name)))
    if (found.every((line) => sizeOf(line) === size) && !split) found[0]!.kinds.push(kind)
    else unplaced = true
  }
  // Only a model no line names at all stands on the line naming nobody.
  const unnamed = lines.filter((line) => !line.names)
  if (unmatched.length && unnamed.length === 1) unnamed[0]!.kinds.push(...unmatched.splice(0))
  const placed = !unplaced && !unmatched.length && total !== null
  // A model whose name without its wargear another size's model shares keeps its first piece, so a Spectrus Kill Team's
  // 40mm Infiltrators with Bolt Sniper Rifles read apart from its 32mm ones.
  const sizesByHead = new Map<string, Set<string>>()
  for (const line of lines)
    for (const kind of line.kinds) {
      const head = key(withoutWargear(kind.name))
      sizesByHead.set(head, new Set([...(sizesByHead.get(head) ?? []), sizeOf(line)]))
    }
  const label = (name: string) =>
    (sizesByHead.get(key(withoutWargear(name)))?.size ?? 0) > 1 && armsOf(name).length
      ? `${withoutWargear(name)} with ${armsOf(name)[0]}`
      : withoutWargear(name)

  const needs: BaseNeed[] = lines.flatMap((line) => {
    // A line nobody stands on is a model the pick leaves out.
    if (placed && !line.kinds.length) return []
    const count = line.kinds.length ? sum(line.kinds.map((kind) => kind.count)) : null
    const who = line.names ? (total !== null && line.kinds.length && counted(line.kinds, label)) || line.names.join(', ') : null
    const size = line.size
    if (!(typeof size === 'object' && 'withWargear' in size)) return [{ count, sizes: plains(size as VsDataSingleBase), who }]
    const held = size.withWargear.map((part) => ({
      // While a model is unplaced it may be the one holding the wargear, so its size stays without a count.
      count: placed ? sum(line.kinds.map((kind) => kind.holding(part.wargear))) : null,
      sizes: plains(part.size),
      who: part.wargear.join(', '),
    }))
    const others = count === null ? null : sum([count, ...held.map((part) => (part.count === null ? null : -part.count))])
    return [
      { count: others, sizes: plains(size.size), who: who ?? (held.some((part) => part.count !== 0) ? 'Everyone else' : null) },
      ...held.filter((part) => part.count !== 0),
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
      const both = [same.who, need.who].filter((who) => who && who !== 'Everyone else')
      same.who = both.length ? both.join(', ') : (same.who ?? need.who)
    }
  }
  const counts = merged.map((need) => need.count)
  const certain = placed && counts.every((count) => count === null || count > 0) && (counts.includes(null) || sum(counts) === total)
  // Without the counts, a row's "×4" would read as a tally the card can't vouch for.
  return certain ? merged : merged.map((need) => ({ ...need, count: null, who: need.who?.replace(/ ×\d+(?=,|$)/g, '') ?? null }))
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
