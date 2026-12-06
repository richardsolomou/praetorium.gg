import { z } from 'zod'
import type { PriceInput } from './schemas'
import type { RosterPick } from '../core/roster'
import { withHeldVs } from '../core/savedPicks'
import { canonicalJson } from '../core/text'

const id = z.string().min(1).max(128)
export const assessmentSourceSchema = z.discriminatedUnion('source', [
  z.object({ source: z.literal('public'), id, contentKey: z.string().regex(/^[a-f0-9]{64}$/) }),
  z.object({ source: z.literal('winning-list'), id }),
])

export type AssessmentSource = z.infer<typeof assessmentSourceSchema>

/**
 * The refusal for a roster whose evidence never fits the prompt. The same saved version always gets it, and a refusal
 * reaches the client as its message only, so the dialog matches this text to stop offering a retry.
 */
export const ROSTER_TOO_LARGE = 'This roster is too large to assess in the pilot.'

type AssessmentRoster = Pick<
  PriceInput,
  'catalogueId' | 'detachmentIds' | 'disposition' | 'limit' | 'waivedRules' | 'optionalRules' | 'borrowedDetachmentId'
> & {
  picks: readonly RosterPick[]
  pointsBudget?: number | null
}

export type AssessmentTarget =
  | { source: 'public'; id: string; roster: AssessmentRoster }
  | Extract<AssessmentSource, { source: 'winning-list' }>

/** Device and server timestamps can differ for the same import. Compare the facts the assessment uses. */
export async function rosterAssessmentContentKey(roster: AssessmentRoster) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rosterAssessmentContents(roster)))
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/** The facts the assessment uses, so two rosters that differ only in names or notes compare equal. */
export function rosterAssessmentContents(roster: AssessmentRoster) {
  return canonicalJson({
    catalogueId: roster.catalogueId,
    detachmentIds: roster.detachmentIds,
    disposition: roster.disposition,
    borrowedDetachmentId: roster.borrowedDetachmentId ?? null,
    limit: roster.limit,
    pointsBudget: roster.pointsBudget ?? null,
    waivedRules: roster.waivedRules ?? [],
    optionalRules: roster.optionalRules ?? [],
    picks: roster.picks.map((pick) => {
      const { nickname: _nickname, note: _note, ...selection } = withHeldVs(pick)
      return selection
    }),
  })
}

export async function assessmentRequest(target: AssessmentTarget): Promise<AssessmentSource> {
  if (target.source === 'winning-list') return target
  return { source: 'public', id: target.id, contentKey: await rosterAssessmentContentKey(target.roster) }
}

const score = z.number().int().min(0).max(100).nullable()
const insight = z.string().trim().min(1).max(220)
const evidence = z.enum([
  'roster',
  'simulation',
  'attachments',
  'armyRules',
  'detachments',
  'unitRules',
  'grade',
  'mcp1',
  'mcp2',
  'mcp3',
  'mcp4',
])
const measure = z.strictObject({
  label: z.string().trim().min(1).max(55),
  score,
  detail: insight,
  evidence,
})
const category = z.strictObject({
  score,
  insight,
  evidence,
  measures: z.array(measure).min(1).max(2),
})

export const rosterReviewSchema = z.strictObject({
  overall: score,
  plan: insight,
  improvement: z.string().trim().min(1).max(360),
  categories: z.strictObject({
    control: category,
    mobility: category,
    damage: category,
    durability: category,
    resilience: category,
  }),
})

export type RosterReview = z.infer<typeof rosterReviewSchema>
