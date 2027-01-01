import { plainSlug, routeSlug } from './slug'

/** Names one source gives a detachment that another spells differently, each with the name the rest use. */
const ALIASES: readonly (readonly [alias: string, canonical: string])[] = [
  // BSData Library - Tyranids.json@b8667d4 names 0a59-1d64-257c-04fb in the singular; Game Datacards 11th/gdc/gsc.json@ebcd0cb in the plural.
  ['Brood Brother Auxilia', 'Brood Brothers Auxilia'],
  // BSData Imperium - Adeptus Mechanicus.json names ce65-6b89-4a0e-4f3b as one word; VS Data's adeptus-mechanicus.haloscreed-battle-clade as two.
  ['Haloscreed Battleclade', 'Haloscreed Battle Clade'],
  // BSData Imperium - Space Marines.json@b8667d4 marks 5eb6-4ed2-6aca-c7f1 unfinished, as lists exported then still do; Game Datacards, MFM and later BSData omit the suffix.
  ['Deathwatch Support (ITS NOT READY)', 'Deathwatch Support'],
  // 40k.app's list builder, as of 1 November 2026, puts a comma after the Ordo in these three.
  ['Ordo Hereticus, Purgation Force', 'Ordo Hereticus Purgation Force'],
  ['Ordo Malleus, Daemon Hunters', 'Ordo Malleus Daemon Hunters'],
  ['Ordo Xenos, Alien Hunters', 'Ordo Xenos Alien Hunters'],
]

export function canonicalDetachmentName(name: string) {
  const slug = routeSlug(name)
  return ALIASES.find(([alias]) => routeSlug(alias) === slug)?.[1] ?? name
}

/** So a list exported under another spelling still finds it. */
export function detachmentNameVariants(name: string) {
  const canonical = canonicalDetachmentName(name)
  const aliases = ALIASES.filter(([, target]) => routeSlug(target) === routeSlug(canonical)).map(([alias]) => alias)
  return [...new Set([name, canonical, ...aliases])]
}

/** An alias answers too, so an address under another source's spelling, as `brood-brother-auxilia`, still finds the page. */
export const answersToDetachmentSlug = (slug: string, requested: string) =>
  slug === requested || routeSlug(canonicalDetachmentName(slug)) === routeSlug(canonicalDetachmentName(requested))

/**
 * The Detachment an address names: by its slug, an alias's, or else the plain spelling of its name, as `delve-assault-shift`
 * for `d-lve-assault-shift`, where only one has it.
 */
export function detachmentBySlug<T extends { slug: string; name?: string }>(detachments: readonly T[], slug: string) {
  const found = detachments.find((one) => one.slug === slug) ?? detachments.find((one) => answersToDetachmentSlug(one.slug, slug))
  if (found) return found
  const plain = detachments.filter((one) => one.name !== undefined && plainSlug(one.name) === slug)
  return new Set(plain.map((one) => one.slug)).size === 1 ? plain[0] : undefined
}

type ListedDetachment = { slug: string; name?: string; referenceRoute?: { catalogueId: string; slug: string } | null }

/**
 * The page a faction's address of a Detachment opens, as the faction lists it, or another faction's that publishes it,
 * as a successor chapter's of its codex's; undefined when the faction lists none by that slug.
 */
export function listedDetachmentPage(faction: { slug: string; detachments: readonly ListedDetachment[] }, slug: string) {
  const listed = detachmentBySlug(faction.detachments, slug)
  return listed && (listed.referenceRoute ?? { catalogueId: faction.slug, slug: listed.slug })
}
