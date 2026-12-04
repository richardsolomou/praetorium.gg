import { posthog } from 'posthog-js'
import { sendImportReport } from '../../functions'
import { importFailureReport, importReportEntries } from '../feedback/feedback'

/** Sends the failure with the exact input to error tracking and the administrators, so it can be reproduced. */
export function reportImportFailure(report: Parameters<typeof importFailureReport>[0]) {
  const sessionId = posthog.get_session_id()
  void sendImportReport({
    data: {
      message: importFailureReport(report),
      pageUrl: `${window.location.origin}${window.location.pathname}`,
      reason: report.reason,
      entries: importReportEntries(report),
      ...(sessionId ? { sessionId } : {}),
    },
  }).catch(() => {
    // The server reports a failed request itself, and the import's own event already counts the failure.
  })
}
