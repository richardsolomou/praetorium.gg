import { routeSlug } from './slug'

export type ReferenceFaction = {
  id: string
  displayName: string
  edition?: { id: string; slug?: string; name?: string } | null
  isDefault?: boolean
}

/** Faction pages show the base rules only, so one address by the name's slug serves every rules version. */
export function factionReferenceHref(faction: Pick<ReferenceFaction, 'displayName'>, suffix = '') {
  return `/factions/${routeSlug(faction.displayName)}${suffix}`
}

export const factionArmyRuleAnchor = (name: string) => `army-rule-${routeSlug(name)}`

/**
 * For pages once served under `/factions/<id>/rules/<version>`; matches `rules` in any case, as the router does, or a
 * capitalised address would redirect to itself.
 */
export function versionlessFactionPath(pathname: string) {
  const path = pathname.replace(/^(\/factions\/[^/]+)\/rules(?:\/[^/]*)?/i, '$1')
  return path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path
}
