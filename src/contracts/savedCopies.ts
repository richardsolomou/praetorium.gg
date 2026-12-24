import { z } from 'zod'
import { ROSTER_LIBRARY_BATCH_SIZE } from '../core/rosterLibrary'

/** The reads the offline copy refreshes, each named as the server function that answers it alone. */
export const SAVED_COPY_READS = [
  'abilityReminders',
  'collection',
  'collectionCounts',
  'collectionCountsAs',
  'collectionProgress',
  'collectionWishes',
  'favouriteDatasheets',
  'favouriteDetachments',
  'favouriteFactions',
  'friendBattles',
  'friendships',
  'homeRosters',
  'listSealedEvents',
  'myBattles',
  'onboardingProgress',
  'openBattle',
  'openSealedEvent',
  'openSealedEventRoster',
  'opponents',
  'playerDefaults',
  'publicBattles',
  'recentMatchups',
  'rosterAccess',
  'rosterTags',
  'savedRosterSummaries',
] as const
export type SavedCopyRead = (typeof SAVED_COPY_READS)[number]

export const SAVED_COPIES_BATCH = ROSTER_LIBRARY_BATCH_SIZE

/** Each read's own function checks its `data`. */
export const savedCopiesSchema = z.object({
  reads: z
    .array(z.object({ read: z.enum(SAVED_COPY_READS), data: z.unknown() }))
    .min(1)
    .max(SAVED_COPIES_BATCH),
})
