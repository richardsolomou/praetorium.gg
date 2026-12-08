import { z } from 'zod'
import { version } from '../../package.json'
import { imageDataUrlMaxLength } from '../core/base64'

/** What a player says their feedback is, in the order the dialog offers. */
export const FEEDBACK_KINDS = ['Problem', 'Idea', 'Other'] as const
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number]

export const FEEDBACK_MESSAGE_MAX_LENGTH = 2000

const ASSISTANT_MARK = ' · via assistant'

/**
 * The datasheet a data problem report is about, from its reference page or a roster's unit. Only the record's
 * identity: nothing the player chose for it in their roster.
 */
export type ReportedRecord = {
  from: 'datasheet' | 'roster'
  name: string
  faction: string
  rulesVersion: string
  catalogueId: string
  entryId: string
}

/** The opening message of a feedback conversation; Support records the page and replay itself for one sent from a browser. */
export function feedbackTicketMessage({
  kind,
  message,
  screenshotUrl,
  record,
  about,
  assistant,
}: {
  kind: FeedbackKind
  message: string
  screenshotUrl?: string
  record?: ReportedRecord
  /** What the player was doing when Praetorium asked, such as the error they saw, on one line. */
  about?: string
  /** Whether an assistant sent it through an account tool rather than the player through the form. */
  assistant?: boolean
}) {
  return [
    message.trim(),
    '',
    `${kind} · Praetorium ${version}${assistant ? ASSISTANT_MARK : ''}`,
    ...(about ? [`About: ${about.replace(/\s+/g, ' ').trim()}`] : []),
    ...(record
      ? [`Datasheet: ${record.name} · ${record.faction} · ${record.rulesVersion}`, `Record: ${record.catalogueId} / ${record.entryId}`]
      : []),
    ...(screenshotUrl ? [`Screenshot: ${screenshotUrl}`] : []),
  ].join('\n')
}

const DETAILS = new RegExp(
  `\\n\\n(${FEEDBACK_KINDS.join('|')}) · Praetorium (\\S+)(?:${ASSISTANT_MARK})?(?:\\nAbout: (.+))?(?:\\nDatasheet: (.+)\\nRecord: \\S+ / \\S+)?(\\nScreenshot: \\S+)?$`,
)

/**
 * The simulator link an assistant's report carries on its own line (`send_feedback` in `src/server/feedbackTools.ts`). Only
 * the app path is kept, so the link always opens on the origin the reader is on, whatever host it was written with.
 */
const SIMULATOR_LINE = /^Simulator: (?:https?:\/\/[^/\s]+)?(\/simulator\?\S+)$/

/** Takes the last simulator link line out of a body, with the blank line it would leave doubled or at either end. */
function takeSimulatorLink(body: string): { body: string; simulatorUrl?: string } {
  const lines = body.split('\n')
  const at = lines.findLastIndex((line) => SIMULATOR_LINE.test(line))
  if (at < 0) return { body }
  const simulatorUrl = SIMULATOR_LINE.exec(lines[at]!)![1]
  lines.splice(at, 1)
  const blank = (index: number) => index >= 0 && index < lines.length && !lines[index]!.trim()
  if (blank(at - 1) && (at === lines.length || blank(at))) lines.splice(at - 1, 1)
  else if (at === 0 && blank(0)) lines.splice(0, 1)
  return { body: lines.join('\n'), simulatorUrl }
}

/** What the player wrote in an opening message, apart from the details `feedbackTicketMessage` appended. */
export function readTicketMessage(content: string): {
  body: string
  kind?: FeedbackKind
  version?: string
  about?: string
  datasheet?: string
  /** The app path of the simulator matchup an assistant's report links to. */
  simulatorUrl?: string
  screenshot: boolean
} {
  const details = DETAILS.exec(content)
  if (!details) return { body: content, screenshot: false }
  const { body, simulatorUrl } = takeSimulatorLink(content.slice(0, details.index))
  return {
    body,
    kind: details[1] as FeedbackKind,
    version: details[2],
    about: details[3],
    datasheet: details[4],
    simulatorUrl,
    screenshot: Boolean(details[5]),
  }
}

const SUBJECT_LENGTH = 72

/** The first line of what the player wrote, which names a conversation the way a subject line would. */
export function ticketSubject(content: string) {
  const line = readTicketMessage(content).body.trim().split('\n')[0]!.trim()
  return line.length > SUBJECT_LENGTH ? `${line.slice(0, SUBJECT_LENGTH - 1).trimEnd()}…` : line
}

/** A message on one line, with the team's markdown images and links read as words rather than syntax. */
export const messagePreview = (content: string) =>
  readTicketMessage(content)
    .body.replace(/!\[[^\]]*\]\([^)]*\)/g, 'Image')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()

/** The longest automatic import report the email accepts; the report cuts its input to fit. */
export const IMPORT_REPORT_MAX_LENGTH = 60_000

export const FEEDBACK_SCREENSHOT_MAX_BYTES = 5_000_000

export const feedbackScreenshotSchema = z.object({ image: z.string().max(imageDataUrlMaxLength(FEEDBACK_SCREENSHOT_MAX_BYTES)) })

/** A stored screenshot's id: a random UUID, so one cannot be guessed from another. */
export const FEEDBACK_SCREENSHOT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

/** Where an administrator opens a stored screenshot. */
export const feedbackScreenshotPath = (id: string) => `/api/feedback-screenshots/${id}`

const link = z.url({ protocol: /^https?$/ }).max(2000)

/** What the administrators' email carries of an automatic import report; who sent it comes from the server's session. */
export const feedbackEmailSchema = z.object({
  message: z.string().trim().min(1).max(IMPORT_REPORT_MAX_LENGTH),
  pageUrl: link,
  sessionId: z
    .string()
    .regex(/^[0-9A-Za-z-]{1,64}$/)
    .optional(),
})
export type FeedbackEmailInput = z.infer<typeof feedbackEmailSchema>

export const IMPORT_FAILURE_REASONS = ['request', 'catalogue_unmatched', 'review_required'] as const

/** What the client knows about an automatic import report. */
export const importReportSchema = feedbackEmailSchema.extend({
  reason: z.enum(IMPORT_FAILURE_REASONS),
  /** What could not be matched or placed, which groups reports of the same gap into one error tracking issue. */
  entries: z.array(z.string().trim().min(1).max(300)).max(100),
})
export type ImportReportInput = z.infer<typeof importReportSchema>
