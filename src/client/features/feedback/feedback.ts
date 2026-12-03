import { IMPORT_REPORT_MAX_LENGTH } from '../../../contracts/feedback'

const IMPORT_FAILURES = {
  request: 'roster import failed (the request did not complete)',
  catalogue_unmatched: 'roster import failed (no faction matched)',
  review_required: 'roster import needed review',
} as const
const INPUT_KINDS = { text: 'pasted text', 'exchange-code': 'exchange code', 'newrecruit-link': 'a New Recruit share link' } as const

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
    ...unknown.map(({ name, reason: why }) => `- Could not match ${name}: ${why}`),
    ...unplaced.flatMap(({ unit, choices }) => choices.map(({ name, reason: why }) => `- ${unit}: could not place ${name}: ${why}`)),
    '',
    'Input:',
    '',
  ].join('\n')
  const report = header + input
  if (report.length <= IMPORT_REPORT_MAX_LENGTH) return report
  // The count left out has no more digits than the whole report's length, so the marker always fits.
  const kept = IMPORT_REPORT_MAX_LENGTH - `\n[truncated ${report.length} characters]`.length
  return `${report.slice(0, kept)}\n[truncated ${report.length - kept} characters]`
}

/** What a report could not match or place, at most as many as the server takes, which groups repeats of one gap into one issue. */
export function importReportEntries({ unknown, unplaced }: Pick<Parameters<typeof importFailureReport>[0], 'unknown' | 'unplaced'>) {
  const entries = [
    ...unknown.map(({ name }) => name),
    ...unplaced.flatMap(({ unit, choices }) => choices.map(({ name }) => `${unit}: ${name}`)),
  ]
  // Sorted before the cap, so the same gap keeps the same entries, and the same issue, in any order.
  return [...new Set(entries.map((entry) => entry.trim().slice(0, 300)).filter(Boolean))].sort().slice(0, 100)
}
