import { useMutation, useQueries } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { ArrowRight, Check, ListChecks, Play, Swords } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { GROUP_LEAGUE_PLAYERS_MIN, leagueFixtureUnfinished } from '../../../core/groupLeague'
import { remainingSlots, type EliminationRow } from '../../../core/leagueElimination'
import { buttonClass } from '../../components/buttonClass'
import { Choice } from '../../components/Choice'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../components/Dialog'
import { FactionMark } from '../../components/FactionMark'
import { DisclosureChevron } from '../../components/DisclosureChevron'
import { Problem } from '../../components/Problem'
import { OUTLINE_TAG } from '../../components/rosterSetup'
import { SectionHeading } from '../../components/SectionHeading'
import { pickGroupLeagueList, reportFixtureResult, startGroupLeagueRound, type groupLeague, type groupPastLeague } from '../../functions'
import { nameColour } from '../../playerName'
import { sealedEventQuery } from '../../queries'
import { countLabel } from '../../text'
import { EnterScore } from '../sealedEvents/ReportTableResult'
import { SealedChip } from '../sealedEvents/SealedEventEntrants'
import { SealedListLine, type RevealedEntry } from '../sealedEvents/SealedEventArmies'
import { UnsealRoster } from '../sealedEvents/SealedEventUnseal'
import { FOLD, memberNameOf, UNTRACKED, useGroupRefresh, usePlayGroupGame, type Group } from './group'
import { SealLeagueList } from './GroupLeagueLists'
import { SealingPlayer } from './SealingPlayer'

type League = NonNullable<Awaited<ReturnType<typeof groupLeague>>>
type PastLeague = NonNullable<Awaited<ReturnType<typeof groupPastLeague>>>
type Fixture = League['fixtures'][number]
export type EliminationOf<L extends Pick<League, 'elimination'> | Pick<PastLeague, 'elimination'>> = L & {
  elimination: NonNullable<L['elimination']>
}
type Elimination = EliminationOf<League>

/** A league this device saved before list elimination existed has no field to say it isn't one. */
export const isElimination = <L extends { elimination: unknown }>(
  league: L,
): league is L & { elimination: NonNullable<L['elimination']> } => Boolean(league.elimination)

/** Each list is sealed in a game of its own, so its name and faction are read from there. */
function useSealedLists(games: readonly { token: string }[]) {
  const records = useQueries({ queries: games.map((game) => sealedEventQuery(game.token)) })
  return (userId: string, slot: number): RevealedEntry | null =>
    records[slot - 1]?.data?.entries.find((entry) => entry.userId === userId) ?? null
}
type ListOf = ReturnType<typeof useSealedLists>

const listName = (listOf: ListOf, userId: string, slot: number) => listOf(userId, slot)?.rosterName ?? `List ${slot}`

/** How a draft's lists must differ, for whoever is about to seal them. */
export const varietyRule = (variety: Elimination['elimination']['variety']) =>
  ({ detachments: ', each with different detachments', factions: ', each from a different faction', any: '' })[variety]

/** A draft: the reader's own lists to seal, then how far everybody else has got. */
export function EliminationSealing({
  group,
  league,
  viewerId,
  member,
}: {
  group: Group
  league: Elimination
  viewerId: string | null
  member: boolean
}) {
  const { games, listsEach } = league.elimination
  const listOf = useSealedLists(games)
  const sealedBy = (userId: string) => games.filter((game) => game.sealedIds.includes(userId)).length
  const others = league.players.filter((player) => player.userId !== viewerId)
  const next = viewerId === null ? -1 : games.findIndex((game) => !game.sealedIds.includes(viewerId))
  return (
    <>
      {member && viewerId ? (
        <ol aria-label="Your lists" className="divide-y divide-edge">
          {games.map((game, at) => {
            const sealed = game.sealedIds.includes(viewerId)
            return (
              <li key={game.token} className="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-2 bleed-px-3 py-2">
                <span className="min-w-0 flex-1 basis-32">
                  <span className={`block text-[0.9375rem] leading-tight font-semibold ${sealed ? '' : 'text-dim'}`}>
                    {sealed ? listName(listOf, viewerId, at + 1) : `List ${at + 1} of ${listsEach}`}
                  </span>
                </span>
                {sealed ? <SealedChip /> : null}
                <SealLeagueList group={group} game={game} sealed={sealed} primary={at === next} label={sealed ? 'Swap' : 'Seal a list'} />
              </li>
            )
          })}
        </ol>
      ) : null}
      {others.length ? (
        <ul aria-label="Players" className="divide-y divide-edge border-t border-edge">
          {others.map((player) => (
            <SealingPlayer
              key={player.userId}
              group={group}
              userId={player.userId}
              viewerId={viewerId}
              sealed={sealedBy(player.userId) === listsEach}
              progress={`${sealedBy(player.userId)} of ${listsEach} sealed`}
              list={null}
            />
          ))}
        </ul>
      ) : (
        <p className="border-t border-edge bleed-px-3 py-2.5 text-sm text-dim">
          {league.players.length ? 'Nobody else has sealed a list yet.' : 'Nobody has sealed a list yet.'}
        </p>
      )}
    </>
  )
}

