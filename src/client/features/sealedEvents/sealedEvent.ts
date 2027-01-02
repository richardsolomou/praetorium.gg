import { useQueryClient } from '@tanstack/react-query'
import {
  alliedSealedEventRosterLimit,
  effectiveSealedEventAllowances,
  isNonMatchedPlayAllowance,
  sealedEventAllowanceOptions,
  sealedEventSeatPoints,
  sealedEventTitle,
  type SealedEventAllowance,
  type SealedEventEntryView,
} from '../../../core/sealedEvent'
import { pointsLabel } from '../../../core/battleFormat'
import type { TableShape } from '../../../core/tableShape'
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
type EntrantGrouping<T> = { key: string; title?: string; detail?: string; teamId?: string; entries: T[] }

export function entrantGroups<T extends Pick<SealedEventEntryView, 'teamId' | 'status' | 'requiredLimit'>>(
  sealedEvent: Pick<SealedEvent, 'format' | 'rosterLimit' | 'soloPoints' | 'allyPoints'>,
  accepted: readonly T[],
  names: (members: T[]) => string,
): EntrantGrouping<T>[] {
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

type NamedEvent = {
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

export const eventLink = (sealedEvent: { token: string; group: { token: string } }) =>
  ({ to: '/groups/$token/games/$game', params: { token: sealedEvent.group.token, game: sealedEvent.token } }) as const
