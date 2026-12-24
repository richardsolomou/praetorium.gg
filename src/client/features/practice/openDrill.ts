import type { QueryClient } from '@tanstack/react-query'
import { posthog } from 'posthog-js'
import { rosterSourceFromKey, type SimulatorRosterSource } from '../../../contracts/simulatorState'
import { battleQuery, discoveredTournamentListsQuery, factionIndexQuery, sealedEventRosterQuery, sharedRosterQuery } from '../../queries'
import { rosterTitle } from '../rosters/RosterSummary'
import { loadRosterSource } from '../simulator/rosterSearch'
import { fieldedCombatRoster } from '../simulator/rosterCombat'
import { DRILL_ROUNDS, type DrillAnswer, type DrillQuestion } from './drill'
import { drillQuestions } from './drillQuestions'

/** One drill, kept in memory with its guesses while the player reads something it links to. */
export type Drill = {
  id: string
  /** The roster practised with. */
  name: string
  next: (signal: AbortSignal) => Promise<DrillQuestion>
  answers: readonly DrillAnswer[]
  /** The attack on screen, from 0, or `DRILL_ROUNDS` once every answer is in. */
  round: number
}

/** Opens a roster for a drill; its attacks are worked out one at a time. */
export async function openDrill(queryClient: QueryClient, rosterKey: string): Promise<Drill> {
  // Every question needs the lists, so they load beside the roster; a failure is reported by the question that needs them.
  void queryClient.infiniteQuery({ ...discoveredTournamentListsQuery({}), staleTime: 'static' }).catch(() => {})
  const source = rosterSourceFromKey(rosterKey)
  const roster = await loadRosterSource(queryClient, source)
  if (!roster) throw new Error('This roster couldn’t be opened. It may have been deleted or made private, or you may be offline.')
  const name = await rosterName(queryClient, source)
  posthog.capture('practice_drill_started', { rounds: DRILL_ROUNDS })
  return { id: crypto.randomUUID(), name, next: drillQuestions(queryClient, roster, rosterKey), answers: [], round: 0 }
}

/** What a roster just opened is called, read from the document that opening it left in memory. */
async function rosterName(queryClient: QueryClient, source: SimulatorRosterSource) {
  if ('battle' in source)
    return fieldedCombatRoster(
      await queryClient.query({ ...battleQuery(source.battle.token), staleTime: 'static' }),
      source.battle.playerId,
    ).name
  if ('sealedEvent' in source) {
    const { token, eventToken, userId } = source.sealedEvent
    return (await queryClient.query({ ...sealedEventRosterQuery(token, eventToken, userId), staleTime: 'static' }))?.name ?? ''
  }
  const [roster, factions] = await Promise.all([
    queryClient.query({ ...sharedRosterQuery(source.id), staleTime: 'static' }),
    queryClient.query({ ...factionIndexQuery(), staleTime: 'static' }),
  ])
  return roster
    ? rosterTitle(
        { ...roster, unitCount: roster.picks.length },
        factions.factions.find((faction) => faction.id === roster.catalogueId),
      )
    : ''
}
