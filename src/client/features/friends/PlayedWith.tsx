import { useInfiniteQuery, useQueries, useQuery, type QueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useState, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { chunks } from '../../../core/collections'
import { HOME_GROUPS_SHOWN } from '../../../core/group'
import type { BattleOutcome } from '../../../core/standings'
import { battleOutcomeStage } from '../../battleStage'
import { AvatarStack } from '../../components/AvatarStack'
import { formatAgo, useDateFormatting } from '../../dates'
import { battlesFrom, battlesQuery, friendshipsQuery, groupsQuery, homeGroupsQuery, meQuery, playerProfileQuery } from '../../queries'
import { nameColour } from '../../playerName'
import { useHydrated } from '../../useClientValue'
import { ABANDONED_AFTER, underWay } from '../battles/battle'
import { battleLine } from '../battles/battleLine'
import { useUnreadFriendPaths } from '../notifications/Notifications'
import { OnNow, type DueGame, type LiveGame } from './OnNow'

type Person = { id: string; name: string; image?: string | null; colour?: string | null }

type Form = readonly BattleOutcome[]

type Row = {
  key: string
  people: readonly Person[]
  name: string
  /** A friend's own; a group's name has none. */
  colour?: ReturnType<typeof nameColour>
  line: ReactNode
  /** Being played now, so the line stands out. */
  live: boolean
  form?: Form
  score?: string | null
  outcome?: BattleOutcome | null
  /** Null until they have played together. */
  at: number | null
  /** Something about them the reader hasn't seen. */
  unread: boolean
  link: { group: string } | { friend: string }
}

const LIVE_SHOWN = 2

export const recordLabel = ({ won, drawn, lost }: { won: number; drawn: number; lost: number }) =>
  drawn ? `${won}–${drawn}–${lost}` : `${won}–${lost}`

export const battlesWithQuery = (userId: string) => battlesQuery({ player: { in: [userId], out: [] } })

/** Everyone the reader plays with, one friend or several to a row, whoever they played last first, and the games on between them. */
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
  const unread = useUnreadFriendPaths(signedIn)
  const [since] = useState(() => Date.now() - ABANDONED_AFTER)
  if (!me) return { live: [], due: [], played: [], unplayed: [] }
  const battles = battlesFrom(feed.data)
  const friends = friendships?.friends ?? []
  const summary = new Map(summaries.flatMap(({ data }) => data ?? []).map((entry) => [entry.token, entry]))
  const records = new Map(profile?.record.opponents.map((opponent) => [opponent.id, opponent]))
  const latest = new Map(profile?.facets.opponents.map((facet) => [facet.value, facet.latest]))
  const isUnread = (path: string) => unread.some((opened) => opened === path || opened.startsWith(`${path}/`))

  const live = new Map<string, LiveGame>()
  const due: DueGame[] = []
  const groupRows = mine.map((group): Row => {
    const own = summary.get(group.token)
    const active = own?.active && underWay(own.active, since) ? own.active : null
    if (active) live.set(active.token, { battle: active, group: group.name })
    if (own?.fixture) due.push({ ...own.fixture, token: group.token, group: group.name })
    const shown = active ?? own?.latest
    const said = shown ? battleLine(shown, me.id) : null
    return {
      key: `group-${group.token}`,
      people: own?.members?.filter((member) => member.id !== me.id) ?? [{ id: group.token, name: group.name }],
      name: group.name,
      line: [active ? 'Playing now' : said?.text, own?.place ? `#${own.place.place} of ${own.place.of}` : null].filter(Boolean).join(' · '),
      live: Boolean(active),
      score: said?.score,
      outcome: said?.outcome,
      at: Math.max(group.lastBattleAt ?? 0, active?.lastActivity ?? 0) || null,
      unread: isUnread(`/groups/${encodeURIComponent(group.token)}`),
      link: { group: group.token },
    }
  })
  const friendRows = friends.map((friend): Row => {
    const together = battles.filter((battle) => battle.playerIds.includes(friend.id))
    const going = together.filter((battle) => underWay(battle, since))
    for (const battle of going) if (!live.has(battle.token)) live.set(battle.token, { battle })
    // One on now has its card above, which several friends may share, so their own rows keep to results.
    const last = together.find((battle) => battle.status === 'finished') ?? together[0]
    const current = Boolean(last && going.includes(last))
    const record = records.get(friend.id)
    const said = last ? battleLine(last, me.id, friend.id, current) : null
    return {
      key: friend.id,
      people: [friend],
      name: friend.name,
      colour: nameColour(friend),
      line: said?.text ?? (record?.battles ? `${recordLabel(record)} against them` : 'Played before'),
      live: current,
      form: said?.text ? undefined : record?.form,
      score: said?.score,
      outcome: said?.outcome,
      at: last?.lastActivity ?? latest.get(friend.id) ?? null,
      unread: isUnread(`/friends/${encodeURIComponent(friend.id)}`),
      link: { friend: friend.id },
    }
  })
  const rows = [...groupRows, ...friendRows]
  const rank = ({ battle }: LiveGame) => (battle.playerIds.includes(me.id) ? 2 : 0) + (battle.status === 'playing' ? 1 : 0)
  return {
    /** The reader's own before those they could watch, and games being played before those being set up. */
    live: [...live.values()]
      .toSorted((one, other) => rank(other) - rank(one) || other.battle.lastActivity - one.battle.lastActivity)
      .slice(0, LIVE_SHOWN),
    due: due.toSorted((one, other) => (one.deadline ?? Infinity) - (other.deadline ?? Infinity)),
    played: rows.filter((row) => row.at !== null).toSorted((one, other) => other.at! - one.at!),
    unplayed: rows.filter((row) => row.at === null),
  }
}

