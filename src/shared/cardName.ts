import { routeSlug } from '../core/slug'

/** `(Aura)` and `(Upgrade)` are printed by some sources and not others. */
export const cardName = (name: string) => routeSlug(name).replaceAll(/-(?:aura|upgrade)(?=-|$)/g, '')
