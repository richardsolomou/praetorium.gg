import { same, words } from '../../src/shared/vsDataModelNames'

type Counts = Record<string, number>

/**
 * One place's share of selections a whole divided group stands for, as three Allarus Custodians' three axes are one axe
 * each: every count divided by the group's places, or null where one doesn't divide evenly.
 */
export function evenShare(selections: Readonly<Record<string, Readonly<Counts>>>, places: number) {
  const share: Record<string, Counts> = {}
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
