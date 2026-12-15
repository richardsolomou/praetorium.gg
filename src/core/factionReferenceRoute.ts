import { routeSlug } from './slug'

export type ReferenceFaction = {
  id: string
  displayName: string
  edition?: { id: string; slug?: string; name?: string } | null
  isDefault?: boolean
}

/**
 * Faction reference pages show the base rules only, at one address per faction that no rules update moves. A faction of
 * any rules version, read by any of its IDs, is reached by its name's slug.
 */
export function factionReferenceHref(faction: Pick<ReferenceFaction, 'displayName'>, suffix = '') {
  return `/factions/${routeSlug(faction.displayName)}${suffix}`
}

/** Where an army rule is on its faction's reference page, which reference search results link to. */
export const factionArmyRuleAnchor = (name: string) => `army-rule-${routeSlug(name)}`

/**
 * The version-free address of a page once served under `/factions/<id>/rules/<version>`, so the version is dropped
 * whatever it names: the base, a retired version, or one that never existed. The router matches `rules` in any case, so
 * this does too, or a capitalised address would redirect to itself.
 */
export function versionlessFactionPath(pathname: string) {
  const path = pathname.replace(/^(\/factions\/[^/]+)\/rules(?:\/[^/]*)?/i, '$1')
  return path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path
}
