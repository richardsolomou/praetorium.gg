import { z } from 'zod'

export const scoutsTransportSchema = z.object({
  keyword: z.literal('DEDICATED TRANSPORT'),
  passengers: z.literal('every-model-has-scouts'),
  whollyWithin: z.literal('own-deployment-zone'),
})
export type ScoutsTransport = z.infer<typeof scoutsTransportSchema>
