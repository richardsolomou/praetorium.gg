import type { Stratagem } from '../core/battle'
import { canonicalDetachmentName } from '../core/detachmentName'
import { routeSlug } from '../core/slug'
import { joinKey } from '../core/text'
import { cardOf, type VsStratagemCard } from '../shared/stratagemCard'
import type { VsDataDetachment, VsDataStratagem } from '../shared/vsData'

/**
 * The Stratagems of a VS Data release: each Detachment's by its name's slug, each by its ID, the core ones every army
 * has, and what each Detachment's build prints where the release lists it.
 */
export function vsDataStratagems(stratagems: readonly VsDataStratagem[], detachments: readonly VsDataDetachment[] = []) {
  const byDetachment = new Map<string, VsStratagemCard[]>()
  const byId = new Map<string, VsStratagemCard>()
  const byName = new Map<string, VsStratagemCard[]>()
  const core: VsStratagemCard[] = []
  for (const stratagem of stratagems) {
    const card = cardOf(stratagem)
    byId.set(stratagem.id, card)
    byName.set(joinKey(stratagem.name), [...(byName.get(joinKey(stratagem.name)) ?? []), card])
    if (stratagem.detachment === null) core.push(card)
    else {
      const slug = slugOf(stratagem.detachment)
      byDetachment.set(slug, [...(byDetachment.get(slug) ?? []), card])
    }
  }
  const listings = new Map(detachments.map((detachment) => [slugOf(detachment.name), detachment]))
  return {
    inDetachment: (name: string) => byDetachment.get(slugOf(name)) ?? [],
    byId: (id: string) => byId.get(id),
    /** Every card of this name, whichever Detachment files it. */
    named: (name: string) => byName.get(joinKey(name)) ?? [],
    listing: (name: string) => listings.get(slugOf(name)),
    core,
  }
}

/**
 * The Detachment Stratagems the releases type that no Detachment's pool files (`filed`), by VS Data ID, each as the first
 * release types it: the rules version's own, then the base's. A Detachment's VS Data record can list a card Game
 * Datacards files under no Detachment, and a battle plays it by these.
 */
export function unfiledStratagems(releases: readonly (readonly VsDataStratagem[])[], filed: ReadonlySet<string>) {
  const unfiled = new Map<string, Stratagem>()
  for (const stratagems of releases)
    for (const stratagem of stratagems) {
      if (stratagem.detachment === null || filed.has(stratagem.id) || unfiled.has(stratagem.id)) continue
      const { type: _type, ...card } = cardOf(stratagem)
      unfiled.set(stratagem.id, card)
    }
  return unfiled
}

const slugOf = (name: string) => routeSlug(canonicalDetachmentName(name))
