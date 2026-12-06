import type { PreviewFaction } from '../contracts/linkPreview'
import { factionColour } from '../core/factionColours'
import { routeSlug } from '../core/slug'
import { app } from './app'

/** A faction as a preview card draws it: the colour its mark wears in the interface, and its icon where the instance has one. */
export async function previewFaction(faction: { slug: string; displayName: string }): Promise<PreviewFaction> {
  return { colour: factionColour(faction.slug, faction.displayName), icon: await app().factionIconFor(routeSlug(faction.displayName)) }
}
