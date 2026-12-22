import type { Counts, VsDataDefinitions } from '../core/vsDataConstruction'
import { same } from './vsDataModelNames'
import { leaves } from './wargearSpellings'

/**
 * The fewest VS Data selections that give a unit a target of named items, which saved-pick translation and imports read
 * a unit's wargear into. Items are keyed as `leaves` keys them.
 */
export type Bag = Map<string, number>
export type Selections = Record<string, Counts>
export type Move = { option: string; choice: string; sign: number; most: number; change: Bag }

/** The most selections one connected part of a unit's wargear may take, and the search steps it may spend finding them. */
const MOST = 24
const STEPS = 400_000
/**
 * How many equally few answers a part keeps, in option then wargear ID order, and a unit combines (squared): past either,
 * the pick is ambiguous, since a dropped answer could be as good as a kept one.
 */
export const KEPT = 64

export const add = (bag: Bag, key: string, n: number) => {
  const next = (bag.get(key) ?? 0) + n
  if (next) bag.set(key, next)
  else bag.delete(key)
}
export const byId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
export const sorted = (selections: Selections) =>
  JSON.stringify(
    Object.entries(selections)
      .map(
        ([option, chosen]) =>
          [
            option,
            Object.entries(chosen)
              .filter(([, n]) => n)
              .toSorted(([a], [b]) => byId(a, b)),
          ] as const,
      )
      .filter(([, chosen]) => chosen.length)
      .toSorted(([a], [b]) => byId(a, b)),
  )
export const joined = (...all: Selections[]) => {
  const into: Selections = {}
  for (const selections of all)
    for (const [option, chosen] of Object.entries(selections))
      for (const [choice, n] of Object.entries(chosen)) (into[option] ??= {})[choice] = (into[option]?.[choice] ?? 0) + n
  return into
}

/** What a VS Data unit carries with these model counts and selections, as named items. */
export function vsBag(definitions: VsDataDefinitions, unit: string, models: Counts, selections: Selections) {
  const bag: Bag = new Map()
  for (const model of definitions.modelsOf(unit))
    for (const [id, n] of Object.entries(model.data.wargear)) leaves(definitions, id, n * (models[model.id] ?? 0), bag)
  for (const [id, n] of Object.entries(definitions.get('unit', unit)?.data.wargear ?? {})) leaves(definitions, id, n, bag)
  for (const [optionId, chosen] of Object.entries(selections)) {
    const replaces = definitions.get('roster-option', optionId)?.data.replaces ?? {}
    for (const [choice, n] of Object.entries(chosen)) {
      leaves(definitions, choice, n, bag)
      for (const [id, m] of Object.entries(replaces)) leaves(definitions, id, -m * n, bag)
    }
  }
  return bag
}

/** Each item a VS Data unit carries by the kind of model carrying it, models named alike as one kind, `''` for the unit. */
export function vsByKind(definitions: VsDataDefinitions, unit: string, models: Counts, selections: Selections) {
  const kinds = new Map<string, Bag>()
  const into = (kind: string) => kinds.get(kind) ?? kinds.set(kind, new Map()).get(kind)!
  const kindOf = (model: string | undefined) => (model ? same(definitions.get('model', model)?.name ?? model) : '')
  for (const model of definitions.modelsOf(unit))
    for (const [id, n] of Object.entries(model.data.wargear)) leaves(definitions, id, n * (models[model.id] ?? 0), into(kindOf(model.id)))
  for (const [id, n] of Object.entries(definitions.get('unit', unit)?.data.wargear ?? {})) leaves(definitions, id, n, into(''))
  for (const [optionId, chosen] of Object.entries(selections)) {
    const option = definitions.get('roster-option', optionId)
    const bag = into(kindOf(option?.data.carrier))
    for (const [choice, n] of Object.entries(chosen)) {
      leaves(definitions, choice, n, bag)
      for (const [id, m] of Object.entries(option?.data.replaces ?? {})) leaves(definitions, id, -m * n, bag)
    }
  }
  return kinds
}

/** What each kind of model carries (`vsByKind`), in one string that is equal exactly where two answers arm the models alike. */
export const armedAs = (kinds: ReadonlyMap<string, Bag>) =>
  JSON.stringify(
    [...kinds]
      .map(([kind, bag]) => [kind, [...bag].toSorted(([a], [b]) => byId(a, b))] as const)
      .filter(([, bag]) => bag.length)
      .toSorted(([a], [b]) => byId(a, b)),
  )

/**
 * Of equally few valid selections, the first in `sorted` order where each arms every kind of model alike, so which is
 * taken changes nothing the unit fields; undefined where two arm a kind differently.
 */
export function alikeFirst(
  definitions: VsDataDefinitions,
  unit: string,
  models: Counts,
  defaults: Selections,
  candidates: readonly Selections[],
) {
  const armed = (selections: Selections) => armedAs(vsByKind(definitions, unit, models, joined(defaults, selections)))
  const first = candidates[0] && armed(candidates[0])
  return first !== undefined && candidates.every((selections) => armed(selections) === first)
    ? candidates.toSorted((a, b) => byId(sorted(a), sorted(b)))[0]
    : undefined
}

