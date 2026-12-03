import { createHash } from 'node:crypto'
import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'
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

/** An automatic import report as error tracking shows it: named after its first line, with no server stack. */
class ImportReport extends Error {
  override name = 'ImportReport'
  constructor(report: string) {
    super(report.split('\n')[0])
    this.stack = `${this.name}: ${this.message}`
  }
}

/** One issue per gap: the same reason and the same unmatched entries, whatever the order or the rest of the input. */
const reportFingerprint = ({ reason, entries }: ImportReportInput) =>
  createHash('sha256')
    .update(JSON.stringify([reason, [...new Set(entries)].sort()]))
    .digest('hex')

/**
 * Keeps every automatic import report in PostHog error tracking, tied to the player, then emails it to every
 * administrator while the sender is under the email limit.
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
      // Sent before answering, so a report past the email limit is in PostHog, or the caller hears it is not.
      await app().telemetry.posthog.captureExceptionImmediate(new ImportReport(data.message), {
        ...(sender ? { distinctId: sender.id } : {}),
        level: 'warning',
        properties: {
          $exception_fingerprint: reportFingerprint(data),
          $current_url: data.pageUrl,
          ...(data.sessionId ? { $session_id: data.sessionId } : {}),
          import_reason: data.reason,
          import_entries: data.entries,
          import_report: data.message,
        },
      })
      const delivery = app().email
      if (!delivery || emailRateLimit(request)) return null
      const admins = await app().repository.admins()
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
