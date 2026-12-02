import { z } from 'zod'

export const assessmentSourceSchema = z.object({ source: z.enum(['public', 'winning-list']), id: z.string().min(1).max(128) })

export type AssessmentSource = z.infer<typeof assessmentSourceSchema>
