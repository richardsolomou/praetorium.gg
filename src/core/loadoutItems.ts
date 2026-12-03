/** An item a printed loadout lists: its label (`loadoutLabel`), and the count the card prints for it where above one. */
export type LoadoutItem = { item: string; count?: number }

/**
 * The label a loadout item is compared by: its name without case, punctuation, spacing or a leading count or article,
 * so "1 The Executioner’s Axe" and "Executioner's Axe" are one item. A plural stays a different label.
 */
export const loadoutLabel = (name: string) =>
  name
    .toLowerCase()
    .replace(/^\s*(?:\d+\s*(?:×|x)?\s+)?(?:an?\s+|the\s+)?/, '')
    .replace(/[^a-z0-9]+/g, '')

/**
 * The items (`LoadoutItem`) a printed loadout says its models are equipped with: every "equipped with:"
 * list in it, read to its closing full stop and split on its semicolons and the commas outside brackets; none for one
 * equipped with "nothing". Null where any list does not read whole to its full stop, or the card's end, as one sentence:
 * one with no items, or broken across a line anywhere but after a separator, so a reader keeps the card's words
 * rather than trust part of a list.
 */
export function loadoutItemsIn(text: string): LoadoutItem[] | null {
  const plain = text.replace(/\*\*/g, '')
  const heads = [...plain.matchAll(/equipped with:?/gi)]
  if (!heads.length) return null
  const items: LoadoutItem[] = []
  for (const head of heads) {
    const rest = plain.slice(head.index + head[0].length).trimStart()
    // A card's last list may end with its text, as many Custodes cards print one, which ends it as a full stop would.
    const lines = rest.slice(0, rest.search(/\.(?:\s|$)|$/)).split('\n')
    if (lines.some((line, at) => at < lines.length - 1 && !/[;,]\s*$/.test(line))) return null
    const list = lines.join(' ').trim()
    if (/^nothing$/i.test(list)) continue
    const parts = list.split(/;|,(?![^(]*\))/)
    if (!list || parts.some((part) => !loadoutLabel(part))) return null
    for (const part of parts) {
      const count = Number(/^\s*(\d+)/.exec(part)?.[1] ?? 1)
      items.push({ item: loadoutLabel(part), ...(count > 1 ? { count } : {}) })
    }
  }
  return items
}

/**
 * Whether VS Data's `held` items, each a name and its count, hold every item a card's loadout lists: each by its exact
 * label (`loadoutLabel`), or a counted item by the plural of an item VS Data gives the same count of, as the card's
 * "2 lascannons" for VS Data's 2 Lascannon. Anything else leaves the card's words standing.
 */
export function holdsLoadout(card: readonly LoadoutItem[], held: readonly (readonly [string, number])[]) {
  const labels = new Set(held.map(([name]) => loadoutLabel(name)))
  return card.every(
    ({ item, count }) =>
      labels.has(item) ||
      (count !== undefined &&
        held.some(([name, n]) => n === count && [`${loadoutLabel(name)}s`, `${loadoutLabel(name)}es`].includes(item))),
  )
}
