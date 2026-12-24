import { createServerFn } from '@tanstack/react-start'
import { savedCopiesSchema, type SavedCopyRead } from '../../contracts/savedCopies'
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
} satisfies Record<SavedCopyRead, unknown>
type Answer = { [Read in SavedCopyRead]: Awaited<ReturnType<(typeof functions)[Read]>> }[SavedCopyRead]

/**
 * Answers a batch of the offline copy's reads in one request, each through its own function, so it checks its input and
 * who is asking exactly as it does alone. Answers stream as they are ready, and one that fails leaves the rest.
 */
export const savedCopies = createServerFn({ method: 'POST' })
  .validator(savedCopiesSchema)
  .handler(({ data: { reads } }) =>
    rpc(() => ({
      answers: inTurn(reads, async ({ read, data }): Promise<{ answer: Answer } | { failed: string }> => {
        const answer = functions[read] as unknown as (input: { data: unknown }) => Promise<Answer>
        try {
          return { answer: await answer({ data }) }
        } catch (error) {
          // Its own function has already reported it.
          return { failed: error instanceof Error ? error.message : 'This could not be read.' }
        }
      }),
    })),
  )
