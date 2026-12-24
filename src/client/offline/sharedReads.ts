import { SAVED_COPIES_BATCH, type SavedCopyRead } from '../../contracts/savedCopies'
import { chunks } from '../../core/collections'
import * as server from '../../server/functions'
import { isCopying } from './copying'

// The server functions as the device reads them: the same ones, except that a read for the offline copy shares its request.
export * from '../../server/functions'

/** How long a batch gathers, since each read first looks at what the device already holds. */
const GATHER_MS = 50

type Waiting = { read: SavedCopyRead; data: unknown; resolve: (answer: unknown) => void; reject: (error: unknown) => void }
let waiting: Waiting[] = []

function send() {
  const gathered = waiting
  waiting = []
  for (const batch of chunks(gathered, SAVED_COPIES_BATCH)) {
    server.savedCopies({ data: { reads: batch.map(({ read, data }) => ({ read, data })) } }).then(
      ({ answers }) => {
        for (const [index, { resolve, reject }] of batch.entries())
          answers[index]!.then((result) => ('failed' in result ? reject(new Error(result.failed)) : resolve(result.answer)), reject)
      },
      (error: unknown) => {
        for (const { reject } of batch) reject(error)
      },
    )
  }
}

/** `alone` looks its function up on each call, as a direct call would. */
const shared = <Read extends SavedCopyRead>(read: Read, alone: () => (typeof server)[Read]) =>
  ((args?: { data?: unknown }) => {
    if (!isCopying(read, args?.data)) return (alone() as unknown as (input?: unknown) => Promise<unknown>)(args)
    return new Promise((resolve, reject) => {
      if (!waiting.length) setTimeout(send, GATHER_MS)
      waiting.push({ read, data: args?.data, resolve, reject })
    })
  }) as unknown as (typeof server)[Read]

export const abilityReminders = shared('abilityReminders', () => server.abilityReminders)
export const collection = shared('collection', () => server.collection)
export const collectionCounts = shared('collectionCounts', () => server.collectionCounts)
export const collectionCountsAs = shared('collectionCountsAs', () => server.collectionCountsAs)
export const collectionProgress = shared('collectionProgress', () => server.collectionProgress)
export const collectionWishes = shared('collectionWishes', () => server.collectionWishes)
export const favouriteDatasheets = shared('favouriteDatasheets', () => server.favouriteDatasheets)
export const favouriteDetachments = shared('favouriteDetachments', () => server.favouriteDetachments)
export const favouriteFactions = shared('favouriteFactions', () => server.favouriteFactions)
export const friendBattles = shared('friendBattles', () => server.friendBattles)
export const friendships = shared('friendships', () => server.friendships)
export const homeRosters = shared('homeRosters', () => server.homeRosters)
export const listSealedEvents = shared('listSealedEvents', () => server.listSealedEvents)
export const myBattles = shared('myBattles', () => server.myBattles)
export const onboardingProgress = shared('onboardingProgress', () => server.onboardingProgress)
export const openBattle = shared('openBattle', () => server.openBattle)
export const openSealedEvent = shared('openSealedEvent', () => server.openSealedEvent)
export const openSealedEventRoster = shared('openSealedEventRoster', () => server.openSealedEventRoster)
export const opponents = shared('opponents', () => server.opponents)
export const playerDefaults = shared('playerDefaults', () => server.playerDefaults)
export const publicBattles = shared('publicBattles', () => server.publicBattles)
export const recentMatchups = shared('recentMatchups', () => server.recentMatchups)
export const rosterAccess = shared('rosterAccess', () => server.rosterAccess)
export const rosterTags = shared('rosterTags', () => server.rosterTags)
export const savedRosterSummaries = shared('savedRosterSummaries', () => server.savedRosterSummaries)
