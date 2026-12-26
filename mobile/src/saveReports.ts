export type SaveOperation = 'local_state_save' | 'app_snapshot_save' | 'offline_reference_save'
type SaveOutcome = 'saved' | 'refused'
/** The newest saved copy could not be used, and whether an older one stood in for it. */
export type SkippedCopy = {
  operation: SaveOperation
  reason: 'too_large' | 'unreadable' | 'refused'
  fallback: 'older_copy' | 'none'
}

/** Sends each distinct report once per launch. */
export function firstReports<Report extends Record<string, string>>(send: (report: Report) => void) {
  const sent = new Set<string>()
  return (report: Report) => {
    const key = Object.values(report).join(' ')
    if (sent.has(key)) return
    sent.add(key)
    send(report)
  }
}

/** Limited because a page saves on every edit, and one landed save already proves the phone saves. */
export function firstSaveReports(send: (report: { operation: SaveOperation; outcome: SaveOutcome }) => void) {
  const report = firstReports(send)
  return (operation: SaveOperation, saved: boolean) => report({ operation, outcome: saved ? 'saved' : 'refused' })
}
