/** One saved list priced as Praetorium prices it, or `null` when it could not be priced. */
export type Verdict = { kind: string; edition: string; points: number; errors: string[] } | null
/** Verdicts keyed by a hash of each list's kind and ID, as `scripts/listVerdicts.ts` writes them. */
export type Verdicts = Record<string, Verdict>

/** The labels a list keeps when nothing about it changed; any other label is a change. */
const unchanged = new Set(['legal on both', 'refused on both', 'unpriced on both'])

/**
 * Labels each list of `after` against the same list in `before`: whether it was priced and legal on each side, and
 * whether its points or errors changed. `labels` counts lists per label; `gone` and `arrived` count lists per error that
 * left or came, with the error's numbers generalised.
 */
export function compareVerdicts(before: Verdicts, after: Verdicts) {
  const labels = new Map<string, number>()
  const gone = new Map<string, number>()
  const arrived = new Map<string, number>()
  const tally = (counts: Map<string, number>, label: string) => counts.set(label, (counts.get(label) ?? 0) + 1)
  const general = (error: string) => error.replaceAll(/\d+/g, 'N')
  const legal = (verdict: NonNullable<Verdict>) => verdict.errors.length === 0
  for (const [key, now] of Object.entries(after)) {
    const was = before[key]
    if (was === undefined) {
      tally(labels, 'new to this copy')
      continue
    }
    if (!was || !now) {
      tally(labels, !was && !now ? 'unpriced on both' : was ? 'priced before only' : 'priced after only')
      continue
    }
    tally(
      labels,
      legal(was) === legal(now) ? `${legal(now) ? 'legal' : 'refused'} on both` : legal(was) ? 'legal → refused' : 'refused → legal',
    )
    if (was.points !== now.points) tally(labels, 'points change')
    const removed = was.errors.filter((error) => !now.errors.includes(error))
    const added = now.errors.filter((error) => !was.errors.includes(error))
    if (removed.length || added.length) tally(labels, `errors change (${now.edition})`)
    for (const error of new Set(removed.map(general))) tally(gone, error)
    for (const error of new Set(added.map(general))) tally(arrived, error)
  }
  return { labels, gone, arrived }
}

/**
 * The `--gate` verdict: it fails when any list changes its verdict, points or errors, is priced on one side only, or
 * comes or goes, and when there are no lists. A list priced on another edition with the same points and errors passes:
 * the edition only names the errors. Its lines name only the changes it found, never a count, an edition or an error, so
 * it can print to a public CI log.
 */
export function verdictGate(before: Verdicts, after: Verdicts) {
  // An edition ID such as `10th` carries digits, so every errors-change label collapses into one.
  const withoutEdition = (label: string) => (label.startsWith('errors change (') ? 'errors change' : label)
  const changes = new Set([...compareVerdicts(before, after).labels.keys()].map(withoutEdition))
  // The report reads only lists of `after` and compares errors as sets; the gate also fails on what that misses.
  if (Object.keys(before).some((key) => !(key in after))) changes.add('gone from this copy')
  if (!Object.keys(after).length) changes.add('no saved lists')
  const errorList = (verdict: Verdict) => (verdict?.errors ?? []).toSorted((a, b) => a.localeCompare(b)).join('\n')
  if (Object.entries(after).some(([key, now]) => before[key] && now && errorList(before[key]) !== errorList(now))) {
    changes.add('errors change')
  }
  const failing = [...changes].filter((label) => !unchanged.has(label)).toSorted((a, b) => a.localeCompare(b))
  return failing.length
    ? { failed: true, lines: ['saved lists change:', ...failing.map((label) => `  ${label}`)] }
    : { failed: false, lines: ['every saved list keeps its verdict, points and errors'] }
}
