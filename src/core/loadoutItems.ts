/**
 * The key a loadout item is compared by, so a card's printed name and VS Data's meet whatever their case, punctuation,
 * spacing, a leading count or article, or a final plural: "2 Anvillus defence batteries" and "Anvillus Defence Battery"
 * are one item. Nothing else is read as the same.
 */
export function loadoutItemKey(name: string): string {
  const bare = name
    .toLowerCase()
    .replace(/^\s*(?:\d+\s*(?:×|x)?\s+)?(?:an?\s+|the\s+)?/, '')
    .replace(/[^a-z0-9]+/g, '')
  return bare.endsWith('ies') ? `${bare.slice(0, -3)}y` : bare.endsWith('s') ? bare.slice(0, -1) : bare
}

/**
 * The items a printed loadout says its models are equipped with, by `loadoutItemKey`: every "equipped with:" list in it,
 * split on its semicolons and the commas outside brackets, as "**Every model is equipped with:** bolt pistol; boltgun."
 * reads, and none for one equipped with nothing. Null where it holds no such list, so its words could not be read.
 */
export function loadoutItemsIn(text: string): string[] | null {
  const lists = [...text.replace(/\*\*/g, '').matchAll(/equipped with:?\s*([^.\n]*)/gi)]
  if (!lists.length) return null
  const items = lists.flatMap((list) => list[1]!.split(/;|,(?![^(]*\))/).map(loadoutItemKey))
  return [...new Set(items.filter((item) => item && item !== 'nothing'))]
}