/** Every player who joined has sealed all their lists, which publishing needs. */
export const eliminationReady = (league: Elimination) =>
  league.players.length >= GROUP_LEAGUE_PLAYERS_MIN &&
  league.players.every((player) => league.elimination.games.every((game) => game.sealedIds.includes(player.userId)))

export const eliminationHint = (league: Elimination) =>
  !league.organizer
    ? 'You’re in once you seal a list. The league starts when everyone has sealed all of theirs.'
    : league.players.length < GROUP_LEAGUE_PLAYERS_MIN
      ? `At least ${GROUP_LEAGUE_PLAYERS_MIN} players need to seal their lists before you can publish.`
      : eliminationReady(league)
        ? 'Every list is sealed. Publishing reveals them and pairs round 1.'
        : 'You can publish once everyone has sealed all their lists.'

/** What is on now: the reader's game, or the step between rounds. */
export function EliminationNow({ group, league, viewerId }: { group: Group; league: Elimination; viewerId: string | null }) {
  const refresh = useGroupRefresh(group.token)
  const listOf = useSealedLists(league.elimination.games)
  const round = latestRound(league)
  const start = useMutation({
    mutationFn: () => startGroupLeagueRound({ data: { token: group.token, round: round + 1 } }),
    onSettled: refresh,
  })
  const own = ownFixture(league, viewerId)
  const row = league.elimination.table.find((candidate) => candidate.userId === viewerId)
  // A list an organizer sent back is replaced before anything else, since its player can't bring it until then.
  const unsealed =
    row && !row.withdrawn
      ? remainingSlots(row).find((slot) => !league.elimination.games[slot - 1]!.sealedIds.includes(viewerId!))
      : undefined
  return (
    <>
      {unsealed === undefined ? null : (
        <Panel
          title={`List ${unsealed} needs a replacement`}
          detail="An organizer unsealed it. You can’t bring it until you seal a corrected one."
        >
          <SealLeagueList group={group} game={league.elimination.games[unsealed - 1]!} sealed={false} primary label="Seal a replacement" />
        </Panel>
      )}
      {own && viewerId ? (
        own.bId === null ? (
          <Panel title={`You sit out round ${round}`} detail="An odd number of players leaves one without a game. Your lists are safe." />
        ) : (
          <OwnGame group={group} league={league} fixture={own} viewerId={viewerId} listOf={listOf} />
        )
      ) : null}
      {roundFinished(league) ? (
        <Panel
          title={`Round ${round} is finished`}
          detail={
            league.organizer
              ? `Check the scores first. Starting round ${round + 1} pairs everyone who still has a list, and players can’t change earlier results.`
              : `Round ${round + 1} starts once an organizer pairs it.`
          }
          error={start.error}
        >
          {league.organizer ? (
            <Button className="pointer-coarse:h-11" disabled={start.isPending} onClick={() => start.mutate()}>
              <ArrowRight /> {start.isPending ? 'Pairing…' : `Start round ${round + 1}`}
            </Button>
          ) : null}
        </Panel>
      ) : null}
    </>
  )
}

/** Whose chosen list has been unsealed since, if anybody's. */
export function chosenUnsealed(league: Elimination, fixture: Fixture) {
  if (!fixture.lists || fixture.bId === null) return undefined
  return [fixture.aId, fixture.bId].find((userId, at) => !league.elimination.games[fixture.lists![at]! - 1]!.sealedIds.includes(userId))
}

export const latestRound = (league: Pick<League, 'fixtures'>) => Math.max(0, ...league.fixtures.map((fixture) => fixture.round))

