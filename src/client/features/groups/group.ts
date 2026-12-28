import { useMutation, useQueryClient } from '@tanstack/react-query'
import { createBattle, createSealedEventBattle, refereeBattle, type openGroup } from '../../functions'
import { friendSealedEventRostersKey, groupKey, groupLeagueKey, groupsKey, sealedEventsKey } from '../../queries'
import { AFTER_WRITE } from '../../productSignals'
import { formatList } from '../../text'
import { useStartBattle } from '../battles/useStartBattle'

export type Group = NonNullable<Awaited<ReturnType<typeof openGroup>>>

/** Names a player who has since left too. */
export const memberNameOf = (group: Pick<Group, 'members'>) => (userId: string) =>
  group.members.find((member) => member.userId === userId)?.name ?? 'A former member'

export function leagueOutcome(league: { winnerIds: readonly string[]; players: readonly { userId: string; name: string }[] }) {
  const names = formatList(league.winnerIds.map((id) => league.players.find((player) => player.userId === id)?.name ?? 'A former member'))
  if (league.winnerIds.length > 1) return `${names} share first place`
  return league.winnerIds.length ? `${names} won the league` : 'Nobody won the league'
}

/** A line of a group's page that opens on what it names. */
export const FOLD = 'flex min-h-12 cursor-pointer items-center gap-2 bleed-px-2 py-2 hover:bg-raised'

export const UNTRACKED = 'For a game that wasn’t tracked here. It counts for the league table but not the leaderboard.'

export const GROUP_TABS = ['overview', 'league', 'battles', 'leaderboard'] as const
export type GroupTab = (typeof GROUP_TABS)[number]

export function useGroupRefresh(token: string) {
  const queryClient = useQueryClient()
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: groupKey(token) }, AFTER_WRITE),
      queryClient.invalidateQueries({ queryKey: groupsKey() }, AFTER_WRITE),
      queryClient.invalidateQueries({ queryKey: groupLeagueKey(token) }, AFTER_WRITE),
      // A private group's games are listed to its members alone, so joining or leaving moves them too.
      queryClient.invalidateQueries({ queryKey: sealedEventsKey() }, AFTER_WRITE),
      queryClient.invalidateQueries({ queryKey: friendSealedEventRostersKey() }, AFTER_WRITE),
    ])
}

/** A league that sealed lists, named by `sealedLists`, plays its fixtures with them. */
export function usePlayGroupGame(token: string, sealedLists: string | null = null) {
  const { defaultMissionPackId, openBattle } = useStartBattle()
  return useMutation({
    mutationFn: async ({ fixture, ...players }: { opponentIds: string[]; allyId?: string; fixture?: string }) => {
      const missionPackId = await defaultMissionPackId()
      return sealedLists && fixture
        ? createSealedEventBattle({ data: { token: sealedLists, opponentId: players.opponentIds[0]!, missionPackId, fixtureKey: fixture } })
        : createBattle({ data: { ...players, fixture, groupToken: token, missionPackId } })
    },
    onSuccess: ({ token: battleToken }) => openBattle(battleToken),
  })
}

export function useRefereeGroupGame(token: string) {
  const { defaultMissionPackId, openBattle } = useStartBattle()
  return useMutation({
    mutationFn: async (sides: [string[], string[]]) =>
      refereeBattle({ data: { groupToken: token, sides, missionPackId: await defaultMissionPackId() } }),
    onSuccess: ({ token: battleToken }) => openBattle(battleToken),
  })
}
