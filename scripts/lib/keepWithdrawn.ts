type Entry = { choices: Record<string, unknown>; unmatched: string[] }

/**
 * An options entry with each key a reviewed change withdrew (`catalogue/legacy-ids/options-withdrawn.json`) kept
 * unmatched, though a fresh run maps it again; one the frozen map still holds mapped keeps its value.
 */
export function keepWithdrawn<T extends Entry>(entry: T, held: Entry | undefined, withdrawn: readonly string[]): T {
  const back = withdrawn.filter((key) => key in entry.choices && !(held && key in held.choices))
  if (!back.length) return entry
  const choices = Object.fromEntries(Object.entries(entry.choices).filter(([key]) => !back.includes(key)))
  return { ...entry, choices, unmatched: [...new Set([...entry.unmatched, ...back])].toSorted() }
}