/** The reader's place in the current round until its game is finished, a round they sit out included. */
export const ownFixture = (league: Pick<League, 'fixtures' | 'complete'>, viewerId: string | null) => {
  const round = latestRound(league)
  if (viewerId === null || league.complete || roundFinished(league)) return undefined
  return league.fixtures.find(
    (fixture) =>
      fixture.round === round &&
      (fixture.aId === viewerId || fixture.bId === viewerId) &&
      (fixture.status === 'bye' || leagueFixtureUnfinished(fixture.status)),
  )
}

export const roundFinished = (league: Pick<League, 'fixtures' | 'complete'>) =>
  !league.complete && league.fixtures.length > 0 && !league.fixtures.some((fixture) => leagueFixtureUnfinished(fixture.status))

function Panel({ title, detail, error, children }: { title: string; detail: string; error?: Error | null; children?: ReactNode }) {
  return (
    <div className="phone-bleed border-y border-edge bleed-px-2 py-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="min-w-0 flex-1 basis-56">
          <h2 className="text-xl leading-tight break-words">{title}</h2>
          <p className="mt-1 text-sm text-dim">{detail}</p>
        </div>
        {children}
      </div>
      {error ? <Problem error={error} className="mt-2" /> : null}
    </div>
  )
}

/** Both players' lists face each other until each has chosen, then only the two being played. */
function OwnGame({
  group,
  league,
  fixture,
  viewerId,
  listOf,
}: {
  group: Group
  league: Elimination
  fixture: Fixture
  viewerId: string
  listOf: ListOf
}) {
  const play = usePlayGroupGame(group.token, league.game?.token)
  const refresh = useGroupRefresh(group.token)
  const [choosing, setChoosing] = useState(false)
  const nameOf = memberNameOf(group)
  const opponentId = fixture.aId === viewerId ? fixture.bId! : fixture.aId
  const opponent = nameOf(opponentId)
  const rowOf = (userId: string) => league.elimination.table.find((row) => row.userId === userId)
  const brought = (userId: string) => fixture.lists?.[userId === fixture.aId ? 0 : 1] ?? null
  const theirs = fixture.pickedIds.includes(opponentId)
  const last = remainingSlots(rowOf(viewerId)).length === 1
  // A list sent back after it was chosen holds the game up until its player seals a corrected one.
  const sentBack = fixture.battle ? undefined : chosenUnsealed(league, fixture)
  const status = sentBack
    ? `Waiting for ${sentBack === viewerId ? 'you' : nameOf(sentBack)} to replace the list an organizer unsealed.`
    : fixture.battle
      ? 'The losing list is out of the league.'
      : fixture.lists
        ? 'Both lists are out. The one that loses leaves the league.'
        : fixture.ownList !== null
          ? `${last ? `${listName(listOf, viewerId, fixture.ownList)} is your last list, so you’re bringing it.` : `You’re bringing ${listName(listOf, viewerId, fixture.ownList)}.`} Waiting for ${opponent} to choose.`
          : theirs
            ? `${opponent} has chosen. Both lists show once you choose yours.`
            : `${opponent} can’t see your choice until you’ve both chosen.`
  return (
    <section data-own-game aria-labelledby="own-game">
      <SectionHeading id="own-game" title={`Your round ${fixture.round} game`} />
      <div className="phone-bleed border-y border-edge">
        <div className="grid grid-cols-2 divide-x divide-edge">
          {[viewerId, opponentId].map((userId) => {
            const person = league.players.find((player) => player.userId === userId)
            const row = rowOf(userId)
            const only = brought(userId)
            return (
              <div key={userId} data-side={userId === viewerId ? 'own' : 'opponent'} className="min-w-0 space-y-2 bleed-px-2 py-3 sm:px-3">
                <p className="flex min-w-0 flex-wrap items-baseline gap-x-2 text-[0.9375rem] font-bold">
                  <span className="min-w-0 truncate" style={nameColour({ id: userId, colour: person?.colour })}>
                    {nameOf(userId)}
                  </span>
                  {row ? <span className="shrink-0 text-xs font-normal text-dim">{countLabel(row.remaining, 'list')} left</span> : null}
                </p>
                {row ? <Lists row={row} listOf={listOf} games={league.elimination.games} name={nameOf} only={only} /> : null}
              </div>
            )
          })}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-edge bleed-px-2 py-3 sm:px-3">
          <p className="min-w-0 flex-1 basis-48 text-sm text-dim">{status}</p>
          <div className="flex flex-wrap items-center gap-2">
            {/* Only once their own choice is in, so choosing for an opponent never tells them what to bring. */}
            {fixture.ownList !== null ? <ChooseForPlayer group={group} league={league} fixture={fixture} viewerId={viewerId} /> : null}
            {league.organizer && fixture.lists && !sentBack ? (
              <EnterScore
                title={`Round ${fixture.round}, game ${fixture.table} score`}
                label={`Enter score for round ${fixture.round}, game ${fixture.table}`}
                description={UNTRACKED}
                names={[nameOf(fixture.aId), nameOf(fixture.bId!)]}
                save={async (vp, missionPackId) => {
                  await reportFixtureResult({ data: { token: group.token, fixture: fixture.key!, vp, missionPackId } })
                  await refresh()
                }}
              />
            ) : null}
            {fixture.battle ? (
              <Link
                to="/battles/$token"
                params={{ token: fixture.battle.token }}
                className={buttonClass({ className: 'pointer-coarse:h-11' })}
              >
                <Play /> Resume battle
              </Link>
            ) : sentBack ? null : fixture.lists ? (
              <Button
                className="pointer-coarse:h-11"
                disabled={play.isPending}
                onClick={() => play.mutate({ opponentIds: [opponentId], fixture: fixture.key! })}
              >
                <Swords /> {play.isPending ? 'Starting…' : 'Start battle'}
              </Button>
            ) : last && fixture.ownList !== null ? null : (
              <Button
                variant={fixture.ownList === null ? 'default' : 'outline'}
                className="pointer-coarse:h-11"
                onClick={() => setChoosing(true)}
              >
                <ListChecks /> {fixture.ownList === null ? 'Choose your list' : 'Change list'}
              </Button>
            )}
          </div>
        </div>
        {play.error ? <Problem error={play.error} className="bleed-px-2 pb-3" /> : null}
      </div>
      <PickListDialog
        group={group}
        league={league}
        fixture={fixture}
        userId={viewerId}
        viewerId={viewerId}
        open={choosing}
        onClose={() => setChoosing(false)}
      />
    </section>
  )
}

