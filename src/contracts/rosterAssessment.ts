import { z } from 'zod'

const id = z.string().min(1).max(128)
export const assessmentSourceSchema = z.discriminatedUnion('source', [
  z.object({ source: z.literal('public'), id, updatedAt: z.number().int().nonnegative() }),
  z.object({ source: z.literal('winning-list'), id }),
])

export type AssessmentSource = z.infer<typeof assessmentSourceSchema>
