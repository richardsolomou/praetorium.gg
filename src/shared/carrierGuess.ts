import type { Counts, VsDataDefinitions } from '../core/vsDataConstruction'
import { same } from './vsDataModelNames'
import { armedAs, type Bag, byId, type Selections, sorted } from './vsDataSolver'
import { leaves } from './wargearSpellings'

/**
 * Units reviewed one by one whose one unit-level item BSData records on no model, which VS Data lets more than one kind
 * of model carry, and the kind a translation places it on where a list or saved pick doesn't say: the leader fixed at one
 * or the trooper kind fielding the most models, as most players arm each unit in the official app's exports.
 */
const GUESSED_CARRIERS: Readonly<Record<string, 'leader' | 'trooper'>> = {
  'world-eaters.khorne-berzerkers': 'trooper',
  'space-marines.infiltrator-squad': 'trooper',
  'chaos-space-marines.legionaries': 'leader',
  'chaos-space-marines.chosen': 'leader',
  'chaos-space-marines.chaos-bikers': 'leader',
}

/**
 * Of tied answers (`kept`, with what each puts on each kind of model in `each`) that differ only in which kind carries
 * one item no model holds in `held`, the one placing it on the unit's reviewed carrier, with the guess to record; answers
 * placing it there that arm every kind alike besides count as one. Undefined for a unit not reviewed, where the answers
 * differ otherwise, or where none, or several armed apart, place it there.
 */
export function carrierGuess(
  definitions: VsDataDefinitions,
  unit: string,
  models: Counts,
  kept: readonly Selections[],
  each: readonly ReadonlyMap<string, Bag>[],
  held: ReadonlyMap<string, Bag>,
) {
  const role = GUESSED_CARRIERS[unit]
  if (!role) return undefined
  const count = (kinds: ReadonlyMap<string, Bag>, kind: string, item: string) => kinds.get(kind)?.get(item) ?? 0
  const disputed = new Set(
    each.flatMap((kinds) =>
      [...kinds].flatMap(([kind, bag]) =>
        [...bag.keys()].filter((item) => new Set(each.map((other) => count(other, kind, item))).size > 1),
      ),
    ),
  )
  const [item] = disputed
  if (disputed.size !== 1 || [...held].some(([kind, bag]) => kind && bag.has(item!))) return undefined
  if (!each.every((kinds) => [...kinds.values()].reduce((sum, bag) => sum + (bag.get(item!) ?? 0), 0) === 1)) return undefined
  const total = Object.values(models).reduce((sum, n) => sum + n, 0)
  const leads = (model: ReturnType<VsDataDefinitions['modelsOf']>[number]) =>
    (model.data.bySize?.find((row) => row.size === total) ?? model.data).max === 1
  const [carrier, next] = definitions
    .modelsOf(unit)
    .filter((model) => (models[model.id] ?? 0) > 0 && leads(model) === (role === 'leader'))
    .toSorted((a, b) => (models[b.id] ?? 0) - (models[a.id] ?? 0))
  if (!carrier || (next && (models[next.id] ?? 0) === (models[carrier.id] ?? 0))) return undefined
  // Answers placing it there that arm every kind of model alike besides, as a leader's two weapon slots swapped, count as
  // one: the first in selection order, as `alikeFirst` takes.
  const on = kept
    .flatMap((selections, at) => (count(each[at]!, same(carrier.name), item!) === 1 ? [{ selections, armed: armedAs(each[at]!) }] : []))
    .toSorted((a, b) => byId(sorted(a.selections), sorted(b.selections)))
  if (!on[0] || on.some(({ armed }) => armed !== on[0]!.armed)) return undefined
  const { selections } = on[0]
  const choice = Object.entries(selections).flatMap(([option, chosen]) =>
    definitions.get('roster-option', option)?.data.carrier === carrier.id
      ? Object.keys(chosen).filter((id) => {
          const into: Bag = new Map()
          leaves(definitions, id, 1, into)
          return into.has(item!)
        })
      : [],
  )
  return choice.length === 1 ? { selections, guessed: { item: choice[0]!, kind: carrier.id } } : undefined
}
