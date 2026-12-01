import { routeSlug } from '../core/slug'

/** A card's name as every source spells it: `(Aura)` and `(Upgrade)` are printed by some and not others. */
export const cardName = (name: string) => routeSlug(name).replaceAll(/-(?:aura|upgrade)(?=-|$)/g, '')
