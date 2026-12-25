export type SaveOperation = 'local_state_save' | 'app_snapshot_save' | 'offline_reference_save'
type SaveOutcome = 'saved' | 'refused'

/**
 * Reports the first save of each kind to end each way, then stays quiet until the app starts again: a page saves on every
 * edit, and one landed save already tells a quiet phone that works from one that never saved.
 */
export function firstSaveReports(send: (report: { operation: SaveOperation; outcome: SaveOutcome }) => void) {
  const sent = new Set<string>()
  return (operation: SaveOperation, saved: boolean) => {
    const outcome = saved ? 'saved' : 'refused'
    const report = `${operation} ${outcome}`
    if (sent.has(report)) return
    sent.add(report)
    send({ operation, outcome })
  }
}
