import type { Stratagem } from './battleStratagems'
import { STRATAGEMS_MAX } from './battleStratagems'
import { uniqueBy } from './collections'

/**
 * A 2v1 or 2v2 side is one pool, so every ally's detachments count, not only the seat resources fold onto; keyed by
 * stratagem id, so allies sharing a detachment share its cards.
 */
export function sideStratagems(
  perArmy: readonly { detachments: readonly string[]; stratagems: readonly Stratagem[] }[],
  core: readonly Stratagem[],
): Stratagem[] {
  const pool = new Map<string, Stratagem>()
  for (const { detachments, stratagems } of perArmy) {
    // An army fielding several names them together rather than guessing between them.
    const detachment = labelOf(detachments)
    for (const stratagem of stratagems) {
      const pooled = pool.get(stratagem.key)
      if (!pooled) pool.set(stratagem.key, { ...stratagem, detachment })
      else if (detachment && pooled.detachment !== detachment)
        pool.set(stratagem.key, { ...pooled, sharedWith: [...new Set([...(pooled.sharedWith ?? []), detachment])] })
    }
  }
  return uniqueBy([...pool.values(), ...core], (stratagem) => stratagem.key).slice(0, STRATAGEMS_MAX)
}

const labelOf = (detachments: readonly string[]) => detachments.join(' · ') || undefined

/** Whether an army of these Detachments brought the card, a core card being everyone's. */
export function playsStratagem({ detachment, sharedWith }: Pick<Stratagem, 'detachment' | 'sharedWith'>, detachments: readonly string[]) {
  const own = labelOf(detachments)
  return detachment === undefined || detachment === own || (own !== undefined && Boolean(sharedWith?.includes(own)))
}
