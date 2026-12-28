import { useQuery } from '@tanstack/react-query'
import { FileLock2, Swords, Trophy } from 'lucide-react'
import { useEffect, useRef, useState, type RefObject } from 'react'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { TABLE_SHAPES, TABLE_SHAPE_LABELS, type TableShape } from '../../../core/tableShape'
import { Choice } from '../../components/Choice'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../components/Dialog'
import { Problem } from '../../components/Problem'
import { SeatRows, seatOption } from '../../components/Seats'
import { disambiguatedPlayerLabels } from '../../playerLabels'
import { groupLeagueQuery, type QueryData } from '../../queries'
import { refereedSeats, refereedSides, seatedPlayers, seatsFor, type Seat, type SoloPairRole } from '../../seats'
import { useSealedEventSettings } from '../sealedEvents/SealedEventSettingsDialog'
import { usePlayGroupGame, useGroupRefresh, useRefereeGroupGame, type Group } from './group'
import { useStartLeague } from './GroupLeagueLists'

export type GameKind = 'battle' | 'hidden' | 'round-robin' | 'last-list'
type League = QueryData<typeof groupLeagueQuery>

/** The one way into everything a group plays: `kind` is what is being set up, or null while the dialog is closed. */
export function NewGameDialog({
  kind,
  onClose,
  ...props
}: {
  group: Group
  viewerId: string
  kind: GameKind | null
  onKindChange: (kind: GameKind) => void
  onClose: () => void
  onLeagueStarted: () => void
}) {
  // Read as it closes, so a start under way keeps the dialog without drawing it again.
  const pending = useRef(false)
  return (
    <Dialog open={kind !== null} onOpenChange={(open) => !open && !pending.current && onClose()}>
      {kind === null ? null : <NewGame {...props} kind={kind} onClose={onClose} pendingRef={pending} />}
    </Dialog>
  )
}

function NewGame({
  group,
  viewerId,
  kind: chosen,
  onKindChange,
  onClose,
  onLeagueStarted,
  pendingRef,
}: {
  group: Group
  viewerId: string
  kind: GameKind
  onKindChange: (kind: GameKind) => void
  onClose: () => void
  onLeagueStarted: () => void
  pendingRef: RefObject<boolean>
}) {
  // Read again as the dialog opens when the page's own read failed, so opening it again is the way past that.
  const { data: league } = useQuery(groupLeagueQuery(group.token))
  // An organizer who stops being one while the dialog is open keeps only what any member may start.
  const kind = group.organizer ? chosen : 'battle'
  // Every kind is held at once, so what was set for one is still there after a look at another.
  const battle = useGroupBattle(group, viewerId)
  const hidden = useHiddenListGame(group, onClose)
  const started = useStartLeague({ group, elimination: kind === 'last-list', onStarted: () => (onClose(), onLeagueStarted()) })
  const rounds = {
    fields: started.fields,
    ready: started.valid && league === null,
    start: () => started.start.mutate(),
    action: (
      <>
        <Trophy /> {started.start.isPending ? 'Starting…' : 'Start game'}
      </>
    ),
  }
  const setup = { battle, hidden, 'round-robin': rounds, 'last-list': rounds }[kind]
  // Both play over several rounds, and a group runs only one such game at a time.
  const running = leagueRunning(league)
  // Whichever was started holds the dialog, even if the role that offered it is lost meanwhile.
  const pending = battle.pending || hidden.pending || started.start.isPending
  useEffect(() => {
    pendingRef.current = pending
    return () => void (pendingRef.current = false)
  }, [pendingRef, pending])
  return (
    <DialogContent showCloseButton={!pending} aria-busy={pending} size={group.organizer ? 'md' : 'sm'} fit={!group.organizer}>
      <DialogHeader>
        <DialogTitle className="text-2xl">New game</DialogTitle>
        <DialogDescription>Games tracked here count on the group leaderboard.</DialogDescription>
      </DialogHeader>
      <form
        className="contents"
        onSubmit={(event) => {
          event.preventDefault()
          setup.start()
        }}
      >
        <DialogBody>
          {/* A member who isn't an organizer only ever starts a battle, so there is nothing to ask. */}
          {group.organizer ? (
            <Choice
              label="What are you playing?"
              value={kind}
              columns={2}
              options={[
                { value: 'battle', name: 'One battle', detail: 'Starts now. Each of you picks a list at setup.' },
                { value: 'hidden', name: 'Hidden lists', detail: 'Everyone seals a list in secret, then all lists open together.' },
                {
                  value: 'round-robin',
                  name: 'Round robin',
                  detail: running ?? 'Everyone plays everyone once, over as many weeks as you like.',
                  disabled: running !== null,
                },
                {
                  value: 'last-list',
                  name: 'Last list standing',
                  detail: running ?? 'Bring several lists. One that loses is out, and the last player with a list wins.',
                  disabled: running !== null,
                },
              ]}
              disabled={pending}
              onChange={onKindChange}
            />
          ) : null}
          {setup.fields}
        </DialogBody>
        <DialogFooter>
          <Button variant="outline" disabled={pending} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={pending || !setup.ready}>
            {setup.action}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  )
}

