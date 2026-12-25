import { useQueryClient } from '@tanstack/react-query'
import {
  alliedSealedEventRosterLimit,
  effectiveSealedEventAllowances,
  isNonMatchedPlayAllowance,
  sealedEventAllowanceOptions,
  sealedEventTableShape,
  sealedEventRegistrationFull,
  sealedEventSeatPoints,
  sealedEventTitle,
  type SealedEventAdmission,
  type SealedEventAllowance,
  type SealedEventEntryView,
  type SealedEventStage,
} from '../../../core/sealedEvent'
import { pointsLabel } from '../../../core/battle'
import { TABLE_SHAPE_LABELS, type TableShape } from '../../../core/tableShape'
import type { openSealedEvent } from '../../functions'
import { sealedEventReadsKey, sealedEventsKey, outdatedSealedEventEntriesKey } from '../../queries'
import { AFTER_WRITE } from '../../productSignals'
import { formatList } from '../../text'
import { groupBy } from '../../../core/collections'

export type SealedEvent = NonNullable<Awaited<ReturnType<typeof openSealedEvent>>>

export function useSealedEventRefresh(token: string) {
  const queryClient = useQueryClient()
  return async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: sealedEventReadsKey(token) }, AFTER_WRITE),
      queryClient.invalidateQueries({ queryKey: sealedEventsKey() }, AFTER_WRITE),
      queryClient.invalidateQueries({ queryKey: outdatedSealedEventEntriesKey() }, AFTER_WRITE),
    ])
  }
}

/** Falls back for a team the event no longer lists. */
export const squadName = (squads: readonly { id: string; name: string }[], squadId: string | null) =>
  squads.find((squad) => squad.id === squadId)?.name ?? 'A team'

/** What players call a sealed event: a group's is its casual hidden-list game, never a tournament. */
export function sealedEventNoun(sealedEvent: { group?: unknown }) {
  return sealedEvent.group
    ? ({ noun: 'hidden-list game', Noun: 'Hidden-list game' } as const)
    : ({ noun: 'tournament', Noun: 'Tournament' } as const)
}

export function namesPhrase(names: string[]) {
  if (names.length <= 3) return formatList(names)
  return `${names.slice(0, 2).join(', ')} and ${names.length - 2} others`
}

export function soloOrAllied(sealedEvent: Pick<SealedEvent, 'format' | 'rosterLimit'>, entry: Pick<SealedEventEntryView, 'requiredLimit'>) {
  if (sealedEvent.format !== '2v1' || sealedEvent.rosterLimit === null || entry.requiredLimit === null) return null
  if (entry.requiredLimit === sealedEvent.rosterLimit) return 'solo'
  return entry.requiredLimit === alliedSealedEventRosterLimit(sealedEvent.rosterLimit) ? 'allied' : null
}

/** In the order their first member joined. */
export function doublesTeams<T extends Pick<SealedEventEntryView, 'teamId' | 'status'>>(entries: readonly T[]) {
  const teams = groupBy(
    entries.filter((entry) => entry.status === 'accepted' && entry.teamId),
    (entry) => entry.teamId!,
  )
  return [...teams].map(([id, members]) => ({ id, members }))
}

function sideGroups(
  sealedEvent: Pick<SealedEvent, 'rosterLimit' | 'soloPoints' | 'allyPoints'>,
): Record<'solo' | 'allied' | 'unsized', { title: string; detail?: string }> {
  const ally = sealedEventSeatPoints(sealedEvent, false) ?? 0
  return {
    solo: { title: `Solo · ${pointsLabel(sealedEventSeatPoints(sealedEvent, true) ?? 0)}`, detail: 'Plays alone against a pair.' },
    allied: {
      title: `Allied · ${pointsLabel(ally * 2)} shared`,
      detail: 'Plays beside another ally, splitting the points between them.',
    },
    unsized: { title: 'Waiting for a size' },
  }
}

/** `teamId` marks a pair; a duel is one untitled run. */
type EntrantGrouping<T> = { key: string; title?: string; detail?: string; teamId?: string; squadId?: string; entries: T[] }

