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
  const room = Math.max(0, IMPORT_REPORT_MAX_LENGTH - header.length)
  return header + (input.length > room ? `${input.slice(0, room)}\n[truncated ${input.length - room} characters]` : input)
}