/** `only` leaves a game's one list; a league's whole set otherwise, those out struck through under what beat them. */
function Lists({
  row,
  listOf,
  games,
  name,
  only = null,
  unsealable = false,
}: {
  row: EliminationRow
  listOf: ListOf
  games: readonly { token: string }[]
  name: (userId: string) => string
  only?: number | null
  /** Whether the reader may send a list still in back to its player to be corrected. */
  unsealable?: boolean
}) {
  return (
    <ul className="space-y-2">
      {row.lists.map((lost, at) => {
        const slot = at + 1
        if (only !== null && only !== slot) return null
        const entry = listOf(row.userId, slot)
        const token = games[at]!.token
        return (
          <li key={token} data-list={slot} data-out={lost ? '' : undefined} className="flex min-w-0 items-center gap-2">
            <span className="min-w-0 flex-1">
              <span className={lost ? 'block line-through decoration-discarded opacity-70' : 'block'}>
                {entry ? (
                  <SealedListLine
                    entry={entry}
                    faction={entry.armyFaction ?? undefined}
                    className="text-sm"
                    view={{ token, eventToken: token, label: name(row.userId) }}
                  />
                ) : (
                  <span className="text-sm text-dim">List {slot}</span>
                )}
              </span>
              {lost ? (
                <span className="block text-xs text-dim">
                  Lost to {name(lost.by)} in round {lost.round}
                </span>
              ) : null}
            </span>
            {unsealable && !lost && !row.withdrawn && entry?.army ? (
              <UnsealRoster token={token} eventToken={token} userId={row.userId} label={name(row.userId)} labelled />
            ) : null}
          </li>
        )
      })}
    </ul>
  )
}

