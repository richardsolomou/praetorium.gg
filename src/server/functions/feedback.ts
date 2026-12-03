import { createHash } from 'node:crypto'
import { version } from '../../../package.json'
import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'
import { captureAccepted, reportsToTelemetry } from '../../adapters/posthog'
import { supportIdentityHash } from '../../adapters/posthogSupport'
import { feedbackScreenshotSchema, importReportSchema, type ImportReportInput } from '../../contracts/feedback'
import { app } from '../app'
import { feedbackEmail } from '../feedbackEmail'
import { storeFeedbackScreenshot } from '../feedbackScreenshots'
import { currentUser, forSignedIn } from '../playerSession'
import { fixedWindowRateLimit } from '../rateLimit'
import { mutationRpc, rpc } from '../rpc'

const screenshotRateLimit = fixedWindowRateLimit('too many screenshot uploads', 3)
// Error tracking keeps every report a New Recruit batch of 20 lists can send; the email spares the administrators' inbox.
const reportRateLimit = fixedWindowRateLimit('too many import reports', 30)
const emailRateLimit = fixedWindowRateLimit('too many feedback emails', 5)

export const uploadFeedbackScreenshot = createServerFn({ method: 'POST' })
  .validator(feedbackScreenshotSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const limited = screenshotRateLimit(getRequest())
      if (limited) throw limited
      return storeFeedbackScreenshot(data.image)
    }),
  )

/** One issue per gap: the same reason and the same unmatched entries, whatever the order or the rest of the input. */
const reportFingerprint = ({ reason, entries }: ImportReportInput) =>
  createHash('sha256')
    .update(JSON.stringify([reason, [...new Set(entries)].sort()]))
    .digest('hex')

/**
 * Keeps the report in error tracking as an `ImportReport` exception named after its first line; false when PostHog
 * refused it or could not be reached, which the server log records.
 */
async function keptInErrorTracking(data: ImportReportInput, distinctId: string | undefined, sessionId: string | undefined) {
  try {
    await captureAccepted({
      event: '$exception',
      distinctId,
      properties: {
        $exception_list: [
          { type: 'ImportReport', value: data.message.split('\n')[0], mechanism: { type: 'generic', handled: true, synthetic: false } },
        ],
        $exception_level: 'warning',
        $exception_fingerprint: reportFingerprint(data),
        $current_url: data.pageUrl,
        ...(sessionId ? { $session_id: sessionId } : {}),
        app_version: version,
        import_reason: data.reason,
        import_entries: data.entries,
        import_report: data.message,
      },
    })
    return true
  } catch (error) {
    console.error({ event: 'import_report_not_kept', reason: data.reason, error })
    return false
  }
}

/**
 * Keeps every automatic import report in PostHog error tracking, tied to the player, then emails it to every
 * administrator while the sender is under the email limit. A report PostHog did not keep is emailed past the limit, so
 * it always reaches someone or the request fails.
 */
export const sendImportReport = createServerFn({ method: 'POST' })
  .validator(importReportSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const request = getRequest()
      const limited = reportRateLimit(request)
      if (limited) throw limited
      const sender = await currentUser()
      // A guest's report goes to the person the request context proves, never to an id the request body claims.
      const context = app().telemetry.posthog.getContext()
      const kept = reportsToTelemetry
        ? await keptInErrorTracking(data, sender?.id ?? context?.distinctId, data.sessionId ?? context?.sessionId)
        : undefined
      const delivery = app().email
      if (kept !== false && (!delivery || emailRateLimit(request))) return null
      const admins = delivery ? await app().repository.admins() : []
      if (!delivery || !admins.length) {
        if (kept === false) throw new Error('The import report was neither kept in error tracking nor emailed')
        return null
      }
      const email = feedbackEmail(data, sender)
      await Promise.all(admins.map(({ id, email: to }) => delivery.send({ to, distinctId: id, ...email })))
      return null
    }),
  )

/**
 * Proves to PostHog Support that this browser belongs to the signed-in account, so its feedback conversations follow
 * the player to every device; null for a guest or where this instance has no support secret.
 */
export const supportIdentity = createServerFn({ method: 'GET' }).handler(() =>
  rpc(() =>
    forSignedIn(null, (id) => {
      const secret = process.env.POSTHOG_SUPPORT_IDENTITY_SECRET
      return secret ? { distinctId: id, hash: supportIdentityHash(secret, id) } : null
    }),
  ),
)
