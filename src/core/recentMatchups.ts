import { z } from 'zod'

/** On a device or with their account. */
export const RECENT_MATCHUP_LIMIT = 6

export const recentMatchupSchema = z.object({
  shared: z.string().min(1).max(8_000),
  attacker: z.string().min(1).max(200),
  defender: z.string().min(1).max(200),
})
export type RecentMatchup = z.infer<typeof recentMatchupSchema>

/** Leaves out the settings, so a pairing's newer settings replace its older ones. */
export const matchupPairingSchema = z.string().min(1).max(8_000)