/** Why another can't start, if one can't: where the current one stands or, until that is known, that starting one could redraw it. */
function leagueRunning(league: League | undefined) {
  if (league === undefined) return 'Couldn’t check whether one is running. Close this and try again.'
  if (!league) return null
  if (league.complete) return 'Play again from the final table on Overview.'
  return league.published ? 'One is already running on Overview.' : 'One is already being set up on Overview.'
}

function useHiddenListGame(group: Group, onClose: () => void) {
  const refresh = useGroupRefresh(group.token)
  const { fields, valid, save } = useSealedEventSettings({
    mode: { kind: 'create', groupToken: group.token },
    sealedEvent: null,
    onClose: () => {
      onClose()
      void refresh()
    },
  })
  return {
    fields,
    ready: valid,
    pending: save.isPending,
    start: () => save.mutate(),
    action: (
      <>
        <FileLock2 /> {save.isPending ? 'Starting…' : 'Start game'}
      </>
    ),
  }
}

function useGroupBattle(group: Group, viewerId: string) {
  const play = usePlayGroupGame(group.token)
  const referee = useRefereeGroupGame(group.token)
  const opponents = group.members.filter((member) => member.status === 'accepted' && member.userId !== viewerId)
  // An organizer may seat other members and referee their game, so it needs at least two members besides them.
  const [refereeing, setRefereeing] = useState(false)
  const canReferee = group.organizer && opponents.length >= 2
  // A shape is offered only when the group has enough other members to fill it.
  const shapes = TABLE_SHAPES.filter(
    (candidate) => (refereeing ? refereedSeats(candidate) : seatsFor(candidate)).length <= opponents.length,
  )
  const [shape, setShape] = useState<TableShape>('1v1')
  const [role, setRole] = useState<SoloPairRole>('solo')
  const [picked, setPicked] = useState<Record<string, string>>({})
  const seats = refereeing ? refereedSeats(shape) : seatsFor(shape, role)
  // A duel starts against the first member, as most groups have only a few.
  const seatedIn = (seat: Seat) => picked[seat.id] ?? (shape === '1v1' && !refereeing ? (opponents[0]?.userId ?? null) : null)
  const players = seatedPlayers(seats, seatedIn)
  const sides = refereeing ? refereedSides(seats, seatedIn) : null
  const labels = disambiguatedPlayerLabels(opponents.map((member) => ({ id: member.userId, name: member.name })))
  const pending = play.isPending || referee.isPending
  const error = play.error ?? referee.error
  return {
    ready: seats.every(seatedIn),
    pending,
    start: () => (sides ? referee.mutate(sides) : play.mutate({ opponentIds: players.opponentIds, allyId: players.allyId ?? undefined })),
    action: (
      <>
        <Swords /> {pending ? 'Starting…' : 'Start battle'}
      </>
    ),
    fields: (
      <>
        {opponents.length ? (
          <>
            {shapes.length > 1 ? (
              <Choice
                label="Battle format"
                value={shape}
                options={shapes.map((candidate) => ({ value: candidate, ...TABLE_SHAPE_LABELS[candidate] }))}
                columns={3}
                disabled={pending}
                onChange={(next) => (setShape(next), setPicked({}))}
              />
            ) : null}
            {shape === '2v1' && !refereeing ? (
              <Choice
                label="Your role"
                value={role}
                options={[
                  { value: 'solo', name: 'I’m solo', detail: 'Face two opponents' },
                  { value: 'pair', name: 'I’m on the pair', detail: 'Bring an ally' },
                ]}
                columns={2}
                disabled={pending}
                onChange={(next) => (setRole(next), setPicked({}))}
              />
            ) : null}
            <SeatRows
              idPrefix="group-game"
              seats={seats}
              seatedIn={seatedIn}
              groupsFor={(_, taken) => [
                {
                  label: 'Members',
                  items: opponents
                    .filter((member) => !taken.has(member.userId))
                    .map((member) => seatOption({ id: member.userId, name: member.name, image: member.image }, labels)),
                },
              ]}
              onPick={(seat, id) => setPicked((current) => ({ ...current, [seat.id]: id }))}
            />
            {group.organizer ? null : <p className="text-sm text-dim">Each of you picks a list at setup.</p>}
          </>
        ) : (
          <p className="text-sm text-dim">Nobody else is in the group yet. Copy the invite link to bring people in.</p>
        )}
        {canReferee ? (
          <div className="space-y-1.5">
            <label htmlFor="group-game-referee" className="flex items-center justify-between gap-3">
              <span className="text-sm font-medium">Referee a game between members</span>
              <Switch
                id="group-game-referee"
                checked={refereeing}
                disabled={pending}
                onCheckedChange={(next) => (setRefereeing(next), setShape('1v1'), setPicked({}))}
              />
            </label>
            {refereeing ? (
              <p className="text-sm text-dim">
                {seats.length > 2 ? 'All players are' : 'Both players are'} seated now and can play their side from their own phones. You
                can run every side from yours, and the game counts for the group as if they had played it.
              </p>
            ) : null}
          </div>
        ) : null}
        {pending ? <output className="sr-only">Starting battle…</output> : null}
        {error ? <Problem error={error} /> : null}
      </>
    ),
  }
}
