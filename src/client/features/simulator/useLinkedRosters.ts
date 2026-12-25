import { useQueries } from '@tanstack/react-query'
import { rosterSourceKey, type SimulatorRosterSource } from '../../../contracts/simulatorState'
import { battleQuery, sealedEventRosterQuery, sharedRosterQuery } from '../../queries'
import type { rosterTitle } from '../rosters/RosterSummary'
import { unitPick } from './battleUnits'
import { fieldedCombatRoster, sealedCombatRoster } from './rosterCombat'
import { sessionSourceKey, type SessionRosterSource, type SessionSide, type SimulatorContext } from './simulatorSession'
import type { CombatRoster } from './useCombatant'

function savedRosterSide(side: SessionSide, roster: CombatRoster | null, name: string): CombatRoster | null {
  if (!roster || roster.catalogueId !== side.catalogueId) return null
  const { pickIndex, unitIndex, ...source } = side.roster!
  const index =
    roster.picks[pickIndex]?.entryId === side.pick.entryId
      ? pickIndex
      : roster.picks.findIndex((pick) => pick.entryId === side.pick.entryId && pick.attachedTo === undefined)
  if (index < 0) return null
  if (unitIndex !== undefined && roster.battle?.units[unitIndex]?.available && unitPick(roster, unitIndex) === index)
    return { ...roster, pickIndex: unitIndex, saved: { source, name } }
  // A live battle army keeps its own surviving unit as the fallback, so a unit destroyed while the
  // simulator is open hands the side to one still standing.
  if (roster.battle?.units[index]?.available === false) return { ...roster, saved: { source, name } }
  return { ...roster, pickIndex: index, saved: { source, name } }
}

/** The rosters a matchup's sides name: as held where this simulator holds them, and otherwise opened by their sources. */
export function useLinkedRosters(
  sides: readonly (SessionSide | null)[],
  context: SimulatorContext | undefined,
  titled: (roster: Parameters<typeof rosterTitle>[0] & { catalogueId: string }) => string,
) {
  const held = (key: string) => context?.rosters.find((entry) => entry.key === key)?.roster
  const gone = (key: string) => context?.gone?.includes(key) ?? false
  const sources = sides.flatMap((side) =>
    side?.roster && !('local' in side.roster) && !held(rosterSourceKey(side.roster)) && !gone(rosterSourceKey(side.roster))
      ? [side.roster as SimulatorRosterSource]
      : [],
  )
  const ids = [...new Set(sources.flatMap((source) => ('id' in source ? [source.id] : [])))]
  const sealedEvents = new Map(
    sources.flatMap((source) => ('sealedEvent' in source ? [[rosterSourceKey(source), source.sealedEvent]] : [])),
  )
  const battles = [...new Set(sources.flatMap((source) => ('battle' in source ? [source.battle.token] : [])))]
  const rosters = useQueries({ queries: ids.map((id) => sharedRosterQuery(id)) })
  const sealedEventRosters = useQueries({
    queries: [...sealedEvents.values()].map(({ token, eventToken, userId }) => sealedEventRosterQuery(token, eventToken, userId)),
  })
  const battleScreens = useQueries({ queries: battles.map((token) => battleQuery(token)) })
  const linkedRoster = (source: SessionRosterSource): { roster: CombatRoster | null; name: string } => {
    const entry = context?.rosters.find(({ key }) => key === sessionSourceKey(source))
    if (entry?.roster) return { roster: entry.roster, name: entry.label }
    if ('local' in source || gone(sessionSourceKey(source))) return { roster: null, name: '' }
    if ('id' in source) {
      const roster = rosters[ids.indexOf(source.id)]?.data
      return {
        roster: roster ? { ...roster, pickIndex: 0 } : null,
        name: entry?.label ?? (roster ? titled({ ...roster, unitCount: roster.picks.length }) : ''),
      }
    }
    if ('battle' in source) {
      const fielded = fieldedCombatRoster(battleScreens[battles.indexOf(source.battle.token)]?.data, source.battle.playerId)
      return { roster: fielded.roster, name: entry?.label ?? fielded.name }
    }
    const roster = sealedEventRosters[[...sealedEvents.keys()].indexOf(rosterSourceKey(source))]?.data
    return { roster: sealedCombatRoster(roster), name: entry?.label ?? roster?.name ?? '' }
  }
  const fieldedRoster = (side: SessionSide | null) => {
    if (!side?.roster) return undefined
    const { roster, name } = linkedRoster(side.roster)
    return savedRosterSide(side, roster, name) ?? undefined
  }
  const loading = [...rosters, ...sealedEventRosters, ...battleScreens].some((query) => query.isPending)
  return { sources, linkedRoster, fieldedRoster, held, gone, loading }
}
