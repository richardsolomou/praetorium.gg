import { IMPORT_REPORT_MAX_LENGTH } from '../../../contracts/feedback'

const IMPORT_FAILURES = {
  request: 'roster import failed (the request did not complete)',
  catalogue_unmatched: 'roster import failed (no faction matched)',
  review_required: 'roster import needed review',
} as const
const INPUT_KINDS = { text: 'pasted text', 'exchange-code': 'exchange code', 'newrecruit-link': 'a New Recruit share link' } as const
// An importer echoes unread lines into names and reasons, so the details are bounded to leave room for the input itself.
const DETAIL_LENGTH = 300
const DETAIL_LINES = 50
/** The first `end` characters, one fewer where `end` would split an emoji's surrogate pair, which PostHog refuses as JSON. */
const cut = (text: string, end: number) => text.slice(0, /[\uD800-\uDBFF]/.test(text[end - 1] ?? '') ? end - 1 : end)
const clip = (text: string) => (text.length > DETAIL_LENGTH ? `${cut(text, DETAIL_LENGTH - 1)}…` : text)

/** The report an import emails the administrators by itself, carrying the exact input so the failure can be reproduced. */
export function importFailureReport({
  reason,
  inputKind,
  unknown,
  unplaced,
  olderData,
  input,
}: {
  reason: keyof typeof IMPORT_FAILURES
  inputKind: keyof typeof INPUT_KINDS
  unknown: readonly { name: string; reason: string }[]
  unplaced: readonly { unit: string; choices: readonly { name: string; reason: string }[] }[]
  olderData?: { exported: number; current: number } | null
  input: string
}) {
  const header = [
    `Automatic report: ${IMPORT_FAILURES[reason]} from ${INPUT_KINDS[inputKind]}.`,
    ...(olderData ? [`Exported from app data v${olderData.exported}; Praetorium reads v${olderData.current}.`] : []),
    `Unmatched: ${unknown.length}. Units with unplaced choices: ${unplaced.length}.`,
    ...detailLines([
      ...unknown.map(({ name, reason: why }) => `- Could not match ${clip(name)}: ${clip(why)}`),
      ...unplaced.flatMap(({ unit, choices }) =>
        choices.map(({ name, reason: why }) => `- ${clip(unit)}: could not place ${clip(name)}: ${clip(why)}`),
      ),
    ]),
    '',
    'Input:',
    '',
  ].join('\n')
  const report = header + input
  if (report.length <= IMPORT_REPORT_MAX_LENGTH) return report
  // The count left out has no more digits than the whole report's length, so the marker always fits.
  const kept = IMPORT_REPORT_MAX_LENGTH - `\n[truncated ${report.length} characters]`.length
  const shown = cut(report, kept)
  return `${shown}\n[truncated ${report.length - shown.length} characters]`
}

const detailLines = (lines: string[]) =>
  lines.length > DETAIL_LINES ? [...lines.slice(0, DETAIL_LINES), `- and ${lines.length - DETAIL_LINES} more`] : lines

/** What a report could not match or place, at most as many as the server takes, which groups repeats of one gap into one issue. */
export function importReportEntries({ unknown, unplaced }: Pick<Parameters<typeof importFailureReport>[0], 'unknown' | 'unplaced'>) {
  const entries = [
    ...unknown.map(({ name }) => name),
    ...unplaced.flatMap(({ unit, choices }) => choices.map(({ name }) => `${unit}: ${name}`)),
  ]
  // Without roster positions, which the importer adds as " (entry 3)" only to a repeated unit name, or in "Attached to
  // entry 3", and sorted before the cap, so the same gap keeps the same entries, and the same issue, wherever its units sit.
  const gaps = entries
    .map((entry) =>
      cut(
        entry
          .replace(/ \(entry \d+\)/g, '')
          .replace(/\bentry \d+\b/g, 'entry')
          .trim(),
        DETAIL_LENGTH,
      ),
    )
    .filter(Boolean)
  return [...new Set(gaps)].sort().slice(0, 100)
}
