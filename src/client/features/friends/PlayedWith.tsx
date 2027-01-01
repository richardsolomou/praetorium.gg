import { useInfiniteQuery, useQueries, useQuery, type QueryClient } from '@tanstack/react-query'
import { Link, useRouter } from '@tanstack/react-router'
import { ChevronRight } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { chunks } from '../../../core/collections'
import { byLatestGame, HOME_GROUPS_SHOWN } from '../../../core/group'
import type { BattleOutcome } from '../../../core/standings'
import { AvatarStack } from '../../components/AvatarStack'
import { SectionHeading } from '../../components/SectionHeading'
import { TimeAgo } from '../../components/TimeAgo'
import { useDateFormatting } from '../../dates'
import { battlesFrom, battlesQuery, friendshipsQuery, groupsQuery, homeGroupsQuery, meQuery, playerProfileQuery } from '../../queries'
import { nameColour } from '../../playerName'
import { countLabel } from '../../text'
import { afterInitialScreen, usableConnection } from '../../offline/background'
import { ABANDONED_AFTER, underWay, type Battle } from '../battles/battle'
import { type BattleLine, battleLine } from '../battles/battleLine'
import { useUnreadFriendPaths } from '../notifications/Notifications'

type Person = { id: string; name: string; image?: string | null; colour?: string | null }

type Form = readonly BattleOutcome[]

type Row = {
  key: string
  people: readonly Person[]
  name: string
  /** A friend's own; a group's name has none. */
  colour?: ReturnType<typeof nameColour>
  /** Empty when there is nothing the reader can be sure of to say. */
  line: string
  /** Being played now or waiting on the reader, so the line stands out. */
  waiting: boolean
  /** Where the reader stands with them; absent while it loads, before a result, and for a group that has not placed them. */
  standing?: { figure: string; detail: string }
  /** Null until they have played together. */
  at: number | null
  /** Something about them the reader hasn't seen. */
  unread: boolean
  link: { group: string } | { friend: string }
}

const RESULT = { won: 'You won', drawn: 'You drew', lost: 'You lost' } as const

const NONE = 'No battles yet'

/** How a battle went. A duel with the friend leaves `text` out, so the reader's result says it. */
const resultLine = ({ text, score, outcome }: BattleLine) => [text ?? (outcome ? RESULT[outcome] : null), score].filter(Boolean).join(' ')

/** Said the same for everyone in the battle, however many of the reader's friends share it. */
const goingLine = (battle: Battle) => (battle.status === 'playing' ? 'Playing now' : 'Setting up a battle')

export const recordLabel = ({ won, drawn, lost }: { won: number; drawn: number; lost: number }) =>
  drawn ? `${won}–${drawn}–${lost}` : `${won}–${lost}`

export const battlesWithQuery = (userId: string) => battlesQuery({ player: { in: [userId], out: [] } })

