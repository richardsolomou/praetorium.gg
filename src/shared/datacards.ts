import { canonicalDetachmentName } from '../core/detachmentName'
import { routeSlug } from '../core/slug'
import { cardName } from './cardName'
import { catalogueFactionName } from './factionNames'

export const descriptionKey = (detachment: string, name: string) => `${routeSlug(canonicalDetachmentName(detachment))}|${cardName(name)}`
/** The source's own faction name and the catalogue name already declared for it. */
export const datacardsFactionKeys = (name: string) => new Set([routeSlug(name), routeSlug(catalogueFactionName(name))])
