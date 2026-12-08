import { same, words } from '../../src/shared/vsDataModelNames'

type Counts = Record<string, number>
type Selections = Record<string, Counts>
/** The VS Data selections one set of models named alike reads a key as, or null where they read none. */
export type NamedRead = { models: readonly string[]; read: Selections | null }

/** A problem VS Data's checker raises for an option taken by some of its carriers and not all, or with mixed choices. */
export const isUneven = (problem: string) => problem.startsWith('option-uniform:')

const bagKey = (bag: ReadonlyMap<string, number>) =>
  JSON.stringify([...bag].filter(([, n]) => n !== 0).toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))

/**
 * One place's share of selections a whole divided group stands for, as three Allarus Custodians' three axes are one axe
 * each: every count divided by the group's places, or null where one doesn't divide evenly.
 */
export function evenShare(selections: Readonly<Record<string, Readonly<Counts>>>, places: number) {
  const share: Selections = {}
  for (const [option, chosen] of Object.entries(selections))
    for (const [wargear, n] of Object.entries(chosen)) {
      if (n % places) return null
      ;(share[option] ??= {})[wargear] = n / places
    }
  return share
}

/**
 * Of models a BSData name ties under different names, those sharing the most of its words, as Deathwatch Veteran w/
 * stalker bolt rifle shares five with Deathwatch Veteran with Stalker Bolt Rifle, Bolt Pistol and Knives and Fists and
 * one with Gravis Veteran. Undefined where the tied models are named alike or the most still don't narrow them.
 */
export function mostSharedWords(models: readonly { id: string; name: string }[], name: string, tied: readonly string[]) {
  const nameOf = (id: string) => models.find((model) => model.id === id)?.name ?? id
  if (new Set(tied.map((id) => same(nameOf(id)))).size < 2) return undefined
  const wanted = words(name)
  const shared = (id: string) => [...words(nameOf(id))].filter((word) => wanted.has(word)).length
  const most = Math.max(...tied.map(shared))
  const narrowed = tied.filter((id) => shared(id) === most)
  return narrowed.length < tied.length ? narrowed : undefined
}

/**
 * The read of a key where only one set of models can read it at all and that set is among `named`, the models the
 * catalogue points to: the key is theirs. Null where none reads it, or where several do, since then which model carries
 * a choice the whole squad can take is a guess, however the catalogue names it.
 */
export function soleRead(reads: readonly NamedRead[], named: readonly string[]) {
  const readers = reads.filter(({ read }) => read)
  return readers.length === 1 && readers[0]!.models.every((id) => named.includes(id)) ? readers[0]!.read : null
}

/**
 * The read of a key one of `claims`, each the models the catalogue points to, holds alone, as `soleRead` says, tried in
 * order. Null where the key's group is collective, since that belongs to the whole unit wherever it hangs and whichever
 * model the catalogue names.
 */
export function claimedRead(reads: readonly NamedRead[], claims: readonly (readonly string[] | undefined)[], collective: boolean) {
  if (collective) return null
  for (const named of claims) {
    const read = named ? soleRead(reads, named) : null
    if (read) return read
  }
  return null
}

/**
 * Whether VS Data can check a divided group's option held whole at `total` models: a size the unit declares, not merely
 * one its model counts reach, as a unit of 2 or 4 has no 3, and the option fits every place (`room`) of the group.
 */
export const uniformReadable = (declared: readonly number[], total: number, most: number, room: number) =>
  declared.includes(total) && most >= room

/**
 * One place's share of a divided group whose option VS Data takes only uniformly, as an Allarus Custodian's axe: the
 * selections for the whole group holding it shared among its places. Null, without reading anything, where VS Data can't
 * field the size (`readable`); else null unless the share changes exactly what one place's choice does (`oneDelta`) and
 * VS Data refuses the share alone for its unevenness and nothing else.
 */
export function uniformShareOf(found: {
  readable: boolean
  places: number
  oneDelta: ReadonlyMap<string, number>
  whole: () => Selections | null
  changeOf: (selections: Selections) => ReadonlyMap<string, number>
  refusals: (selections: Selections) => readonly string[]
}) {
  if (!found.readable || found.places < 2) return null
  const whole = found.whole()
  const share = whole && evenShare(whole, found.places)
  if (!share || bagKey(found.changeOf(share)) !== bagKey(found.oneDelta)) return null
  const refused = found.refusals(share)
  return refused.length && refused.every(isUneven) ? share : null
}

type Group = { key: string; chosen: string; options: readonly { id: string; count: number }[] }

/**
 * Whether a divided group only other sizes field, holding something as it is fielded, can still be read key by key: the
 * reader counts it from the unit's first fielding, which holds none of it, so it adds a key for every place. That reads
 * true only where the group is full (`room`) of the option it names as ordinary, which maps to nothing, each other key
 * giving up one of those places for its own, as a ten-model Decimus Kill Team's Gravis Veterans' heavy bolters are.
 */
export function readsFromNone(group: Group, room: number, firstFielding: { choices: readonly { key: string }[] }) {
  const held = group.options.reduce((sum, { count }) => sum + count, 0)
  return (
    !firstFielding.choices.some(({ key }) => key === group.key) &&
    held >= room &&
    group.options.every(({ id, count }) => !count || id === group.chosen)
  )
}
