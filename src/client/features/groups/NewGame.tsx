import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { FileLock2, Swords, Trophy } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { FIXTURES_HASH } from '../../../core/groupLeague'
import { TABLE_SHAPES, TABLE_SHAPE_LABELS, type TableShape } from '../../../core/tableShape'
import { Choice } from '../../components/Choice'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/Dialog'
import { Problem } from '../../components/Problem'
import { SearchableSelect, ungrouped } from '../../components/SearchableSelect'
import { SeatRows, seatOption } from '../../components/Seats'
import { disambiguatedPlayerLabels } from '../../playerLabels'
import { groupLeagueQuery, groupsQuery, type QueryData } from '../../queries'
import { refereedSeats, refereedSides, seatedPlayers, seatsFor, type Seat, type SoloPairRole } from '../../seats'
import { useNewBattle } from '../battles/NewBattle'
import { NewGroupButton } from '../friends/PickFriends'
import { homeMemberships } from '../home/homeRouteData'
import { advanceOnboarding } from '../onboarding/onboarding'
import { useSealedEventSettings } from '../sealedEvents/SealedEventSettingsDialog'
import { gameName, usePlayGroupGame, useGroupRefresh, useRefereeGroupGame, type Group } from './group'
import { useStartLeague } from './GroupLeagueLists'

export type GameKind = 'battle' | 'hidden' | 'round-robin' | 'last-list'
type League = QueryData<typeof groupLeagueQuery>

type Friend = { id: string; name: string }
type Setup = { fields: ReactNode; ready: boolean; pending: boolean; start: () => void; action: ReactNode }

type GameProps = {
  kind: GameKind
  onKindChange: (kind: GameKind) => void
  onClose: () => void
  pendingRef: RefObject<boolean>
}
type GroupGameProps = { group: Group; viewerId: string; onOpenLeague: () => void }
type AnyGameProps = { group?: undefined; friend?: Friend; source: string }

/** The one way into everything there is to play: `kind` is what is being set up, or null while the dialog is closed. */
export function NewGameDialog({
  kind,
  ...props
}: Omit<GameProps, 'kind' | 'pendingRef'> & {
  kind: GameKind | null
} & (GroupGameProps | AnyGameProps)) {
  // Read as it closes, so a start under way keeps the dialog without drawing it again.
  const pending = useRef(false)
  return (
    <Dialog sheet="tall" open={kind !== null} onOpenChange={(open) => !open && !pending.current && props.onClose()}>
      {kind === null ? null : props.group ? (
        <GroupGame {...props} kind={kind} pendingRef={pending} />
      ) : (
        <AnyGame {...props} kind={kind} pendingRef={pending} />
      )}
    </Dialog>
  )
}

function GroupGame({ group, viewerId, onOpenLeague, ...props }: GameProps & GroupGameProps) {
  const battle = useGroupBattle(group, viewerId)
  const games = useGroupGames(group.token, props.kind, props.onClose, onOpenLeague)
  return (
    <GameForm
      {...props}
      description="It counts towards your score together."
      battleDetail="Starts now. Each of you picks a list at setup."
      setups={{ battle, ...games }}
    />
  )
}

/** Away from a group's page a battle opens straight away, and what only a group plays asks which one. */
function AnyGame({ friend, source, ...props }: GameProps & AnyGameProps) {
  const navigate = useNavigate()
  const groups = useQuery(groupsQuery())
  const memberships = homeMemberships(groups.data ?? [])
  const [picked, setPicked] = useState<string | null>(null)
  const token = picked ?? memberships[0]?.token ?? ''
  const battle = useNewBattle()
  const games = useGroupGames(token, props.kind, props.onClose, () => {
    void navigate({ to: '/groups/$token', params: { token }, hash: FIXTURES_HASH })
  })
  const pending = Object.values(games).some((game) => game.pending)
  return (
    <GameForm
      {...props}
      description="One battle, or a game for a whole group."
      battleDetail={friend ? `Opens now, and ${friend.name} gets an invite.` : 'Opens now. Add your opponent and armies there.'}
      setups={{
        battle: {
          fields: null,
          ready: true,
          pending: battle.isPending,
          start: () => {
            advanceOnboarding('battle', 'battle-kind', 'battle-setup-size')
            battle.mutate({ friendId: friend?.id, source })
          },
          action: (
            <>
              <Swords /> {battle.isPending ? 'Opening…' : 'Open battle'}
            </>
          ),
        },
        ...games,
      }}
    >
      {props.kind === 'battle' ? null : memberships.length || picked ? (
        <div>
          <Label htmlFor="new-game-group" className="eyebrow">
            Group
          </Label>
          <SearchableSelect
            id="new-game-group"
            ariaLabel="Group"
            groups={ungrouped(memberships.map((group) => ({ value: group.token, label: group.name })))}
            value={token}
            onValueChange={setPicked}
            placeholder="Choose a group"
            searchPlaceholder="Search groups…"
            className="mt-1 h-11"
            disabled={pending}
          />
        </div>
      ) : groups.error ? (
        <Problem error={groups.error} />
      ) : groups.data ? (
        <div className="space-y-2">
          <p className="text-sm text-dim">You play this with a group, and you aren’t in one yet.</p>
          <NewGroupButton variant="outline" onCreated={setPicked} />
        </div>
      ) : null}
    </GameForm>
  )
}

