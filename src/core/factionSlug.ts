import { routeSlug } from './slug'

type NamedFaction = { id: string; slug: string; displayName: string; isDefault?: boolean }

/** Addresses name a faction by its name's slug; its index slug or ID, as older links hold, names it too. */
export const factionNamed = <T extends NamedFaction>(factions: readonly T[], named: string): T | undefined =>
  factions.find((faction) => faction.slug === named || faction.id === named) ??
  factions.find((faction) => faction.isDefault !== false && routeSlug(faction.displayName) === named)
