import type { PreviewFaction } from '../contracts/linkPreview'
import { factionColour } from '../core/factionColours'
import { routeSlug } from '../core/slug'
import { app } from './app'

/**
 * How a preview card draws a faction: the colour its mark wears in the interface, and its icon from the rules the
 * instance serves now. `slug` is whatever id the faction goes by, which the colour table reads by its family.
 */
export async function previewFactions() {
  const icons = (await app().rulesFor())?.factionIcons
  return (faction: { slug: string; displayName: string }): PreviewFaction => ({
    colour: factionColour(faction.slug, faction.displayName),
    icon: icons?.get(routeSlug(faction.displayName)) ?? null,
  })
}