/** What a group plays besides one battle; an empty `token` is no group chosen yet, so neither can start. */
function useGroupGames(token: string, kind: GameKind, onClose: () => void, openLeague: () => void) {
  // Read again as the dialog opens when the page's own read failed, so opening it again is the way past that.
  const { data: league, isError: unread } = useQuery({ ...groupLeagueQuery(token), enabled: token !== '' })
  // All are held at once, so what was set for one is still there after a look at another.
  const hidden = useHiddenListGame(token, onClose)
  const started = useStartLeague({ token, elimination: kind === 'last-list', onStarted: () => (onClose(), openLeague()) })
  const chosen = token !== ''
  // Both play over several rounds, and a group runs one such game at a time.
  const rounds = league
    ? {
        fields: <p className="text-sm text-dim">{leagueStanding(league)}</p>,
        ready: true,
        pending: false,
        start: () => (onClose(), openLeague()),
        action: (
          <>
            <Trophy /> Open {gameName(league).toLowerCase()}
          </>
        ),
      }
    : {
        fields: unread ? (
          <p className="text-sm text-dim">Couldn’t check whether one is running. Close this and try again.</p>
        ) : chosen ? (
          started.fields
        ) : null,
        ready: chosen && started.valid && league === null,
        pending: started.start.isPending,
        start: () => started.start.mutate(),
        action: (
          <>
            <Trophy /> {started.start.isPending ? 'Starting…' : 'Start game'}
          </>
        ),
      }
  return {
    hidden: { ...hidden, fields: chosen ? hidden.fields : null, ready: chosen && hidden.ready },
    'round-robin': rounds,
    'last-list': rounds,
  }
}

function GameForm({
  kind,
  onKindChange,
  pendingRef,
  description,
  battleDetail,
  setups,
  children,
}: GameProps & {
  description: string
  battleDetail: string
  setups: Record<GameKind, Setup>
  children?: ReactNode
}) {
  const setup = setups[kind]
  const pending = Object.values(setups).some((each) => each.pending)
  useEffect(() => {
    pendingRef.current = pending
    return () => void (pendingRef.current = false)
  }, [pendingRef, pending])
  return (
    <DialogContent showCloseButton={!pending} aria-busy={pending} size="md">
      <DialogHeader>
        <DialogTitle className="text-2xl">New battle</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </DialogHeader>
      <form
        className="contents"
        onSubmit={(event) => {
          event.preventDefault()
          setup.start()
        }}
      >
        <DialogBody>
          <Choice
            label="What are you playing?"
            value={kind}
            options={[
              { value: 'battle', name: 'One battle', detail: battleDetail },
              { value: 'hidden', name: 'Hidden lists', detail: 'Everyone seals a list in secret, then all lists open together.' },
              { value: 'round-robin', name: 'Round robin', detail: 'Everyone plays everyone once, in any order.' },
              {
                value: 'last-list',
                name: 'Last list standing',
                detail: 'Bring several lists. One that loses is out, and the last player with a list wins.',
              },
            ]}
            disabled={pending}
            onChange={onKindChange}
          />
          {children}
          {setup.fields}
        </DialogBody>
        <DialogFooter>
          <DialogClose disabled={pending} render={<Button variant="outline" />}>
            Cancel
          </DialogClose>
          <Button data-onboarding="start-battle-kind" type="submit" disabled={pending || !setup.ready}>
            {setup.action}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  )
}

/** A group runs one at a time, so where that one stands takes the place of starting another. */
function leagueStanding(league: NonNullable<League>) {
  const name = league.elimination ? 'last list standing' : 'a round robin'
  if (league.complete) return `This group has finished ${name}. Open it to play again, or end it to start something else.`
  return league.published
    ? `This group is already playing ${name}. Open it to play your games, or end it to start another.`
    : `This group is already setting up ${name}. Open it to join or publish it.`
}

function useHiddenListGame(token: string, onClose: () => void) {
  const refresh = useGroupRefresh(token)
  const { fields, valid, save } = useSealedEventSettings({
    mode: { kind: 'create', groupToken: token },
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
  // Refereeing seats two people besides the reader.
  const [refereeing, setRefereeing] = useState(false)
  const canReferee = opponents.length >= 2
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
                  label: 'Friends here',
                  items: opponents
                    .filter((member) => !taken.has(member.userId))
                    .map((member) => seatOption({ id: member.userId, name: member.name, image: member.image }, labels)),
                },
              ]}
              onPick={(seat, id) => setPicked((current) => ({ ...current, [seat.id]: id }))}
            />
          </>
        ) : (
          <p className="text-sm text-dim">Nobody else is here yet. Add people or send an invite link first.</p>
        )}
        {canReferee ? (
          <div className="space-y-1.5">
            <label htmlFor="group-game-referee" className="flex items-center justify-between gap-3">
              <span className="text-sm font-medium">Referee a game between others</span>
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