/** Shared by the entrant list, the organizer and the revealed rosters, so a pairing reads the same everywhere. */
export function entrantGroups<T extends Pick<SealedEventEntryView, 'teamId' | 'squadId' | 'status' | 'requiredLimit'>>(
  sealedEvent: Pick<SealedEvent, 'format' | 'rosterLimit' | 'soloPoints' | 'allyPoints' | 'sharedPoints' | 'teams' | 'squads'>,
  accepted: readonly T[],
  names: (members: T[]) => string,
): EntrantGrouping<T>[] {
  const { teams } = sealedEvent
  if (teams)
    return [
      ...sealedEvent.squads.map((squad) => {
        const entries = accepted.filter((entry) => entry.squadId === squad.id)
        return {
          key: `squad-${squad.id}`,
          title: squad.name,
          detail: entries.length < teams.size ? `${entries.length} of ${teams.size} players` : names(entries),
          squadId: squad.id,
          entries,
        }
      }),
      { key: 'unteamed', title: 'Not on a team yet', entries: accepted.filter((entry) => !entry.squadId) },
    ].filter((group) => group.entries.length)
  const pairs = (entries: readonly T[], prefix: string, keyPrefix: string) =>
    doublesTeams(entries).map((team, index) => ({
      key: `${keyPrefix}-${index + 1}`,
      title: `${prefix} ${index + 1}`,
      detail: names(team.members),
      teamId: team.id,
      entries: team.members,
    }))
  if (sealedEvent.format === '2v2')
    return [
      ...pairs(accepted, 'Team', 'team'),
      { key: 'unpaired', title: 'Waiting for a teammate', entries: accepted.filter((entry) => !entry.teamId) },
    ].filter((group) => group.entries.length)
  if (sealedEvent.format !== '2v1') return [{ key: 'all', entries: [...accepted] }]
  const sides = sideGroups(sealedEvent)
  const on = (side: 'solo' | 'allied' | 'unsized') => accepted.filter((entry) => (soloOrAllied(sealedEvent, entry) ?? 'unsized') === side)
  const allied = on('allied')
  return [
    { key: 'solo', ...sides.solo, entries: on('solo') },
    ...pairs(allied, 'Allied pair', 'pair'),
    { key: 'allied', ...sides.allied, entries: allied.filter((entry) => !entry.teamId) },
    { key: 'unsized', ...sides.unsized, entries: on('unsized') },
  ].filter((group) => group.entries.length)
}

export type EntryStep = { label: string; state: 'done' | 'current' | 'upcoming' }

/** `assign` is the 2v1 size or doubles team, which a duel skips. */
export type EntryStage = 'join' | 'assign' | 'seal' | 'reveal' | 'play'

/** Takes the stage the status card decided, so the two never disagree. */
export function entryProgress(sealedEvent: Pick<SealedEvent, 'format' | 'group' | 'teams'>, stage: EntryStage): EntryStep[] {
  const assignment = sealedEvent.teams
    ? 'Join a team'
    : sealedEvent.format === '2v1'
      ? 'Play solo or get an ally'
      : sealedEvent.format === '2v2'
        ? 'Get paired with a teammate'
        : null
  const stages: { stage: EntryStage; label: string }[] = [
    { stage: 'join', label: `Join the ${sealedEventNoun(sealedEvent).noun}` },
    ...(assignment ? [{ stage: 'assign' as const, label: assignment }] : []),
    { stage: 'seal', label: 'Seal your roster' },
    { stage: 'reveal', label: 'Rosters revealed' },
    { stage: 'play', label: 'Play your games' },
  ]
  const current = stages.findIndex((candidate) => candidate.stage === stage)
  return stages.map(({ label }, index) => ({ label, state: index < current ? 'done' : index === current ? 'current' : 'upcoming' }))
}

type Host = { tournament: { admission: SealedEventAdmission; playerLimit: number | null } | null }

/** A hidden-list game lets its group's members straight in, with no limit. */
export function entryRules({ tournament }: Host) {
  return { admission: tournament?.admission ?? ('automatic' as const), playerLimit: tournament?.playerLimit ?? null }
}

export function organizerName(sealedEvent: { tournament: { ownerName: string } | null; group: { name: string } | null }) {
  return sealedEvent.tournament?.ownerName ?? sealedEvent.group?.name ?? ''
}

type NamedEvent = {
  tournament: { name: string } | null
  group: { name: string } | null
  format?: TableShape | null
  rosterLimit?: number | null
  pointsBudget?: number | null
  soloPoints?: number | null
  allyPoints?: number | null
  sharedPoints?: boolean
}

/** For where the event's group is in view. */
export const eventName = (event: NamedEvent) => namedEvent(event, false)

/** For where the event's group is not in view, such as Home or an invite. */
export const eventFullName = (event: NamedEvent) => namedEvent(event, true)

function namedEvent(event: NamedEvent, withGroup: boolean) {
  return sealedEventTitle(
    {
      tournament: event.tournament,
      group: event.group,
      format: event.format ?? null,
      rosterLimit: event.rosterLimit ?? null,
      pointsBudget: event.pointsBudget,
      soloPoints: event.soloPoints,
      allyPoints: event.allyPoints,
      sharedPoints: event.sharedPoints,
    },
    { withGroup },
  )
}

