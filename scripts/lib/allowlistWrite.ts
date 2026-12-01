type Entry = { unit: string; base?: unknown; floor?: unknown; choices: Record<string, unknown>; unmatched: string[] }

/**
 * The options map a freeze may write: the frozen map with only the fills a review listed in
 * `catalogue/legacy-ids/options-allowlist.json` taken from what the run derived (a choice key, `base` for the entry's
 * base, or `entry` for an entry the frozen map lacks or a datasheet moved to another unit), and every other derived
 * change reported pending. A value the frozen map holds is never changed or unmatched, so a hand correction the run
 * cannot derive survives every write.
 */
export function allowlisted(
  frozen: Readonly<Record<string, Entry>>,
  derived: Readonly<Record<string, Entry>>,
  allowlist: Readonly<Record<string, readonly string[]>>,
) {
  const units: Record<string, Entry> = {}
  const pending: string[] = []
  for (const [entryId, held] of Object.entries(frozen))
    units[entryId] = { ...held, choices: { ...held.choices }, unmatched: [...held.unmatched] }
  for (const [entryId, found] of Object.entries(derived)) {
    const allowed = new Set(allowlist[entryId] ?? [])
    const held = units[entryId]
    if (!held || held.unit !== found.unit) {
      if (allowed.has('entry')) units[entryId] = found
      else pending.push(`${entryId}\t${found.unit}\t${held ? `moved from ${held.unit}` : 'entry added'}`)
      continue
    }
    if (JSON.stringify(held.base) !== JSON.stringify(found.base)) {
      if (allowed.has('base')) held.base = found.base
      else pending.push(`${entryId}\t${found.unit}\tbase ${JSON.stringify(held.base)} -> ${JSON.stringify(found.base)}`)
    }
    for (const [key, translation] of Object.entries(found.choices)) {
      if (key in held.choices) continue
      if (!allowed.has(key)) {
        pending.push(`${entryId}\t${found.unit}\tkey added\t${key}`)
        continue
      }
      held.choices[key] = translation
      held.unmatched = held.unmatched.filter((unmatched) => unmatched !== key)
    }
    for (const key of found.unmatched)
      if (!(key in held.choices) && !held.unmatched.includes(key)) pending.push(`${entryId}\t${found.unit}\tnewly unmatched\t${key}`)
  }
  return { units, pending }
}