/** Everyone's lists as one bar each, opening to name them. */
export function EliminationTable({
  group,
  league,
  title,
  viewerId,
  running,
}: {
  group: Group
  league: EliminationOf<Pick<PastLeague, 'elimination' | 'players'>>
  title: string
  viewerId: string | null
  /** While it runs, organizers may send a list back to be corrected. */
  running: boolean
}) {
  const { table, games, listsEach } = league.elimination
  const listOf = useSealedLists(games)
  const nameOf = memberNameOf(group)
  const left = table.reduce((sum, row) => sum + (row.withdrawn ? 0 : row.remaining), 0)
  return (
    <section data-league-lists data-onboarding="league-table">
      <SectionHeading title={title} detail={<span className="text-sm text-dim">{`${left} of ${table.length * listsEach}`}</span>} />
      <ol className="phone-bleed divide-y divide-edge border-y border-edge">
        {table.map((row) => {
          const person = league.players.find((player) => player.userId === row.userId)
          const out = row.withdrawn || row.remaining === 0
          return (
            <li key={row.userId} data-person={nameOf(row.userId)} className={row.userId === viewerId ? 'bg-parchment/5' : undefined}>
              <details>
                <summary className={FOLD}>
                  <DisclosureChevron />
                  <span
                    className={`min-w-0 flex-1 truncate text-[0.9375rem] font-bold ${out ? 'opacity-60' : ''}`}
                    style={nameColour({ id: row.userId, colour: person?.colour })}
                  >
                    {nameOf(row.userId)}
                  </span>
                  <span aria-hidden className="flex w-24 shrink-0 gap-1">
                    {/* The lists still in fill from the left, so the bars compare down the table. */}
                    {row.lists.map((_, at) => (
                      <span
                        key={games[at]!.token}
                        data-line={!row.withdrawn && at < row.remaining ? 'done' : 'todo'}
                        className="line-segment flex-1"
                      />
                    ))}
                  </span>
                  <span className="w-20 shrink-0 text-right">
                    {out ? (
                      <span className={`${OUTLINE_TAG} border-edge text-dim`}>{row.withdrawn ? 'Withdrew' : 'Out'}</span>
                    ) : (
                      <>
                        <span className="figure text-xl leading-none">{row.remaining}</span>
                        <span className="sr-only"> of {countLabel(listsEach, 'list')} left</span>
                      </>
                    )}
                  </span>
                </summary>
                <div className="px-(--phone-bleed) pb-3 sm:pl-9">
                  <Lists row={row} listOf={listOf} games={games} name={nameOf} unsealable={running && group.organizer} />
                </div>
              </details>
            </li>
          )
        })}
      </ol>
    </section>
  )
}

/** What a game is played with, once both players have chosen; before that, who has. */
export function FixtureLists({ group, league, fixture }: { group: Group; league: Elimination; fixture: Fixture }) {
  const listOf = useSealedLists(league.elimination.games)
  const nameOf = memberNameOf(group)
  if (fixture.bId === null || fixture.status === 'void') return null
  if (!fixture.lists) {
    const chosen = fixture.pickedIds.map(nameOf)
    return <span className="block text-xs font-normal text-dim">{chosen.length ? `${chosen[0]} has chosen` : 'Choosing lists'}</span>
  }
  const lost = (userId: string, slot: number) =>
    league.elimination.table.find((row) => row.userId === userId)?.lists[slot - 1]?.round === fixture.round
  return (
    <span className="flex flex-wrap items-center gap-x-1.5 text-xs font-normal text-dim">
      {[fixture.aId, fixture.bId].map((userId, at) => (
        <span key={userId} className="inline-flex items-center gap-1.5">
          {at ? <span>vs</span> : null}
          <FixtureList entry={listOf(userId, fixture.lists![at]!)} lost={lost(userId, fixture.lists![at]!)}>
            {listName(listOf, userId, fixture.lists![at]!)}
          </FixtureList>
        </span>
      ))}
    </span>
  )
}

/** Lists often keep the name of their Detachment, so the faction tells two apart. */
function FixtureList({ entry, lost, children }: { entry: RevealedEntry | null; lost: boolean; children: string }) {
  return (
    <span className="inline-flex items-center gap-1">
      {entry?.armyFaction ? (
        <span title={entry.armyFaction.displayName} className="inline-flex shrink-0">
          <FactionMark faction={entry.armyFaction} size="sm" />
          <span className="sr-only">{entry.armyFaction.displayName}</span>
        </span>
      ) : null}
      <span className={lost ? 'line-through decoration-discarded' : undefined}>{children}</span>
    </span>
  )
}

