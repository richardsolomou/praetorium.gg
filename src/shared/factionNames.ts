import rawBookNames from '../../catalogue/legacy-ids/book-names.json' with { type: 'json' }
import { routeSlug } from '../core/slug'
import type { LoadedCatalogue } from './catalogueIndex'

const editionlessCatalogueName = (name: string) => name.replace(/ \(11e\)$/, '')

/** Passes over a trailing "Library". */
export function catalogueLeafName(catalogueName: string) {
  const parts = catalogueName.split(' - ')
  const last = parts.at(-1)
  return last?.toLowerCase() === 'library' ? parts.at(-2) : last
}

/**
 * A book's grand alliance, except that the Space Marines and their chapters, a dozen books, get
 * their own heading so the rest of the Imperium isn't lost among them.
 */
export function factionShelfName(catalogueName: string) {
  const parts = catalogueName.split(' - ')
  return parts.includes('Adeptus Astartes') ? 'Space Marines' : parts[0] || 'Other'
}

/** A to Z, the book the heading is named for first, as Space Marines before its chapters. */
export const byShelfOrder = (shelf: string) => (left: string, right: string) =>
  Number(right === shelf) - Number(left === shelf) || left.localeCompare(right)

export function factionDisplayName(catalogueName: string, names?: ReadonlyMap<string, string>) {
  const leaf = catalogueLeafName(catalogueName)
  if (!leaf) return catalogueName
  const name = editionlessCatalogueName(leaf)
  return names?.get(routeSlug(name)) ?? name
}

/** As "Imperium - Adeptus Astartes - Space Marines". */
export const bookNameIn = (loaded: Pick<LoadedCatalogue, 'factions'>, catalogueId: string) =>
  loaded.factions.find((book) => book.id === catalogueId)?.name

const frozenBookNames: Readonly<Record<string, readonly string[]>> = rawBookNames.names

/**
 * Under a rules version's own ID where that version named it apart; it names a library or the game
 * system too, which hold no datasheets.
 */
export const frozenBookName = (catalogueId: string) =>
  (frozenBookNames[catalogueId] ?? frozenBookNames[catalogueId.slice(catalogueId.indexOf('~') + 1)])?.at(-1)

/** None without a VS Data release. */
export function vsFactionOf(loaded: Pick<LoadedCatalogue, 'vsPoints'>, catalogueId: string): { id: string; name: string } | null {
  const id = loaded.vsPoints?.books[catalogueId.slice(catalogueId.indexOf('~') + 1)]
  const name = id ? loaded.vsPoints?.factions[id]?.name : undefined
  return id && name ? { id, name } : null
}

/**
 * As "Asuryani" or "Legiones Daemonica"; a current rules version's book comes first, as several
 * books can play one VS Data faction.
 */
export function factionByVsName<T extends { vsFaction?: { id: string; name: string } | null; isDefault?: boolean }>(
  named: string,
  factions: readonly T[],
): T | undefined {
  const key = routeSlug(named)
  const playing = factions.filter(({ vsFaction }) => vsFaction && (vsFaction.id === key || routeSlug(vsFaction.name) === key))
  return playing.find((faction) => faction.isDefault !== false) ?? playing[0]
}

type NamedFaction = { displayName: string; vsFaction?: { id: string; name: string } | null; isDefault?: boolean }

/**
 * An agent may name an army by its slug or its VS Data faction keyword, as "Asuryani" for
 * `aeldari`; anything else stays as given.
 */
export function factionSlugOf(named: string, factions: readonly NamedFaction[]) {
  if (factions.some((faction) => routeSlug(faction.displayName) === named)) return named
  const playing = factionByVsName(named, factions)
  return playing ? routeSlug(playing.displayName) : named
}

type Facet = { in: string[]; out: string[] }
const facetSlugs = (facet: Facet, factions: readonly NamedFaction[]): Facet => ({
  ...facet,
  in: facet.in.map((named) => factionSlugOf(named, factions)),
  out: facet.out.map((named) => factionSlugOf(named, factions)),
})

export const withFactionSlugs = <T extends { faction?: Facet; against?: Facet }>(filter: T, factions: readonly NamedFaction[]): T => ({
  ...filter,
  ...(filter.faction ? { faction: facetSlugs(filter.faction, factions) } : {}),
  ...(filter.against ? { against: facetSlugs(filter.against, factions) } : {}),
})

/**
 * A `Faction:` keyword, a Game Datacards file and the Adeptus Astartes book all name the Space
 * Marines, and one table says so.
 */
const CATALOGUE_FACTION_NAMES = new Map([
  ['adeptus astartes', 'Space Marines'],
  ['heretic astartes', 'Chaos Space Marines'],
  ['asuryani', 'Aeldari'],
  ['harlequins', 'Aeldari'],
  ['legiones daemonica', 'Chaos Daemons'],
  ['imperial agents', 'Agents of the Imperium'],
])

export const catalogueFactionName = (name: string) => CATALOGUE_FACTION_NAMES.get(name.trim().toLowerCase()) ?? name
