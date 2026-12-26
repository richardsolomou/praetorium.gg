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
  const detachmentCards = perArmy.flatMap((army) => {
    // An army fielding several names them together rather than guessing between them.
    const detachment = army.detachments.join(' · ') || undefined
    return army.stratagems.map((stratagem) => ({ ...stratagem, detachment }))
  })
  return uniqueBy([...detachmentCards, ...core], (stratagem) => stratagem.key).slice(0, STRATAGEMS_MAX)
}
