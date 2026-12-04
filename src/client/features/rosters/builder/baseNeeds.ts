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

const plains = (size: VsDataSingleBase): PlainBase[] => (typeof size === 'object' && 'alternatives' in size ? size.alternatives : [size])
const key = (name: string) => name.toLowerCase().replace(/s$/, '')
/** A model's name without the wargear a loadout or the base data tells it apart by. */
const withoutWargear = (name: string) => name.split(/ (?:w\/|with) /i)[0]!
/** A loadout's kind is the model a base names, or that model with some wargear, as "Jakhal w/ mauler chainblade". */
const sameModel = (named: string, kind: string) =>
  key(named) === key(kind) ||
  new RegExp(`^${escapeRegExp(named)}s? (w/|with) `, 'i').test(kind) ||
  key(withoutWargear(named)) === key(withoutWargear(kind))

/** Names with how many of each, as "Kill Team Sergeant, Deathwatch Veteran ×3". */
function counted(names: readonly { name: string; count: number }[]) {
  const byName = new Map<string, number>()
  for (const { name, count } of names) byName.set(name, (byName.get(name) ?? 0) + count)
  return [...byName].map(([name, count]) => (count > 1 ? `${name} ×${count}` : name)).join(', ')
}

/**
 * The bases a unit needs as it is loaded out, from VS Data's sizes and the loadout's model and wargear counts: a model
 * kind counts its models, wargear counts the models holding it, and whoever is left takes the unit's own size. Null
 * where VS Data gives the unit no base, or leaves any of its stat lines without one.
 */
export function baseNeeds(bases: VsDataUnit['bases'], unit: CountedUnit | null): BaseNeed[] | null {
  if (!bases?.length || !unit || bases.some((base) => base.size === null)) return null
  const kinds = unit.models.map((model) => ({ model, count: modelCount(model, unit.choices) }))
  const total = kinds.length ? kinds.reduce((sum, kind) => sum + kind.count, 0) : unit.size.models
  const holding = (wargear: string) =>
    kinds.reduce((sum, { model }) => {
      const fixed = model.fixed.filter((piece) => sameWargear(piece.name, wargear))
      const rows = model.rows.filter((row) => (row.pieces ?? [row.name]).some((piece) => sameWargear(piece, wargear)))
      return (
        sum +
        fixed.reduce((n, piece) => n + loadoutFixedCount(model, piece, unit.choices), 0) +
        rows.reduce((n, row) => n + loadoutRowCount(row, unit.choices), 0)
      )
    }, 0)

  // Each kind counts toward the first line that names it, so a Sergeant named twice is still one model.
  const claimed = new Set<(typeof kinds)[number]>()
  const called = (names: readonly string[]) => {
    const found = kinds.filter((kind) => !claimed.has(kind) && names.some((name) => sameModel(name, kind.model.name)))
    found.forEach((kind) => claimed.add(kind))
    return found
  }

  const lines: { names: readonly string[] | null; size: VsDataBaseSize }[] = []
  const flatten = (size: VsDataBaseSize, names: readonly string[] | null) => {
    if (typeof size === 'object' && 'byModel' in size) size.byModel.forEach((part) => flatten(part.size, part.models))
    else lines.push({ names, size })
  }
  bases.forEach((base) => flatten(base.size!, base.models ?? null))

  const countedLines = lines.map((line) => {
    if (!line.names) return { line, count: null as number | null, who: null as string | null }
    const found = called(line.names)
    if (found.length)
      return {
        line,
        count: found.reduce((sum, kind) => sum + kind.count, 0),
        who: counted(found.map((kind) => ({ name: withoutWargear(kind.model.name), count: kind.count }))),
      }
    // A loadout that keeps no model apart counts what the line names: one of each, as three E-COGs are three.
    return { line, count: kinds.length ? null : line.names.length, who: counted(line.names.map((name) => ({ name, count: 1 }))) }
  })
  // The one line left without a count takes the models no other line did.
  const known = countedLines.reduce((sum, each) => sum + (each.count ?? 0), 0)
  const open = countedLines.filter((each) => each.count === null)
  if (open.length === 1) open[0]!.count = total - known
  else if (!open.length && !kinds.length && countedLines.length > 1) {
    // Nothing tells the loadout's models apart, so the last line named takes whoever is left: Squighog Boyz name one
    // Nob and one Boy, and the unit's other models are Boys.
    const last = countedLines.at(-1)!
    last.count = total - (known - last.count!)
  }

  const needs: BaseNeed[] = countedLines.flatMap(({ line, count, who }) => {
    const size = line.size
    if (!(typeof size === 'object' && 'withWargear' in size)) return [{ count, sizes: plains(size as VsDataSingleBase), who }]
    const held = size.withWargear.flatMap((part) => {
      const holders = part.wargear.reduce((sum, name) => sum + holding(name), 0)
      return holders ? [{ count: holders, sizes: plains(part.size), who: part.wargear.join(', ') }] : []
    })
    const rest = count === null ? null : count - held.reduce((sum, part) => sum + part.count, 0)
    return [{ count: rest, sizes: plains(size.size), who: who ?? (held.length ? 'Everyone else' : null) }, ...held]
  })

  // Rows of the same size read as one, so Boyz and their Nob are one row of ten.
  const merged: BaseNeed[] = []
  for (const need of needs.filter((each) => each.count !== 0)) {
    const same = merged.find((each) => JSON.stringify(each.sizes) === JSON.stringify(need.sizes))
    if (!same) merged.push({ ...need })
    else {
      same.count = same.count === null || need.count === null ? null : same.count + need.count
      same.who = [same.who, need.who].filter(Boolean).join(', ') || null
    }
  }
  return merged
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