/** Each selection the unit can make, or take back from its defaults, in option, wargear and direction order. */
export function movesOf(definitions: VsDataDefinitions, unit: string, defaults: Selections): Move[] {
  const changeOf = (optionId: string, choice: string, sign: number) => {
    const change: Bag = new Map()
    leaves(definitions, choice, sign, change)
    for (const [id, n] of Object.entries(definitions.get('roster-option', optionId)?.data.replaces ?? {}))
      leaves(definitions, id, -sign * n, change)
    return change
  }
  return [
    ...definitions
      .optionsOf(unit)
      .flatMap((option) => option.data.choices.map((choice) => ({ option: option.id, choice, sign: 1, most: Infinity }))),
    ...Object.entries(defaults).flatMap(([option, chosen]) =>
      Object.entries(chosen).flatMap(([choice, n]) => (n > 0 ? [{ option, choice, sign: -1, most: n }] : [])),
    ),
  ]
    .toSorted((a, b) => byId(a.option, b.option) || byId(a.choice, b.choice) || b.sign - a.sign)
    .map((move) => ({ ...move, change: changeOf(move.option, move.choice, move.sign) }))
    .filter(({ change }) => change.size)
}

/**
 * The fewest selections giving `target`, solved for each part of the wargear no selection connects to another, as `solve`
 * gives them for each part.
 */
export function partsOf(all: readonly Move[], target: ReadonlyMap<string, number>) {
  let moves = all
  // A move that changes an item the target leaves alone, or the other way, needs another move to undo it.
  for (let before = -1; before !== moves.length;) {
    before = moves.length
    const kept = moves
    moves = kept.filter(({ change }) =>
      [...change].every(
        ([key, n]) =>
          Math.sign(target.get(key) ?? 0) === Math.sign(n) || kept.some((other) => Math.sign(other.change.get(key) ?? 0) === -Math.sign(n)),
      ),
    )
  }
  const parent = new Map<string, string>()
  const root = (item: string): string => {
    const up = parent.get(item) ?? item
    if (up === item) return item
    const top = root(up)
    parent.set(item, top)
    return top
  }
  for (const item of target.keys()) parent.set(item, item)
  for (const { change } of moves) {
    const [first, ...rest] = [...change.keys()]
    for (const item of [first!, ...rest]) if (!parent.has(item)) parent.set(item, item)
    for (const item of rest) parent.set(root(item), root(first!))
  }
  const parts = [...new Set([...target.keys()].map(root))].toSorted(byId).map((top) => ({
    target: new Map([...target].filter(([item]) => root(item) === top)),
    moves: moves.filter(({ change }) => root([...change.keys()][0]!) === top),
  }))
  return parts.map(({ target: wanted, moves: own }) => solve(own, wanted))
}

/**
 * Every equally few multiset of `moves` giving `target`, by size from the fewest, up to two sizes, and whether `KEPT`
 * cut a size short. No sizes where some item no move changes the way it needs, so none ever can; null where the steps
 * or `MOST` run out first.
 */
export function solve(moves: readonly Move[], target: ReadonlyMap<string, number>) {
  const reach = (from: number, sign: number) => {
    const most = new Map<string, number>()
    for (const { change } of moves.slice(from))
      for (const [key, n] of change) if (Math.sign(n) === sign) most.set(key, Math.max(most.get(key) ?? 0, Math.abs(n)))
    return most
  }
  const gains = moves.map((_, at) => reach(at, 1))
  const losses = moves.map((_, at) => reach(at, -1))
  if ([...target].some(([key, n]) => !((n > 0 ? gains[0] : losses[0])?.has(key) ?? false))) return { levels: [], cut: false }
  let steps = STEPS
  let cut = false
  const found: Selections[][] = []
  for (let size = 1; size <= MOST && found.length < 2; size++) {
    const level: Selections[] = []
    const walk = (at: number, rest: Bag, left: number, counts: number[]) => {
      if (steps-- < 0) return
      if (level.length >= KEPT) {
        cut = true
        return
      }
      if (!rest.size) {
        if (left) return
        const selections: Selections = {}
        counts.forEach((n, index) => {
          if (!n) return
          const { option, choice, sign } = moves[index]!
          ;(selections[option] ??= {})[choice] = (selections[option]?.[choice] ?? 0) + sign * n
        })
        level.push(selections)
        return
      }
      if (at === moves.length || !left) return
      for (const [key, n] of rest) if (Math.abs(n) > left * ((n > 0 ? gains[at] : losses[at])!.get(key) ?? 0)) return
      const move = moves[at]!
      for (let n = Math.min(left, move.most); n >= 0; n--) {
        const next = new Map(rest)
        for (const [key, m] of move.change) add(next, key, -m * n)
        walk(at + 1, next, left - n, [...counts, n])
      }
    }
    walk(0, new Map(target), size, [])
    if (steps < 0) return null
    if (level.length || found.length) found.push(level)
  }
  return found.length ? { levels: found, cut } : null
}
