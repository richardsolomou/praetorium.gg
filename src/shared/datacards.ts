import { canonicalDetachmentName } from '../core/detachmentName'
import { routeSlug } from '../core/slug'
import { cardName } from './cardName'
import { catalogueFactionName } from './factionNames'
export type ConstructionDetachment = {
  name: string
  faction: string
  points: number | null
  pointOverrides: ReadonlyMap<string, number | null>
  dispositions: string[]
  globallyValid: boolean
}
/** A card names its detachment and itself. */
export const descriptionKey = (detachment: string, name: string) => `${routeSlug(canonicalDetachmentName(detachment))}|${cardName(name)}`
/** The source's own faction name and the catalogue name already declared for it. */
export const datacardsFactionKeys = (name: string) => new Set([routeSlug(name), routeSlug(catalogueFactionName(name))])