/** Everyone the reader plays with, one friend or several to a row, whoever they played last first. */
export function usePlayedWith() {
  const { data: me } = useQuery(meQuery())
  const signedIn = Boolean(me)
  const { data: friendships } = useQuery({ ...friendshipsQuery(), enabled: signedIn })
  const { data: groups = [] } = useQuery({ ...groupsQuery(), enabled: signedIn })
  const { data: profile, isLoading: profileLoading } = useQuery({ ...playerProfileQuery(me?.id ?? ''), enabled: signedIn })
  const feed = useInfiniteQuery({ ...battlesQuery(), enabled: signedIn })
  // In this order the first of them are the ones the Battles page reads, so the two share that read.
  const mine = groups.filter((group) => group.ownMember?.status === 'accepted').toSorted(byLatestGame)
  const accepted = mine.map((group) => group.token)
  const summaries = useQueries({
    queries: chunks(accepted, HOME_GROUPS_SHOWN).map((tokens) => ({ ...homeGroupsQuery(tokens), enabled: signedIn })),
  })
  const unread = useUnreadFriendPaths(signedIn)
  const { date } = useDateFormatting()
  const [since] = useState(() => Date.now() - ABANDONED_AFTER)
  if (!me) return { played: [], unplayed: [], playedAt: () => null, loading: false }
  const battles = battlesFrom(feed.data)
  // Only the whole feed can show a friend was never played: the profile reads just the latest battles.
  const wholeFeed = feed.isSuccess && !feed.hasNextPage
  const friends = friendships?.friends ?? []
  const summary = new Map(summaries.flatMap(({ data }) => data ?? []).map((entry) => [entry.token, entry]))
  const records = new Map(profile?.record.opponents.map((opponent) => [opponent.id, opponent]))
  const latest = new Map(profile?.facets.opponents.map((facet) => [facet.value, facet.latest]))
  const playedTogether = (id: string) => {
    const together = battles.filter((battle) => battle.playerIds.includes(id))
    const going = together.filter((battle) => underWay(battle, since))
    const active = going.find((battle) => battle.status === 'playing') ?? going[0]
    const last = active ?? together[0]
    // A game still under way is what the row shows, but one finished since was played later.
    return { active, last, at: Math.max(0, ...together.map((battle) => battle.lastActivity)) || (latest.get(id) ?? null) }
  }
  const isUnread = (path: string) => unread.some((opened) => opened === path || opened.startsWith(`${path}/`))

  const groupRows = mine.map((group): Row => {
    const own = summary.get(group.token)
    const active = own?.active && underWay(own.active, since) ? own.active : null
    const fixture = active ? null : own?.fixture
    const due = fixture?.deadline ? ` · ${fixture.overdue ? 'was due' : 'due'} ${date(fixture.deadline)}` : ''
    const shown = fixture ? null : (active ?? own?.latest)
    const said = shown ? battleLine(shown, me.id) : null
    // `lastBattleAt` is when a battle was made; a friend's row goes by its last activity, so this one must too.
    const at = Math.max(group.lastBattleAt ?? 0, own?.active?.lastActivity ?? 0, own?.latest?.lastActivity ?? 0) || null
    return {
      key: `group-${group.token}`,
      people: own?.members?.filter((member) => member.id !== me.id) ?? [{ id: group.token, name: group.name }],
      name: group.name,
      // The group's own last battle counts all of its battles, so with none it has not played.
      line: fixture ? `Your next game: ${fixture.opponent}${due}` : active ? goingLine(active) : said ? resultLine(said) : at ? '' : NONE,
      waiting: Boolean(active || fixture),
      standing: own?.place ? { figure: `#${own.place.place}`, detail: `of ${own.place.of}` } : undefined,
      at,
      unread: isUnread(`/groups/${encodeURIComponent(group.token)}`),
      link: { group: group.token },
    }
  })
  const friendRows = friends.map((friend): Row => {
    const { active, last, at } = playedTogether(friend.id)
    const record = records.get(friend.id)
    const said = last ? battleLine(last, me.id, friend.id) : null
    return {
      key: friend.id,
      people: [friend],
      name: friend.name,
      colour: nameColour(friend),
      line: active ? goingLine(active) : said ? resultLine(said) : at === null && wholeFeed ? NONE : '',
      waiting: Boolean(active),
      // The record reads only a player's latest battles, so a friend missing from it may still have been faced: never 0–0.
      standing: record?.battles ? { figure: recordLabel(record), detail: countLabel(record.battles, 'battle') } : undefined,
      at,
      unread: isUnread(`/friends/${encodeURIComponent(friend.id)}`),
      link: { friend: friend.id },
    }
  })
  // A battle played in a group counts for both, and the group it was played in comes first.
  const rows = [...groupRows, ...friendRows]
  return {
    played: rows
      .filter((row) => row.at !== null || row.waiting)
      .toSorted((one, other) => (other.at ?? Infinity) - (one.at ?? Infinity) || 0),
    unplayed: rows.filter((row) => row.at === null && !row.waiting),
    /** When the reader last played somebody, friend or not. */
    playedAt: (id: string) => playedTogether(id).at,
    /** Whether a first read that the order rests on is still under way; one that failed is not. */
    loading: feed.isLoading || profileLoading,
  }
}

/** The rows most likely to be pressed, whose pages load once the list has settled so they open at once. */
const ROWS_PRELOADED = 3
/** Long enough that a press made as the list appears has the connection to itself. */
const ROWS_PRELOADED_AFTER_MS = 1_000

function usePreloadedRows(rows: readonly Row[]) {
  const router = useRouter()
  const first = rows.slice(0, ROWS_PRELOADED).map(({ link }) => link)
  const links = JSON.stringify(first)
  useEffect(
    () =>
      afterInitialScreen(
        router,
        () => {
          if (!usableConnection()) return
          for (const link of JSON.parse(links) as typeof first)
            void (
              'group' in link
                ? router.preloadRoute({ to: '/groups/$token', params: { token: link.group } })
                : router.preloadRoute({ to: '/friends/$userId', params: { userId: link.friend } })
            ).catch(() => undefined)
        },
        ROWS_PRELOADED_AFTER_MS,
      ),
    [links, router],
  )
}