/** An older event reads as what it accepts in effect; null for one that fixed no format. */
export function sealedEventAllowances(sealedEvent: {
  format: TableShape | null
  rosterLimit: number | null
  allowances: readonly SealedEventAllowance[] | null
}) {
  if (!sealedEvent.format || !sealedEvent.rosterLimit) return null
  const allowed = effectiveSealedEventAllowances(sealedEvent.format, sealedEvent.rosterLimit, sealedEvent.allowances)
  const chosen = sealedEventAllowanceOptions(sealedEvent.format, sealedEvent.rosterLimit).filter((option) => allowed.includes(option.id))
  const datasheets = chosen.filter((option) => isNonMatchedPlayAllowance(option.id)).map((option) => option.label)
  const off = chosen.filter((option) => !isNonMatchedPlayAllowance(option.id)).map((option) => option.label)
  return (
    [datasheets.length ? `${formatList(datasheets)} allowed` : null, off.length ? `Restrictions off: ${off.join(', ')}` : null]
      .filter(Boolean)
      .join(' · ') || 'Matched play'
  )
}

export function sealedEventPlayers(sealedEvent: Host, accepted: number) {
  const { playerLimit } = entryRules(sealedEvent)
  return `${accepted}${playerLimit ? ` of ${playerLimit}` : ''} ${accepted === 1 && !playerLimit ? 'player' : 'players'}`
}

export function sealedEventPhase(sealedEvent: Host & { revealedAt: number | null }, accepted: number, occupied: number) {
  if (sealedEvent.revealedAt) return { label: 'Rosters revealed', tint: 'text-achieved' }
  return sealedEventRegistrationFull(entryRules(sealedEvent), accepted, occupied)
    ? { label: 'Registration full', tint: 'text-dim' }
    : { label: 'Registration open', tint: 'text-parchment' }
}

/**
 * A player reads one only once their side can start a battle, since the status card and the readiness panel carry the earlier
 * steps.
 */
export function sealedEventNextStep(
  stage: SealedEventStage,
  viewer: { organizer: boolean; canPlay: boolean },
  sealedEvent: Pick<SealedEvent, 'format' | 'group'>,
) {
  const shape = sealedEventTableShape(sealedEvent.format)
  if (viewer.organizer)
    return {
      empty: 'Copy the invite link and send it to your players.',
      approving: 'Answer the requests waiting below.',
      recruiting: 'Share the invite link. This format needs more players before you can reveal.',
      sizing: 'Size players below: at least one solo and two allied.',
      pairing: `Pair ${shape === '2v1' ? 'the allies' : 'players into teams'} below.`,
      forming: 'Players start and join teams below. Every team must be full before you can reveal.',
      sealing: 'Players seal their rosters. Nobody sees another list, you included, until the reveal.',
      choosing: 'Each team chooses its Force Disposition. Then you can reveal the rosters.',
      ready: 'Reveal the rosters. That opens every list at once and closes entry.',
      playing: 'Players start their battles from this page. Finished ones fill the results table.',
      results: `To play again with fresh rosters, start a new ${sealedEventNoun(sealedEvent).noun}.`,
    }[stage]
  return (stage === 'playing' || stage === 'results') && viewer.canPlay
    ? `Start a ${TABLE_SHAPE_LABELS[shape].count} battle from your card. Finished battles fill the results table.`
    : null
}

export function eventPath(sealedEvent: { token: string; group?: { token: string } | null }) {
  return sealedEvent.group ? `/groups/${sealedEvent.group.token}/games/${sealedEvent.token}` : `/tournaments/${sealedEvent.token}`
}

export function eventLink(sealedEvent: { token: string; group?: { token: string } | null }, search: { start?: true; choose?: true } = {}) {
  return sealedEvent.group
    ? ({ to: '/groups/$token/games/$game', params: { token: sealedEvent.group.token, game: sealedEvent.token }, search } as const)
    : ({ to: '/tournaments/$token', params: { token: sealedEvent.token }, search } as const)
}

export function ownEntryStatus(entry: { status: 'pending' | 'accepted' | 'rejected'; submitted: boolean }, revealed: boolean) {
  if (entry.status === 'pending') return { label: 'Waiting for approval', tint: 'text-dim' }
  if (entry.status === 'rejected') return { label: 'Not in this tournament', tint: 'text-faint' }
  if (entry.submitted)
    return revealed ? { label: 'Rosters revealed', tint: 'text-achieved' } : { label: 'Your roster is sealed', tint: 'text-achieved' }
  return revealed ? { label: 'No roster', tint: 'text-faint' } : { label: 'Seal your roster', tint: 'text-discarded' }
}
