import type { gameReferences } from '../../functions'
import { routeSlug } from '../../../core/slug'
import { uniqueBy } from '../../../core/collections'

type GameReferences = Awaited<ReturnType<typeof gameReferences>> | undefined

/** Read the instance’s shared mission deck once for both display and scoring, rather than fetching a copy per army. */
export const secondaryCards = (references: GameReferences) => references?.secondaries ?? []

/**
 * The primaries, gathered from the packs that print them.
 *
 * A mission carries its own card, and the same card can be printed by more than one
 * pack, so they are collected by key rather than concatenated.
 */
export function primaryCards(references: GameReferences) {
  const cards = [
    ...(references?.packs ?? []).flatMap((pack) => pack.missions.flatMap((mission) => (mission.card ? [mission.card] : []))),
    // A pack that gives its primaries by Detachment, as Combat Patrol, prints its own, which a side picks.
    ...(references?.detachmentPacks ?? []).flatMap((pack) => pack.primaries),
  ]
  return uniqueBy(cards, (card) => card.key)
}

export function missionCardsByKey(references: GameReferences) {
  const found = new Map<string, ReturnType<typeof primaryCards>[number]>()
  for (const card of [...primaryCards(references), ...secondaryCards(references)]) {
    if (!found.has(card.key)) found.set(card.key, card)
  }
  const secondaries = secondaryCards(references)
  for (const card of secondaries) {
    const slug = routeSlug(card.name)
    if (!found.has(slug) && secondaries.filter((candidate) => routeSlug(candidate.name) === slug).length === 1) found.set(slug, card)
  }
  return found
}
