import { useInfiniteQuery, useQueries, useQuery, type QueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useState, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { chunks } from '../../../core/collections'
import { HOME_GROUPS_SHOWN } from '../../../core/group'
import { AvatarStack } from '../../components/AvatarStack'
import { formatAgo, useDateFormatting, useMoment } from '../../dates'
import { battlesFrom, battlesQuery, friendshipsQuery, groupsQuery, homeGroupsQuery, meQuery, playerProfileQuery } from '../../queries'
import { nameColour } from '../../playerName'
import { useHydrated } from '../../useClientValue'
import { ABANDONED_AFTER, underWay } from '../battles/battle'
import { battleLine } from '../battles/battleLine'

type Person = { id: string; name: string; image?: string | null; colour?: string | null }

type Row = {
  key: string
  people: readonly Person[]
  name: ReactNode
  line: ReactNode
  /** Something waits on the reader, so the line stands out. */
  waiting: boolean
  at: number | null
  /** Places a group nobody has played in yet by when it was made, so a new one lists first. */
  since?: number
  side?: string
  link: { group: string } | { friend: string }
}

export const recordLabel = ({ won, drawn, lost }: { won: number; drawn: number; lost: number }) =>
  drawn ? `${won}–${drawn}–${lost}` : `${won}–${lost}`

export const battlesWithQuery = (userId: string) => battlesQuery({ player: { in: [userId], out: [] } })

/** Everyone the reader plays with, one friend or several to a row, whoever they played last first. */
export function usePlayedWith() {
  const { data: me } = useQuery(meQuery())
  const signedIn = Boolean(me)
  const { data: friendships } = useQuery({ ...friendshipsQuery(), enabled: signedIn })
  const { data: groups = [] } = useQuery({ ...groupsQuery(), enabled: signedIn })
  const { data: profile } = useQuery({ ...playerProfileQuery(me?.id ?? ''), enabled: signedIn })
  const feed = useInfiniteQuery({ ...battlesQuery(), enabled: signedIn })
  const mine = groups.filter((group) => group.ownMember?.status === 'accepted')
  const accepted = mine.map((group) => group.token)
  const summaries = useQueries({
    queries: chunks(accepted, HOME_GROUPS_SHOWN).map((tokens) => ({ ...homeGroupsQuery(tokens), enabled: signedIn })),
  })
  const moment = useMoment()
  const [since] = useState(() => Date.now() - ABANDONED_AFTER)
  if (!me) return []
  const battles = battlesFrom(feed.data)
  const summary = new Map(summaries.flatMap(({ data }) => data ?? []).map((entry) => [entry.token, entry]))
  const records = new Map(profile?.record.opponents.map((opponent) => [opponent.id, opponent]))
  const latest = new Map(profile?.facets.opponents.map((facet) => [facet.value, facet.latest]))

  const groupRows = mine.map((group): Row => {
    const own = summary.get(group.token)
    const active = own?.active && underWay(own.active, since) ? own.active : null
    const waiting = Boolean(active || own?.fixture)
    const line = active
      ? battleLine(active, me.id)
      : own?.fixture
        ? `Your next game: ${own.fixture.opponent}${own.fixture.deadline ? ` · due ${moment(own.fixture.deadline)}` : ''}`
        : own?.latest
          ? battleLine(own.latest, me.id)
          : 'No battles yet'
    return {
      key: `group-${group.token}`,
      people: own?.members?.filter((member) => member.id !== me.id) ?? [{ id: group.token, name: group.name }],
      name: group.name,
      line,
      waiting,
      at: Math.max(group.lastBattleAt ?? 0, active?.lastActivity ?? 0) || null,
      since: group.createdAt,
      side: own?.place ? `#${own.place.place} of ${own.place.of}` : undefined,
      link: { group: group.token },
    }
  })
  const friendRows = (friendships?.friends ?? []).map((friend): Row => {
    const last = battles.find((battle) => battle.playerIds.includes(friend.id))
    const waiting = Boolean(last && underWay(last, since))
    const record = records.get(friend.id)
    const at = last?.lastActivity ?? latest.get(friend.id) ?? null
    return {
      key: friend.id,
      people: [friend],
      name: <span style={nameColour(friend)}>{friend.name}</span>,
      line: last ? battleLine(last, me.id, friend.id, waiting) : at ? 'Played before' : 'No battles yet',
      waiting,
      at,
      side: record?.battles ? recordLabel(record) : undefined,
      link: { friend: friend.id },
    }
  })
  return [...groupRows, ...friendRows].toSorted((one, other) => (other.at ?? other.since ?? 0) - (one.at ?? one.since ?? 0))
}

export function PlayedWith({ current }: { current?: string }) {
  const rows = usePlayedWith()
  return (
    <ul data-played-with className="phone-bleed divide-y divide-edge border-b border-edge">
      {rows.map((row) => (
        <li key={row.key}>
          <PlayedWithRow row={row} fromList={!current} current={current === ('group' in row.link ? row.link.group : row.link.friend)} />
        </li>
      ))}
    </ul>
  )
}

function PlayedWithRow({ row, current, fromList }: { row: Row; current: boolean; fromList: boolean }) {
  const { date } = useDateFormatting()
  const hydrated = useHydrated()
  const className = cn(
    'flex min-h-16 min-w-0 items-center gap-3 bleed-px-2 py-2.5 transition-colors hover:bg-raised',
    current && 'bg-parchment/8',
  )
  const content = (
    <>
      <AvatarStack people={row.people} />
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-baseline gap-2">
          <span className="min-w-0 flex-1 truncate text-[0.9375rem] leading-tight font-bold">{row.name}</span>
          {row.at ? <span className="shrink-0 text-2xs text-faint">{hydrated ? formatAgo(row.at) : date(row.at)}</span> : null}
        </span>
        <span className="mt-1 flex min-w-0 items-baseline gap-2 text-xs">
          <span
            className={cn('min-w-0 flex-1 truncate', row.waiting ? 'font-semibold text-parchment' : row.at ? 'text-dim' : 'text-faint')}
          >
            {row.line}
          </span>
          {row.side ? <span className="readout shrink-0 text-2xs text-dim">{row.side}</span> : null}
        </span>
      </span>
    </>
  )
  const state = { fromFriends: fromList }
  return 'group' in row.link ? (
    <Link
      to="/groups/$token"
      params={{ token: row.link.group }}
      state={state}
      aria-current={current ? 'page' : undefined}
      className={className}
    >
      {content}
    </Link>
  ) : (
    <Link
      to="/friends/$userId"
      params={{ userId: row.link.friend }}
      state={state}
      aria-current={current ? 'page' : undefined}
      className={className}
    >
      {content}
    </Link>
  )
}

/** Read with the page, so the list arrives whole; each part missing only leaves its own rows out. */
export async function loadPlayedWith(queryClient: QueryClient) {
  const me = await queryClient.query({ ...meQuery(), staleTime: 'static' })
  if (!me) return
  const [groups] = await Promise.all([
    queryClient.query({ ...groupsQuery(), staleTime: 'static' }).catch(() => []),
    queryClient.query({ ...friendshipsQuery(), staleTime: 'static' }).catch(() => null),
    queryClient.infiniteQuery({ ...battlesQuery(), staleTime: 'static' }).catch(() => null),
  ])
  const accepted = groups.filter((group) => group.ownMember?.status === 'accepted').map((group) => group.token)
  await Promise.all(
    chunks(accepted, HOME_GROUPS_SHOWN).map((tokens) =>
      queryClient.query({ ...homeGroupsQuery(tokens), staleTime: 'static' }).catch(() => null),
    ),
  )
}