/** Groups over friends, each under its own heading and up to `limit` of each. With no groups, whatever holds it names the friends. */
export function GroupsAndFriends({
  played,
  unplayed,
  limit = Infinity,
}: {
  played: readonly Row[]
  unplayed: readonly Row[]
  limit?: number
}) {
  usePreloadedRows(played)
  const rows = [...played, ...unplayed]
  const groups = rows.filter((row) => 'group' in row.link).slice(0, limit)
  const friends = rows.filter((row) => 'friend' in row.link).slice(0, limit)
  if (!groups.length) return <Rows rows={friends} />
  return (
    <div className="space-y-8">
      <section>
        <SectionHeading title="Groups" />
        <Rows rows={groups} />
      </section>
      {friends.length ? (
        <section>
          <SectionHeading title="Friends" />
          <Rows rows={friends} />
        </section>
      ) : null}
    </div>
  )
}

function Rows({ rows }: { rows: readonly Row[] }) {
  return (
    <ul data-played-with className="phone-bleed divide-y divide-edge border-b border-edge">
      {rows.map((row) => (
        <li key={row.key}>
          <PlayedRow row={row} />
        </li>
      ))}
    </ul>
  )
}

function RowLink({ row, className, children }: { row: Row; className: string; children: ReactNode }) {
  const shared = { state: { fromFriends: true }, className }
  return 'group' in row.link ? (
    <Link to="/groups/$token" params={{ token: row.link.group }} {...shared}>
      {children}
    </Link>
  ) : (
    <Link to="/friends/$userId" params={{ userId: row.link.friend }} {...shared}>
      {children}
    </Link>
  )
}

const Unread = () => (
  <>
    <span aria-hidden className="size-2 shrink-0 rounded-full bg-unread" />
    <span className="sr-only">Something new</span>
  </>
)

/** Says "You vs" a friend, as a name alone reads as a link to their profile. */
function PlayedRow({ row }: { row: Row }) {
  const at = row.waiting ? null : row.at
  return (
    <RowLink row={row} className="flex min-h-16 min-w-0 items-center gap-3 bleed-px-2 py-2.5 transition-colors hover:bg-raised">
      <AvatarStack people={row.people} />
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-2">
          <span className="min-w-0 truncate text-[0.9375rem] leading-tight font-bold">
            {'friend' in row.link ? <span className="font-medium text-dim">You vs </span> : null}
            <span style={row.colour}>{row.name}</span>
          </span>
          {row.unread ? <Unread /> : null}
        </span>
        {row.line || at !== null ? (
          <span className={cn('mt-1 block truncate text-xs', row.waiting ? 'font-semibold text-parchment' : 'text-dim')}>
            {row.line}
            {row.line && at !== null ? ' · ' : null}
            {at === null ? null : <TimeAgo at={at} />}
          </span>
        ) : null}
      </span>
      {row.standing ? (
        <span className="shrink-0 text-right">
          <span className="figure block text-lg leading-none text-bone">{row.standing.figure}</span>
          <span className="mt-1 block text-2xs text-faint">{row.standing.detail}</span>
        </span>
      ) : null}
      <ChevronRight className="-ml-1 size-4 shrink-0 text-faint" aria-hidden />
    </RowLink>
  )
}

/** The record beside it says the same in numbers, so the dots are only for the eye. */
export function FormDots({ form }: { form: Form }) {
  return (
    <span aria-hidden className="flex shrink-0 gap-1">
      {form.map((result, index) => (
        <span
          // oxlint-disable-next-line react/no-array-index-key -- A result is its place in the run, oldest first.
          key={index}
          className={cn(
            'size-1.5 rounded-full',
            result === 'won' ? 'bg-achieved' : result === 'lost' ? 'inset-ring-1 inset-ring-faint' : 'bg-faint',
          )}
        />
      ))}
    </span>
  )
}

/** Read with the page, so the list arrives whole; each part missing only leaves its own rows out. */
export async function loadPlayedWith(queryClient: QueryClient) {
  const me = await queryClient.query({ ...meQuery(), staleTime: 'static' })
  if (!me) return
  const [groups] = await Promise.all([
    queryClient.query({ ...groupsQuery(), staleTime: 'static' }).catch(() => []),
    queryClient.query({ ...friendshipsQuery(), staleTime: 'static' }).catch(() => null),
    queryClient.query({ ...playerProfileQuery(me.id), staleTime: 'static' }).catch(() => null),
    queryClient.infiniteQuery({ ...battlesQuery(), staleTime: 'static' }).catch(() => null),
  ])
  const accepted = groups
    .filter((group) => group.ownMember?.status === 'accepted')
    .toSorted(byLatestGame)
    .map((group) => group.token)
  await Promise.all(
    chunks(accepted, HOME_GROUPS_SHOWN).map((tokens) =>
      queryClient.query({ ...homeGroupsQuery(tokens), staleTime: 'static' }).catch(() => null),
    ),
  )
}