export function PlayedWith({ current }: { current?: string }) {
  const { data: me } = useQuery(meQuery())
  const { live, due, played, unplayed } = usePlayedWith()
  const props = (row: Row) => ({
    row,
    fromList: !current,
    current: current === ('group' in row.link ? row.link.group : row.link.friend),
  })
  const on = live.length + due.length > 0
  return (
    <>
      {on ? (
        <Part title="On now">
          <OnNow live={live} due={due} viewerId={me?.id} />
        </Part>
      ) : null}
      <div data-played-with>
        {played.length ? (
          <Part title={on || unplayed.length ? 'Recent' : undefined}>
            <ul className={cn('phone-bleed divide-y divide-edge border-b border-edge', (on || unplayed.length > 0) && 'border-t')}>
              {played.map((row) => (
                <li key={row.key}>
                  <PlayedRow {...props(row)} />
                </li>
              ))}
            </ul>
          </Part>
        ) : null}
        {unplayed.length ? (
          <Part title="Not played yet">
            <ul className="flex flex-wrap gap-1.5 pb-4 lg:px-4">
              {unplayed.map((row) => (
                <li key={row.key} className="max-w-full">
                  <UnplayedChip {...props(row)} />
                </li>
              ))}
            </ul>
          </Part>
        ) : null}
      </div>
    </>
  )
}

function Part({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section>
      {title ? <h2 className="pt-4 pb-2 text-xs font-bold text-dim lg:px-4">{title}</h2> : null}
      {children}
    </section>
  )
}

type RowProps = { row: Row; current: boolean; fromList: boolean }

function RowLink({ row, current, fromList, className, children }: RowProps & { className: string; children: ReactNode }) {
  const shared = { state: { fromFriends: fromList }, 'aria-current': current ? ('page' as const) : undefined, className }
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

function PlayedRow(props: RowProps) {
  const { row, current } = props
  const { date } = useDateFormatting()
  const hydrated = useHydrated()
  return (
    <RowLink
      {...props}
      className={cn(
        'flex min-h-16 min-w-0 items-center gap-3 bleed-px-2 py-2.5 transition-colors hover:bg-raised',
        current && 'bg-parchment/8',
      )}
    >
      <AvatarStack people={row.people} />
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-2">
          <span className="min-w-0 truncate text-[0.9375rem] leading-tight font-bold" style={row.colour}>
            {row.name}
          </span>
          {row.unread ? <Unread /> : null}
        </span>
        <span className="mt-1 flex min-w-0 items-center gap-2 text-xs">
          <span className={cn('min-w-0 truncate', row.live ? 'font-semibold text-parchment' : 'text-dim')}>{row.line}</span>
          {row.form?.length ? <FormDots form={row.form} /> : null}
        </span>
      </span>
      <span className="shrink-0 text-right">
        {row.score ? (
          <span className="flex items-baseline justify-end gap-1.5">
            {row.outcome ? (
              <span className={cn('text-2xs font-bold', battleOutcomeStage(row.outcome).tint)}>{battleOutcomeStage(row.outcome).name}</span>
            ) : null}
            <span className="figure text-lg leading-none text-bone">{row.score}</span>
          </span>
        ) : null}
        <span className="mt-1 block text-2xs text-faint">{hydrated ? formatAgo(row.at!) : date(row.at!)}</span>
      </span>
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

function UnplayedChip(props: RowProps) {
  const { row, current } = props
  return (
    <RowLink
      {...props}
      className={cn(
        'flex min-h-10 min-w-0 items-center gap-2 rounded-lg border border-edge py-1 pr-3 pl-2 text-sm font-semibold transition-colors hover:bg-raised',
        current && 'bg-parchment/8',
      )}
    >
      <AvatarStack people={row.people.slice(0, 1)} className="size-6 text-2xs" />
      <span className="min-w-0 truncate" style={row.colour}>
        {row.name}
      </span>
      {row.unread ? <Unread /> : null}
    </RowLink>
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
  const accepted = groups.filter((group) => group.ownMember?.status === 'accepted').map((group) => group.token)
  await Promise.all(
    chunks(accepted, HOME_GROUPS_SHOWN).map((tokens) =>
      queryClient.query({ ...homeGroupsQuery(tokens), staleTime: 'static' }).catch(() => null),
    ),
  )
}
