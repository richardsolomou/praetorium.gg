import { z } from 'zod'
import { version } from '../../package.json'
import { imageDataUrlMaxLength } from '../core/base64'
import { decodeSimulatorState } from './simulatorState'

/** In the order the dialog offers. */
export const FEEDBACK_KINDS = ['Problem', 'Idea', 'Other'] as const
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number]

export const FEEDBACK_MESSAGE_MAX_LENGTH = 2000

const ASSISTANT_MARK = ' · via assistant'

/** Only the record's identity: nothing the player chose for it in their roster. */
export type ReportedRecord = {
  from: 'datasheet' | 'roster'
  name: string
  faction: string
  rulesVersion: string
  catalogueId: string
  entryId: string
}

/** Support records the page and replay itself for one sent from a browser. */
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
  /** Set where an assistant sent it through an account tool. */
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
  `\\n\\n(${FEEDBACK_KINDS.join('|')}) · Praetorium (\\S+)(${ASSISTANT_MARK})?(?:\\nAbout: (.+))?(?:\\nDatasheet: (.+)\\nRecord: \\S+ / \\S+)?(\\nScreenshot: \\S+)?$`,
)

type TicketMessage = {
  body: string
  kind?: FeedbackKind
  version?: string
  about?: string
  datasheet?: string
  screenshot: boolean
}

/** Without the details `feedbackTicketMessage` appended. */
export function readTicketMessage(content: string): TicketMessage {
  return splitTicketMessage(content).read
}

function splitTicketMessage(content: string): { read: TicketMessage; assistant: boolean } {
  const details = DETAILS.exec(content)
  if (!details) return { read: { body: content, screenshot: false }, assistant: false }
  return {
    read: {
      body: content.slice(0, details.index),
      kind: details[1] as FeedbackKind,
      version: details[2],
      about: details[4],
      datasheet: details[5],
      screenshot: Boolean(details[6]),
    },
    assistant: Boolean(details[3]),
  }
}

/**
 * Written by `send_feedback` just before an assistant's closing `Data:` line; only the app path is
 * kept, so the link opens on the reader's own origin.
 */
const SIMULATOR_LINE = /\nSimulator: (?:https?:\/\/[^/\s]+)?(\/simulator\?\S+)(?=\nData: [^\n]+$)/

/**
 * Moves an assistant's simulator link out of the body for the bubble alone, so elsewhere reports
 * with the same words about different matchups stay apart.
 */
export function readConversationOpening(content: string): TicketMessage & { simulatorUrl?: string } {
  const { read, assistant } = splitTicketMessage(content)
  // Only an assistant's report carries the footer; a player who types the same line keeps it as
  // they wrote it.
  const simulator = assistant ? SIMULATOR_LINE.exec(read.body) : null
  // Read `s` as the router will, decoding `%65` and `+`; a link whose one matchup does not decode
  // would open an empty simulator, so it stays in the body as written.
  const states = simulator ? new URL(simulator[1]!, 'https://praetorium.gg').searchParams.getAll('s') : []
  if (!simulator || states.length !== 1 || !decodeSimulatorState(states[0])) return read
  return {
    ...read,
    body: read.body.slice(0, simulator.index) + read.body.slice(simulator.index + simulator[0].length),
    simulatorUrl: simulator[1],
  }
}

const SUBJECT_LENGTH = 72

/** The first line names a conversation the way a subject line would. */
export function ticketSubject(content: string) {
  const line = readTicketMessage(content).body.trim().split('\n')[0]!.trim()
  return line.length > SUBJECT_LENGTH ? `${line.slice(0, SUBJECT_LENGTH - 1).trimEnd()}…` : line
}

/** The team's markdown images and links read as words rather than syntax. */
export const messagePreview = (content: string) =>
  readTicketMessage(content)
    .body.replace(/!\[[^\]]*\]\([^)]*\)/g, 'Image')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()

/** The report cuts its input to fit this. */
export const IMPORT_REPORT_MAX_LENGTH = 60_000

export const FEEDBACK_SCREENSHOT_MAX_BYTES = 5_000_000

export const feedbackScreenshotSchema = z.object({ image: z.string().max(imageDataUrlMaxLength(FEEDBACK_SCREENSHOT_MAX_BYTES)) })

/** A random UUID, so one cannot be guessed from another. */
export const FEEDBACK_SCREENSHOT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

export const feedbackScreenshotPath = (id: string) => `/api/feedback-screenshots/${id}`

const link = z.url({ protocol: /^https?$/ }).max(2000)

/** Who sent it comes from the server's session. */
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

export const importReportSchema = feedbackEmailSchema.extend({
  reason: z.enum(IMPORT_FAILURE_REASONS),
  /** Groups reports of the same gap into one error tracking issue. */
  entries: z.array(z.string().trim().min(1).max(300)).max(100),
})
export type ImportReportInput = z.infer<typeof importReportSchema>
