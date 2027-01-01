import { z } from 'zod'
import { combatTargetAdmits } from './combatRules'

const reserveTargetSchema = z.object({
  allowed: z.array(z.array(z.string())),
  excluded: z.array(z.string()),
  count: z.int().positive().optional(),
  upTo: z.literal(true).optional(),
  atLeast: z.literal(true).optional(),
})

export const reserveSelectionSchema = z.object({
  /** One alternative must hold, with a different unit for each of its target places. */
  alternatives: z.array(z.array(reserveTargetSchema).min(1)).min(1),
  unengaged: z.literal(true).optional(),
  manual: z.literal(true).optional(),
})

export type ReserveSelection = z.infer<typeof reserveSelectionSchema>

type Candidate = { key: string; moves: boolean; keywords: readonly string[] }
type Slot = { keys: string[]; required: boolean }

/** Includes supporting targets that stay on the table, as a Titanic Knight does while its Armigers leave. */
export function reserveSelectionAllows(
  { alternatives }: ReserveSelection,
  candidates: readonly Candidate[],
  picked: readonly string[],
  complete: boolean,
) {
  const selected = new Set(picked)
  const available = complete ? candidates.filter(({ key, moves }) => !moves || selected.has(key)) : candidates
  return alternatives.some((targets) => {
    const slots: Slot[] = []
    for (const target of targets) {
      const { count, upTo, atLeast } = target
      const keys = available.filter(({ keywords }) => combatTargetAdmits(target, keywords)).map(({ key }) => key)
      const minimum = upTo ? 0 : (count ?? 0)
      if (keys.length < minimum) return false
      const maximum = Math.min(atLeast ? keys.length : (count ?? keys.length), keys.length)
      for (let at = 0; at < maximum; at++) slots.push({ keys, required: at < minimum })
    }
    return matchesSelection(slots, selected)
  })
}

function matchesSelection(slots: readonly Slot[], selected: ReadonlySet<string>) {
  const byUnit = new Map<string, Slot>()
  const fill = (slot: Slot, tried: Set<string>): boolean =>
    slot.keys.some((key) => {
      if (tried.has(key)) return false
      tried.add(key)
      const previous = byUnit.get(key)
      if (previous && !fill(previous, tried)) return false
      byUnit.set(key, slot)
      return true
    })
  if (!slots.every((slot) => !slot.required || fill(slot, new Set()))) return false

  // Keep the required places filled while making room for the player's picks. Unpicked units can give up their place.
  const bySlot = new Map([...byUnit].map(([key, slot]) => [slot, key]))
  const place = (key: string, tried: Set<Slot>): boolean =>
    slots.some((slot) => {
      if (tried.has(slot) || !slot.keys.includes(key)) return false
      tried.add(slot)
      const previous = bySlot.get(slot)
      if (previous && selected.has(previous) && !place(previous, tried)) return false
      bySlot.set(slot, key)
      return true
    })
  return [...selected].every((key) => [...bySlot.values()].includes(key) || place(key, new Set()))
}
