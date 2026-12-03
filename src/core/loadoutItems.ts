/** An item a printed loadout lists: its label (`loadoutLabel`), and whether the card counts more than one of it. */
export type LoadoutItem = { item: string; many?: true }

/**
 * The label a loadout item is compared by: its name without case, punctuation, spacing or a leading count or article,
 * so "1 The Executioner’s Axe" and "Executioner's Axe" are one item. A plural stays a different label.
 */
export const loadoutLabel = (name: string) =>
  name
    .toLowerCase()
    .replace(/^\s*(?:\d+\s*(?:×|x)?\s+)?(?:an?\s+|the\s+)?/, '')
    .replace(/[^a-z0-9]+/g, '')

/** A counted item's singular label, which a card writes in the plural for more than one: "2 heavy bolters". */
const singular = (label: string) => (label.endsWith('ies') ? `${label.slice(0, -3)}y` : label.endsWith('s') ? label.slice(0, -1) : label)

/**
 * The items a printed loadout says its models are equipped with: every "equipped with:" list in it, read to its closing
 * full stop across the line breaks that follow a separator, and split on its semicolons and the commas outside brackets;
 * none for one equipped with "nothing". Null where any list could not be read whole, as one with no items, so a reader
 * keeps the card's words rather than trust part of a list.
 */
export function loadoutItemsIn(text: string): LoadoutItem[] | null {
  const plain = text.replace(/\*\*/g, '')
  const heads = [...plain.matchAll(/equipped with:?/gi)]
  if (!heads.length) return null
  const items: LoadoutItem[] = []
  for (const head of heads) {
    const rest = plain.slice(head.index + head[0].length)
    const sentence = rest.slice(0, rest.search(/\.(?:\s|$)|$/))
    // A list runs on past a line break only where its line ends on a separator; any other break ends it.
    const lines = sentence.split('\n')
    const end = lines.findIndex((line, at) => at < lines.length - 1 && !/[;,]\s*$/.test(line))
    const list = (end < 0 ? lines : lines.slice(0, end + 1)).join(' ').trim()
    if (/^nothing$/i.test(list)) continue
    const parts = list.split(/;|,(?![^(]*\))/).map((part) => part.trim())
    if (!list || parts.some((part) => !loadoutLabel(part))) return null
    for (const part of parts)
      items.push({ item: loadoutLabel(part), ...(Number(/^\s*(\d+)/.exec(part)?.[1] ?? 1) > 1 ? { many: true as const } : {}) })
  }
  return items
}

/**
 * Whether items named `names` hold every item a card's loadout lists: each by its exact label, or a counted plural by its
 * singular, where that singular is no other item the card lists. Anything less leaves the card's words standing.
 */
export function holdsLoadout(card: readonly LoadoutItem[], names: readonly string[]) {
  const held = new Set(names.map(loadoutLabel))
  const listed = new Set(card.map(({ item }) => item))
  return card.every(({ item, many }) => held.has(item) || (many && !listed.has(singular(item)) && held.has(singular(item))))
}
