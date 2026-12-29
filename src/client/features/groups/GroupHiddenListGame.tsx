import { useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query'
import { Download, EllipsisVertical, Eye, FileLock2, LogOut, Pencil, Swords, Trash2, UserPlus } from 'lucide-react'
import { useRouter } from '@tanstack/react-router'
import { posthog } from 'posthog-js'
import { useEffect, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import type { SealedEventSide } from '../../../contracts/schemas'
import {
  isTeamFormat,
  sealedEventEntryPoints,
  sealedEventRevealChecklist,
  sealedEventSharesPoints,
  sealedEventSealingClosed,
  sealedEventTableShape,
  requiredSealedEventRosterLimit,
  sealedEventPlaysAlone,
} from '../../../core/sealedEvent'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../../components/Dialog'
import { SectionHeading } from '../../components/SectionHeading'
import { Problem } from '../../components/Problem'
import { chooseSealedEventSide, createSealedEventBattle, deleteSealedEvent, revealSealedEvent } from '../../functions'
import { battlesFrom, sealedEventBattlesQuery, sealedEventQuery } from '../../queries'
import { useDateFormatting, useMoment } from '../../dates'
import { countLabel } from '../../text'
import { useNow } from '../../useNow'
import { useEntrantGroups } from '../sealedEvents/SealedEventEntrants'
import { RevealedLists } from '../sealedEvents/SealedEventRevealedLists'
import { SealedEventRosterSharing } from '../sealedEvents/SealedEventRosterSharing'
import { useSealList } from '../sealedEvents/SealList'
import { RemindEntrants } from '../sealedEvents/RemindEntrants'
import { OpenTableBattlefield } from '../sealedEvents/OpenTableBattlefield'
import { EditSealedEventDialog } from '../sealedEvents/SealedEventSettingsDialog'
import { TeamDispositionPanel } from '../sealedEvents/SealedEventTeamDisposition'
import { TeamWarlordPanel } from '../sealedEvents/SealedEventTeamWarlord'
import { eventName, namesPhrase, useSealedEventRefresh } from '../sealedEvents/sealedEvent'
import { latestHiddenListGameSealedBy } from '../../../core/group'
import { memberNameOf, useGroupRefresh, type Group } from './group'
import { BattleRow } from '../friends/BattleRow'
import { useStartBattle } from '../battles/useStartBattle'
import { lazySimulator } from '../simulator/lazySimulator'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../../components/Menu'
import { SealingPlayer } from './SealingPlayer'
import { useExportRevealedLists } from './exportRevealedLists'

type Game = Group['games'][number]
type Player = Game['players'][number]
type Side = { key: string; title: string; side: SealedEventSide | null; places: number; players: Player[] }

export const hiddenListGameAnchor = (token: string) => `game-${token}`

/**
 * Before the reveal every seat a player may take shows, empty or not; a game carried over from a sealed event names its pairs
 * by id instead.
 */
function gameSides(game: Game): Side[] {
  const open = game.revealedAt === null
  const fixed = game.format === '2v1' ? ['pair'] : ['team-1', 'team-2']
  const teamIds = [...new Set([...(open ? fixed : []), ...game.players.flatMap((player) => (player.teamId ? [player.teamId] : []))])]
  const label = game.format === '2v1' ? 'Pair' : 'Team'
  const teams = teamIds.map((teamId, index) => ({
    key: teamId,
    title: game.format === '2v1' && teamIds.length === 1 ? label : `${label} ${index + 1}`,
    side: fixed.includes(teamId) ? (teamId as SealedEventSide) : null,
    places: 2,
    players: game.players.filter((player) => player.teamId === teamId),
  }))
  if (game.format !== '2v1') return teams
  const solo = game.players.filter((player) => player.teamId === null && player.requiredLimit === game.rosterLimit)
  return [{ key: 'solo', title: 'Solo', side: 'solo', places: open ? 1 : solo.length, players: solo }, ...teams]
}

/** A game's dialog. A duel plays everyone else who sealed; a team game seats its players on sides and plays as one battle. */
const { preload: preloadSimulator, Simulator: GameSimulator } = lazySimulator(
  () => import('../sealedEvents/SealedEventCombatDialog').then((module) => module.SealedEventCombatDialog),
  () => 'Combat simulator',
)

export function GroupHiddenListGame({
  group,
  game,
  viewerId,
  past,
  status,
}: {
  group: Group
  game: Game
  viewerId: string | null
  /**
   * Over, so it is read in a dialog for the battles it produced and the lists they were played with. A current one is part of the
   * group's page.
   */
  past: boolean
  status?: ReactNode
}) {
  const { defaultMissionPackId, openBattle } = useStartBattle()
  // Sealing a roster and starting a battle price lists with the rules on this device, which take a moment to prepare.
  // On the page itself they wait until the reader reaches for a button that needs them, as most only pass it.
  const [reached, setReached] = useState(past)
  useEffect(() => {
    if (!reached) return
    let left = false
    let stop: (() => void) | undefined
    void import('../../offline/construction').then(
      ({ warmLocalRules }) => {
        if (!left) stop = warmLocalRules()
      },
      // Whatever needs the rules loads them itself, and reports a failure.
      () => {},
    )
    return () => {
      left = true
      stop?.()
    }
  }, [reached])
  const moment = useMoment()
  const { date } = useDateFormatting()
  const now = useNow(game.sealBy)
  const refreshGame = useSealedEventRefresh(game.token)
  const refreshGroup = useGroupRefresh(group.token)
  // Who sits where and who has sealed come with the group, the lists and team picks with the game.
  const refresh = () => Promise.all([refreshGame(), refreshGroup()])
  const { data: record } = useQuery(sealedEventQuery(game.token))
  const battleHistory = useInfiniteQuery({ ...sealedEventBattlesQuery(game.token, game.token), enabled: game.revealedAt !== null })
  const battles = battlesFrom(battleHistory.data)
  const [revealing, setRevealing] = useState(false)
  const [editing, setEditing] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [simulating, setSimulating] = useState<string | null>(null)
  // A side to move to, or null to step out, held while a sealed player confirms losing their list.
  const [moving, setMoving] = useState<SealedEventSide | null | undefined>(undefined)

  const gameName = eventName({ ...game, group })
  const member = group.members.some((candidate) => candidate.userId === viewerId && candidate.status === 'accepted')
  const people = new Map(group.members.map((candidate) => [candidate.userId, candidate]))
  const nameOf = memberNameOf(group)
  const team = isTeamFormat(game.format)
  const revealed = game.revealedAt !== null
  const closed = !revealed && sealedEventSealingClosed(game, now)
  // Past the deadline only those who sealed in time are playing.
  const players = game.players.filter((player) => !closed || player.sealed)
  const own = players.find((player) => player.userId === viewerId)
  const maySimulate = Boolean(revealed && member && own?.sealed)
  const router = useRouter()
  useEffect(() => (maySimulate ? preloadSimulator(router) : undefined), [maySimulate, router])
  const ownEntry = record?.entries.find((entry) => entry.userId === viewerId)
  const sealed = players.filter((player) => player.sealed)
  const checks = record ? sealedEventRevealChecklist(record, record.entries, now) : []
  const ready =
    !revealed && (team ? checks.length > 0 && checks.every((check) => check.done) : sealed.length >= 2 && sealed.length === players.length)
  const havePlayed = playedIn(game)
  const hasPlayed = (userId: string) => havePlayed(viewerId ?? '', userId)
  const toPlay = unplayedOpponents(game, viewerId)
  const listName = (userId: string) => record?.entries.find((entry) => entry.userId === userId)?.rosterName ?? null
  const sides = team ? gameSides(game) : []
  const seatedIds = new Set(sides.flatMap((entry) => entry.players.map((player) => player.userId)))
  // In from before the game was a team game, or from a format change, without a seat yet.
  const picking = team ? players.filter((player) => !seatedIds.has(player.userId)) : []
  const ownLimit = team
    ? requiredSealedEventRosterLimit(game.format, game.rosterLimit, ownEntry?.requiredLimit ?? null, ownEntry?.teamId ?? null) === null
      ? null
      : game.rosterLimit
    : game.rosterLimit
  const seatPoints = team && ownEntry ? sealedEventEntryPoints(game, ownEntry) : null

  const mayTakeSeat = member && !revealed && !closed

  const seal = useSealList({
    token: game.token,
    // A duel's first seal is what enters a member, so a list with no entry behind it yet plays alone too.
    playsAlone: sealedEventPlaysAlone(game, ownEntry ?? { requiredLimit: null }),
    requiredLimit: team && seatPoints === null ? null : ownLimit,
    pointsBudget: game.pointsBudget,
    seatPoints,
    shared: ownEntry ? sealedEventSharesPoints(game, ownEntry) : false,
    revealed,
    onSealed: refresh,
  })
  const side = useMutation({
    mutationFn: (next: SealedEventSide | null) => chooseSealedEventSide({ data: { token: game.token, side: next } }),
    onSuccess: async () => {
      setMoving(undefined)
      await refresh()
    },
  })
  const reveal = useMutation({
    mutationFn: () => revealSealedEvent({ data: { token: game.token } }),
    onSuccess: async () => {
      setRevealing(false)
      await refresh()
    },
  })
  const battleFormat = sealedEventTableShape(game.format)
  const play = useMutation({
    // One press both opens and submits the start, as no chooser comes between them.
    onMutate: () => {
      posthog.capture('battle_creation_started', { source: 'hidden-list-game' })
      posthog.capture('battle_creation_submitted', { format: battleFormat, source: 'hidden-list-game' })
    },
    onError: () => posthog.capture('battle_creation_failed', { format: battleFormat, reason: 'request', source: 'hidden-list-game' }),
    mutationFn: async (opponentId: string) =>
      createSealedEventBattle({ data: { token: game.token, opponentId, missionPackId: await defaultMissionPackId() } }),
    onSuccess: ({ token: battleToken }) => openBattle(battleToken),
  })
  const remove = useMutation({
    mutationFn: () => deleteSealedEvent({ data: { token: game.token } }),
    onSuccess: async () => {
      setDeleting(false)
      await refresh()
    },
  })
  const move = (next: SealedEventSide | null) => {
    side.reset()
    if (own?.sealed) setMoving(next)
    else side.mutate(next)
  }

  const when = !revealed && game.sealBy ? `Lists due ${moment(game.sealBy)}` : game.playsAt ? `Played ${moment(game.playsAt)}` : null
  const playAction = (userId: string) =>
    hasPlayed(userId) ? (
      game.playing.includes(userId) && game.playing.includes(viewerId ?? '') ? (
        <span className="chip shrink-0">Playing</span>
      ) : (
        <span className="chip shrink-0 text-achieved">Played</span>
      )
    ) : (
      <Button
        size="sm"
        variant="outline"
        aria-label={`Play ${nameOf(userId)}`}
        disabled={play.isPending}
        onPointerEnter={() => setReached(true)}
        onClick={() => play.mutate(userId)}
      >
        <Swords /> Play
      </Button>
    )
  const revealedEntries = record?.entries.filter((entry) => sealed.some((player) => player.userId === entry.userId)) ?? []
  const revealedGroups = useEntrantGroups(record ?? undefined, revealedEntries, (entry) => nameOf(entry.userId))
  const listExport = useExportRevealedLists({ token: game.token, event: gameName, entries: revealedEntries, nameOf })
  const sharing =
    viewerId && latestHiddenListGameSealedBy(group.games, viewerId)?.token === game.token ? (
      <SealedEventRosterSharing className="px-4 *:border-y-0" token={game.token} eventToken={game.token} userId={viewerId} />
    ) : null
  const revealedLists = (
    <>
      {listExport.problem ? <Problem>{listExport.problem}</Problem> : null}
      {listExport.error ? <Problem error={listExport.error} /> : null}
      {listExport.copied ? <output className="block px-4 pb-3 text-sm text-dim">Copied every list.</output> : null}
      <RevealedLists
        token={game.token}
        eventToken={game.token}
        groups={revealedGroups}
        viewerId={viewerId}
        label={(entry) => nameOf(entry.userId)}
        onSimulate={member && own?.sealed ? setSimulating : null}
        actions={(entry) => (!past && !team && own?.sealed && entry.userId !== viewerId ? playAction(entry.userId) : null)}
      />
    </>
  )
  const row = (player: Player) => (
    <SealingPlayer
      key={player.userId}
      group={group}
      userId={player.userId}
      viewerId={viewerId}
      sealed={player.sealed}
      list={player.userId === viewerId ? listName(player.userId) : null}
    />
  )

  const canSeal = member && !closed && ownLimit !== null && (!team || own !== undefined)
  const canReveal = ready && (own?.sealed === true || group.organizer)
  const canLeave = team && own !== undefined && !closed
  const menu = group.organizer ? (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label="Hidden-list game options" />}>
        <EllipsisVertical />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        {revealed || past ? null : (
          <DropdownMenuItem opens onClick={() => setEditing(true)}>
            <Pencil /> Edit
          </DropdownMenuItem>
        )}
        {revealed && revealedEntries.length ? (
          <DropdownMenuItem disabled={listExport.pending} onClick={listExport.exportLists}>
            <Download /> {listExport.native ? 'Copy all lists' : 'Export all lists'}
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem opens variant="destructive" onClick={() => (remove.reset(), setDeleting(true))}>
          <Trash2 /> Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  ) : null
  const lists = team ? (
    <SealingSides
      sides={sides}
      picking={picking}
      viewerId={viewerId}
      nameOf={nameOf}
      row={row}
      mayTakeSeat={mayTakeSeat}
      joining={side.isPending}
      onJoin={move}
    />
  ) : (
    <ul className="divide-y divide-edge border-t border-edge">
      {players.map(row)}
      {!players.length ? <li className="px-4 py-2.5 text-sm text-dim">Nobody has sealed a list yet.</li> : null}
    </ul>
  )
  const gameBattles = battles.length ? (
    <ul aria-label={`Battles of ${gameName}`} className="divide-y divide-edge border-t border-edge">
      {battles.map((battle) => (
        <li key={battle.token}>
          <BattleRow battle={battle} viewerId={viewerId ?? undefined} />
        </li>
      ))}
    </ul>
  ) : null

  const body = (
    <>
      {past ? (
        <>
          {sealed.length ? (
            <>
              {sharing}
              {revealedLists}
            </>
          ) : null}
          {gameBattles}
        </>
      ) : (
        <>
          {revealed ? (
            <>
              {sharing}
              {revealedLists}
            </>
          ) : (
            lists
          )}
          {revealed && record ? (
            <OpenTableBattlefield
              sealedEvent={record}
              token={game.token}
              organizes={group.organizer}
              battles={battles}
              className="border-t border-edge px-4 py-4"
            />
          ) : null}
          {revealed ? (
            team && toPlay.length ? (
              <div className="flex flex-wrap items-center gap-2 border-t border-edge px-4 py-4">
                <Button disabled={play.isPending} onPointerEnter={() => setReached(true)} onClick={() => play.mutate(toPlay[0]!.userId)}>
                  <Swords /> Start battle
                </Button>
                <p className="min-w-0 flex-1 text-xs text-dim">Against {namesPhrase(toPlay.map((player) => nameOf(player.userId)))}.</p>
              </div>
            ) : null
          ) : (
            <div className="space-y-3 border-t border-edge px-4 py-4">
              {canSeal || canReveal || canLeave ? (
                <div className="flex flex-wrap items-center gap-2">
                  {canSeal ? (
                    <Button variant={own?.sealed ? 'outline' : 'default'} onClick={() => (setReached(true), seal.open())}>
                      <FileLock2 /> {own?.sealed ? 'Swap your list' : 'Seal your list'}
                    </Button>
                  ) : null}
                  {canReveal ? (
                    <Button variant="outline" onClick={() => (reveal.reset(), setRevealing(true))}>
                      <Eye /> Reveal lists
                    </Button>
                  ) : null}
                  {canLeave ? (
                    <Button variant="ghost" disabled={side.isPending} onClick={() => move(null)}>
                      <LogOut /> Leave
                    </Button>
                  ) : null}
                </div>
              ) : null}
              <p className="text-xs text-dim">{sealingHint({ closed, ready, team, sides, checks, nameOf })}</p>
              {group.organizer && record ? <RemindEntrants token={game.token} sealedEvent={record} viewerId={viewerId} /> : null}
              {side.error && moving === undefined ? <Problem error={side.error} /> : null}
              {viewerId && ownEntry?.team && ownEntry.team.choices.length > 1 ? (
                <TeamDispositionPanel token={game.token} eventToken={game.token} team={ownEntry.team} />
              ) : null}
              {viewerId && ownEntry?.team && ownEntry.team.warlordChoices.length > 1 ? (
                <TeamWarlordPanel token={game.token} eventToken={game.token} viewerId={viewerId} team={ownEntry.team} nameOf={nameOf} />
              ) : null}
            </div>
          )}
        </>
      )}
      {play.error ? <Problem error={play.error} className="px-4 pb-3" /> : null}
    </>
  )
  const dialogs = (
    <>
      {simulating && maySimulate && viewerId ? (
        <GameSimulator
          token={game.token}
          eventToken={game.token}
          viewerId={viewerId}
          opponentId={simulating}
          entries={sealed.map((player) => ({
            userId: player.userId,
            label: nameOf(player.userId),
            owner: { name: nameOf(player.userId), image: people.get(player.userId)?.image },
          }))}
          teams={sides.flatMap((entry) =>
            entry.players.length > 1 && entry.players.every((player) => player.sealed)
              ? [entry.players.map((player) => player.userId)]
              : [],
          )}
          onClose={() => setSimulating(null)}
        />
      ) : null}

      {seal.element}
      <ConfirmDialog
        open={moving !== undefined}
        title={moving === null ? 'Leave this game?' : 'Change sides?'}
        description={
          moving === null
            ? 'Your sealed list goes with you. You can join again until the lists are revealed.'
            : 'Your sealed list is unsealed, so you seal one for your new side.'
        }
        cancel="Stay"
        confirm={moving === null ? 'Leave' : 'Change sides'}
        pendingLabel={moving === null ? 'Leaving…' : 'Changing…'}
        pending={side.isPending}
        error={side.error}
        onClose={() => setMoving(undefined)}
        onConfirm={() => moving !== undefined && side.mutate(moving)}
      />
      <ConfirmDialog
        open={revealing}
        title="Reveal every list?"
        description={`The ${sealed.length} sealed lists open for everyone, and nobody else can seal one. You can’t undo this.`}
        cancel="Keep them sealed"
        confirm="Reveal lists"
        pendingLabel="Revealing…"
        pending={reveal.isPending}
        error={reveal.error}
        onClose={() => setRevealing(false)}
        onConfirm={() => reveal.mutate()}
      />
      <ConfirmDialog
        open={deleting}
        title="Delete this hidden-list game?"
        description="Its sealed lists go with it. Battles already played still count."
        cancel="Keep it"
        confirm="Delete"
        pendingLabel="Deleting…"
        destructive
        pending={remove.isPending}
        error={remove.error}
        onClose={() => setDeleting(false)}
        onConfirm={() => remove.mutate()}
      />
      {editing ? <EditSealedEventDialog token={game.token} onClose={() => setEditing(false)} /> : null}
    </>
  )

  if (past)
    return (
      <DialogContent size="md" data-hidden-list-game={game.token} actions={menu}>
        <DialogHeader>
          <DialogTitle className="text-2xl">Hidden lists</DialogTitle>
          <DialogDescription>
            {[
              gameName,
              countLabel(sealed.length, 'player'),
              countLabel(game.battles, 'battle'),
              date(game.playsAt ?? game.revealedAt ?? game.createdAt),
            ].join(' · ')}
          </DialogDescription>
        </DialogHeader>
        {/* Its rules run to the dialog's edges at every width, so each block trades its own inset for the gutter. */}
        <DialogBody className="block p-0 [--phone-bleed:--spacing(4)] *:first:-mt-px">{body}</DialogBody>
        {dialogs}
      </DialogContent>
    )
  return (
    <section id={hiddenListGameAnchor(game.token)} data-hidden-list-game={game.token} aria-label="Hidden lists" className="scroll-mt-24">
      <SectionHeading title="Hidden lists" detail={status} action={menu} />
      {when ? <p className="-mt-2 mb-3 text-sm text-dim">{when}</p> : null}
      <div className="part overflow-hidden [--phone-bleed:--spacing(4)] *:first:-mt-px">{body}</div>
      {dialogs}
    </section>
  )
}

function SealingSides({
  sides,
  picking,
  viewerId,
  nameOf,
  row,
  mayTakeSeat,
  joining,
  onJoin,
}: {
  sides: Side[]
  picking: Player[]
  viewerId: string | null
  nameOf: (userId: string) => string
  row: (player: Player) => ReactNode
  mayTakeSeat: boolean
  joining: boolean
  onJoin: (side: SealedEventSide | null) => void
}) {
  return (
    <div className="border-t border-edge">
      <div className={`grid grid-cols-1 gap-px bg-edge ${sides.length > 1 ? 'sm:grid-cols-2' : ''}`}>
        {sides.map((entry) => {
          const seated = entry.players.some((player) => player.userId === viewerId)
          return (
            <section key={entry.key} data-side={entry.title} aria-label={entry.title} className="min-w-0 bg-panel">
              <div className="flex min-h-8 items-center gap-2 pt-2 pr-2 pl-4 ">
                <h4 className="eyebrow flex-1 text-dim">{entry.title}</h4>
              </div>
              <ul className="divide-y divide-edge">
                {entry.players.map(row)}
                {Array.from({ length: openSeats(entry) }, (_, index) => (
                  <li key={`open-${index}`} className="flex min-w-0 items-center gap-3 px-4 py-1.5">
                    <span aria-hidden className="size-8 shrink-0 rounded-full border border-runner" />
                    <span className="min-w-0 flex-1 text-sm text-faint">Open seat</span>
                    {index === 0 && mayTakeSeat && !seated ? (
                      <Button
                        size="sm"
                        variant="outline"
                        aria-label={`Join ${entry.title}`}
                        disabled={joining}
                        onClick={() => onJoin(entry.side)}
                      >
                        <UserPlus /> Join
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          )
        })}
      </div>
      {picking.length ? (
        <p className="border-t border-edge px-4 py-2.5 text-sm text-dim">
          Picking a side: {namesPhrase(picking.map((player) => (player.userId === viewerId ? 'you' : nameOf(player.userId))))}
        </p>
      ) : null}
    </div>
  )
}

const openSeats = (side: Side) => (side.side ? Math.max(0, side.places - side.players.length) : 0)

const LISTS_HIDDEN = 'Lists stay hidden until they’re revealed together.'
const WAITING_ON = [
  ['lists', 'seal'],
  ['dispositions', 'choose a Force Disposition'],
  ['warlords', 'choose a Warlord'],
] as const

/** What an unrevealed game is still waiting for. */
function sealingHint({
  closed,
  ready,
  team,
  sides,
  checks,
  nameOf,
}: {
  closed: boolean
  ready: boolean
  team: boolean
  sides: Side[]
  checks: ReturnType<typeof sealedEventRevealChecklist>
  nameOf: (userId: string) => string
}) {
  if (closed) return 'The deadline has passed.'
  if (ready) return 'Everyone has sealed. Reveal when you’re ready.'
  if (!team) return LISTS_HIDDEN
  const open = sides.reduce((count, side) => count + openSeats(side), 0)
  if (open) return `${countLabel(open, 'seat')} still open. ${LISTS_HIDDEN}`
  for (const [step, action] of WAITING_ON) {
    const check = checks.find((candidate) => candidate.step === step)
    if (check && 'waiting' in check && !check.done && check.waiting.length)
      return `Waiting on ${namesPhrase(check.waiting.map(nameOf))} to ${action}.`
  }
  return LISTS_HIDDEN
}

function playedIn(game: Game) {
  const played = new Set(game.played.map((pair) => pair.join('|')))
  return (one: string, other: string) => played.has([one, other].toSorted().join('|'))
}

/** A 2v1's solo player faces the paired players; two solo players or two pairs never meet. */
export function unplayedOpponents(game: Game, viewerId: string | null) {
  const own = game.players.find((player) => player.userId === viewerId && player.sealed)
  if (!own) return []
  const havePlayed = playedIn(game)
  return game.players.filter(
    (player) =>
      player.sealed &&
      player.userId !== own.userId &&
      (game.format === '2v1'
        ? (player.teamId === null) !== (own.teamId === null)
        : game.format === '2v2'
          ? player.teamId !== own.teamId
          : true) &&
      !havePlayed(own.userId, player.userId),
  )
}
