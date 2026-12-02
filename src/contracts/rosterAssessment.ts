import { z } from 'zod'

const id = z.string().min(1).max(128)
export const assessmentSourceSchema = z.discriminatedUnion('source', [
  z.object({ source: z.literal('public'), id, updatedAt: z.number().int().nonnegative() }),
  z.object({ source: z.literal('winning-list'), id }),
])

export type AssessmentSource = z.infer<typeof assessmentSourceSchema>

const score = z.number().int().min(0).max(100).nullable()
const insight = z.string().trim().min(1).max(220)
const category = z.strictObject({
  score,
  insight,
  evidence: z.array(z.string().max(30)).min(1).max(4),
})

export const rosterReviewSchema = z.strictObject({
  overall: score,
  plan: insight,
  categories: z.strictObject({
    control: category,
    mobility: category,
    damage: category,
    durability: category,
  }),
})

export type RosterReview = z.infer<typeof rosterReviewSchema>
