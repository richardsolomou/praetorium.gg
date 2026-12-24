import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { SAVED_COPIES_BATCH, SAVED_COPY_LENGTH } from '../../contracts/savedCopies'
import { inTurn, rpc } from '../rpc'
import {
  collection,
  collectionCounts,
  collectionCountsAs,
  collectionProgress,
  collectionWishes,
  favouriteDatasheets,
  favouriteDetachments,
  favouriteFactions,
  friendships,
  onboardingProgress,
  opponents,
  playerDefaults,
  rosterTags,
} from './accounts'
import { friendBattles, myBattles, openBattle, publicBattles } from './battles'
import { abilityReminders } from './reminders'
import { homeRosters, rosterAccess, savedRosterSummaries } from './rosters'
import { listSealedEvents, openSealedEvent, openSealedEventRoster } from './sealedEvents'
import { recentMatchups } from './simulation'

/** The reads the offline copy refreshes; a batch may ask for no other. */
const functions = {
  abilityReminders,
  collection,
  collectionCounts,
  collectionCountsAs,
  collectionProgress,
  collectionWishes,
  favouriteDatasheets,
  favouriteDetachments,
  favouriteFactions,
  friendBattles,
  friendships,
  homeRosters,
  listSealedEvents,
  myBattles,
  onboardingProgress,
  openBattle,
  openSealedEvent,
  openSealedEventRoster,
  opponents,
  playerDefaults,
  publicBattles,
  recentMatchups,
  rosterAccess,
  rosterTags,
  savedRosterSummaries,
}
export type SavedCopyRead = keyof typeof functions
type Answer = { [Read in SavedCopyRead]: Awaited<ReturnType<(typeof functions)[Read]>> }[SavedCopyRead]

const reads = z
  .array(z.tuple([z.enum(Object.keys(functions) as [SavedCopyRead, ...SavedCopyRead[]]), z.unknown()]))
  .min(1)
  .max(SAVED_COPIES_BATCH)

/**
 * Answers a batch of the offline copy's reads in one request, each through its own function, so it checks its input and
 * who is asking exactly as it does alone. Other requests run between them, and one that fails leaves the rest. Not
 * streamed: an answer cut off halfway leaves its later promises waiting forever.
 */
export const savedCopies = createServerFn({ method: 'GET' })
  .validator(z.object({ reads: z.string().max(SAVED_COPIES_BATCH * (SAVED_COPY_LENGTH + 1) + 2) }))
  .handler(({ data }) =>
    rpc(() =>
      Promise.all(
        inTurn(reads.parse(JSON.parse(data.reads)), async ([read, input]): Promise<{ answer: Answer } | { failed: string }> => {
          const answer = functions[read] as unknown as (input: { data: unknown }) => Promise<Answer>
          try {
            return { answer: await answer({ data: input }) }
          } catch (error) {
            // Its own function has already reported it.
            return { failed: error instanceof Error ? error.message : 'This could not be read.' }
          }
        }),
      ),
    ),
  )
