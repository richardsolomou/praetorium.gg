type Entry = { unit: string; base?: unknown; floor?: unknown; choices: Record<string, unknown>; unmatched: string[] }

/** The options map a freeze writes today: every change it derives, with each value the frozen map holds kept. */
export function allowlisted(
  frozen: Readonly<Record<string, Entry>>,
  derived: Readonly<Record<string, Entry>>,
  _allowlist: Readonly<Record<string, readonly string[]>>,
) {
  const units: Record<string, Entry> = {}
  for (const [entryId, found] of Object.entries(derived)) {
    const held = frozen[entryId]
    const choices = { ...found.choices, ...held?.choices }
    const unmatched = [...new Set([...(held?.unmatched ?? []), ...found.unmatched])].filter((key) => !(key in choices))
    units[entryId] = { ...found, base: held && held.base !== 'unmatched' ? held.base : found.base, choices, unmatched }
  }
  for (const [entryId, held] of Object.entries(frozen)) units[entryId] ??= held
  return { units, pending: [] as string[] }
}