/** An organizer's way past a player who can't be reached, so one absence never holds up the round. */
export function ChooseForPlayer({
  group,
  league,
  fixture,
  viewerId,
}: {
  group: Group
  league: Elimination
  fixture: Fixture
  viewerId: string | null
}) {
  const [choosing, setChoosing] = useState<string | null>(null)
  const nameOf = memberNameOf(group)
  if (!league.organizer || fixture.status !== 'open' || fixture.lists || fixture.bId === null) return null
  const waiting = [fixture.aId, fixture.bId].filter((userId) => userId !== viewerId && !fixture.pickedIds.includes(userId))
  return (
    <>
      {waiting.map((userId) => (
        <Button key={userId} variant="ghost" size="sm" onClick={() => setChoosing(userId)}>
          Choose for {nameOf(userId)}
        </Button>
      ))}
      {waiting.map((userId) => (
        <PickListDialog
          key={userId}
          group={group}
          league={league}
          fixture={fixture}
          userId={userId}
          viewerId={viewerId}
          open={choosing === userId}
          onClose={() => setChoosing(null)}
        />
      ))}
    </>
  )
}

export function PickListDialog({
  open,
  onClose,
  ...props
}: {
  group: Group
  league: Elimination
  fixture: Fixture
  /** Whose list it is, the reader's own unless an organizer chooses for them. */
  userId: string
  viewerId: string | null
  open: boolean
  onClose: () => void
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      {open ? <PickList {...props} onClose={onClose} /> : null}
    </Dialog>
  )
}

function PickList({ group, league, fixture, userId, viewerId, onClose }: Omit<Parameters<typeof PickListDialog>[0], 'open'>) {
  const refresh = useGroupRefresh(group.token)
  const { games, table } = league.elimination
  const listOf = useSealedLists(games)
  const nameOf = memberNameOf(group)
  const [list, setList] = useState(fixture.ownList !== null && userId === viewerId ? fixture.ownList : null)
  const pick = useMutation({
    mutationFn: () =>
      pickGroupLeagueList({
        data: { token: group.token, fixture: fixture.key!, list: list!, ...(userId === viewerId ? {} : { userId }) },
      }),
    onSettled: refresh,
    onSuccess: onClose,
  })
  const opponentId = fixture.aId === userId ? fixture.bId! : fixture.aId
  const opposing = table.find((row) => row.userId === opponentId)
  const own = userId === viewerId
  return (
    <DialogContent aria-busy={pick.isPending} showCloseButton={!pick.isPending}>
      <DialogHeader>
        <DialogTitle className="text-2xl">{own ? 'Choose your list' : `Choose for ${nameOf(userId)}`}</DialogTitle>
        <DialogDescription>
          {own
            ? `Round ${fixture.round} against ${nameOf(opponentId)}, who can’t see your choice until you’ve both chosen.`
            : `Round ${fixture.round} against ${nameOf(opponentId)}, for a player who can’t choose. They can still change it until both lists are out.`}
        </DialogDescription>
      </DialogHeader>
      <DialogBody>
        <Choice
          label={own ? 'Your lists' : `${nameOf(userId)}’s lists`}
          columns={1}
          value={list === null ? null : String(list)}
          disabled={pick.isPending}
          options={games.map((game, at) => {
            const entry = listOf(userId, at + 1)
            const lost = table.find((row) => row.userId === userId)?.lists[at]
            return {
              value: String(at + 1),
              name: listName(listOf, userId, at + 1),
              disabled: Boolean(lost) || !game.sealedIds.includes(userId),
              detail: lost
                ? `Lost to ${nameOf(lost.by)} in round ${lost.round}`
                : entry?.army
                  ? [entry.armyFaction?.displayName, entry.army.points === null ? null : `${entry.army.points.toLocaleString('en')} points`]
                      .filter(Boolean)
                      .join(' · ')
                  : 'Waiting for a replacement',
            }
          })}
          onChange={(value) => setList(Number(value))}
        />
        {opposing ? (
          <div className="space-y-2">
            <p className="eyebrow">{nameOf(opponentId)} still has</p>
            <Lists row={opposing} listOf={listOf} games={games} name={nameOf} />
          </div>
        ) : null}
        {pick.error ? <Problem error={pick.error} /> : null}
      </DialogBody>
      <DialogFooter>
        <Button variant="outline" disabled={pick.isPending} onClick={onClose}>
          Cancel
        </Button>
        <Button disabled={list === null || !games[list - 1]!.sealedIds.includes(userId) || pick.isPending} onClick={() => pick.mutate()}>
          <Check /> {pick.isPending ? 'Saving…' : list === null ? 'Choose a list' : `Bring ${listName(listOf, userId, list)}`}
        </Button>
      </DialogFooter>
    </DialogContent>
  )
}
