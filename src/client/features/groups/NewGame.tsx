import { useQueries, useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { ArrowLeft, ChevronRight, FileLock2, Grid3x3, Swords, Trophy, UserRoundPlus, type LucideIcon } from 'lucide-react'
import { useEffect, useId, useRef, useState, type ComponentProps, type ReactNode, type RefObject } from 'react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import { HOME_GROUPS_SHOWN } from '../../../core/group'
import { FIXTURES_HASH } from '../../../core/groupLeague'
import { TABLE_SHAPES, TABLE_SHAPE_LABELS, type TableShape } from '../../../core/tableShape'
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
import { AvatarStack } from '../../components/AvatarStack'
import { DisclosureChevron } from '../../components/DisclosureChevron'
import { FieldRow, FieldRows } from '../../components/FieldRow'
import { PeoplePicker } from '../../components/PeoplePicker'
import { Problem } from '../../components/Problem'
import { SeatRows, seatOption } from '../../components/Seats'
import { Segments } from '../../components/Segments'
import { disambiguatedPlayerLabels } from '../../playerLabels'
import { friendshipsQuery, groupLeagueQuery, groupQuery, groupsQuery, meQuery, type QueryData } from '../../queries'
import { refereedSeats, refereedSides, seatedPlayers, seatsFor, type Seat, type SoloPairRole } from '../../seats'
import { useNewBattle } from '../battles/NewBattle'
import { NewGroupButton } from '../friends/PickFriends'
import { usePlayedWith } from '../friends/PlayedWith'
import { homeMemberships } from '../home/homeRouteData'
import { advanceOnboarding } from '../onboarding/onboarding'
import { useSealedEventSettings } from '../sealedEvents/SealedEventSettingsDialog'
import { usePlayGroupGame, useGroupRefresh, useRefereeGroupGame } from './group'
import { useStartLeague } from './GroupLeagueLists'

type GameKind = 'battle' | 'hidden' | 'round-robin' | 'last-list'
type League = NonNullable<QueryData<typeof groupLeagueQuery>>
type Setup = {
  /** What starting it needs answered, and what went wrong. */
  fields: ReactNode
  /** What most games leave as it is, folded behind a line saying how it is set. It stays open on a value that can't be used. */
  settings?: { summary: string; fields: ReactNode; invalid?: boolean }
  ready: boolean
  pending: boolean
  start: () => void
  action: ReactNode
}

const GROUP_GAMES: Record<Exclude<GameKind, 'battle'>, { name: string; icon: LucideIcon; detail: string }> = {
  hidden: { name: 'Hidden lists', icon: FileLock2, detail: 'Everyone seals a list in secret, then all lists open together.' },
  'round-robin': { name: 'Round robin', icon: Grid3x3, detail: 'Everyone plays everyone once, in any order.' },
  'last-list': {
    name: 'Last list standing',
    icon: Trophy,
    detail: 'Bring several lists. One that loses is out, and the last player with a list wins.',
  },
}

type Props = {
  onClose: () => void
  /** Where it was opened from, for product analytics. */
  source: string
  /** Who it opens on, which the reader can still change. */
  friend?: { id: string; name: string }
  group?: { token: string; name: string }
  /** The list a battle opens with. */
  roster?: { id: string; name: string }
}

/** The one way into everything there is to play: a battle first, and each game a group plays on a screen of its own. */
export function NewGameDialog({ open, ...props }: Props & { open: boolean }) {
  // Read as it closes, so a start under way keeps the dialog without drawing it again.
  const pending = useRef(false)
  const [kind, setKind] = useState<GameKind>('battle')
  if (!open && kind !== 'battle') setKind('battle')
  return (
    <Dialog
      sheet="tall"
      open={open}
      onOpenChange={(next) => !next && !pending.current && props.onClose()}
      // Left alone on the battle, as only the dialog's own way of closing leaves a menu under it open.
      onBack={kind === 'battle' ? undefined : () => !pending.current && setKind('battle')}
    >
      {open ? <NewGame {...props} pendingRef={pending} kind={kind} onKindChange={setKind} /> : null}
    </Dialog>
  )
}

const LINE =
  'flex min-h-13 w-full items-center gap-3 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60'

/** Nobody yet, a friend or a group, as the picker holds it. */
const NOBODY = 'nobody'
const friendValue = (id: string) => `friend:${id}`
const groupValue = (token: string) => `group:${token}`
const heldBy = (value: string, kind: 'friend' | 'group') => (value.startsWith(`${kind}:`) ? value.slice(kind.length + 1) : null)

const withFirst = <T,>(rows: readonly T[], first: T | undefined, same: (one: T, other: T) => boolean) =>
  first && !rows.some((row) => same(row, first)) ? [first, ...rows] : [...rows]

function NewGame({
  onClose,
  pendingRef,
  kind,
  onKindChange,
  source,
  friend,
  group,
  roster,
}: Props & {
  pendingRef: RefObject<boolean>
  kind: GameKind
  onKindChange: (kind: GameKind) => void
}) {
  const openedOn = friend ? friendValue(friend.id) : group ? groupValue(group.token) : null
  const [picked, setPicked] = useState(openedOn)
  const { played, unplayed, playedAt, loading } = usePlayedWith()
  const { data: me } = useQuery(meQuery())
  const groupsRead = useQuery(groupsQuery())
  const { data: friendships } = useQuery(friendshipsQuery())
  const groups = withFirst<{ token: string; name: string }>(
    homeMemberships(groupsRead.data ?? []),
    group,
    (one, other) => one.token === other.token,
  )
  const friends = withFirst<{ id: string; name: string; image?: string | null }>(
    friendships?.friends ?? [],
    friend,
    (one, other) => one.id === other.id,
  )
  const rounds = kind === 'round-robin' || kind === 'last-list'
  // Only the groups played in last are read, since each read replays a group's fixtures.
  const leagues = useQueries({
    queries: groups.slice(0, HOME_GROUPS_SHOWN).map(({ token }) => ({ ...groupLeagueQuery(token), enabled: rounds })),
  })
  const running = new Map(
    groups.flatMap(({ token }, at) => (leagues[at]?.data?.complete === false ? [[token, leagues[at].data] as const] : [])),
  )
  const free = rounds ? groups.find(({ token }) => !running.has(token)) : undefined
  const token = (picked && heldBy(picked, 'group')) ?? (kind === 'battle' ? null : ((free ?? groups[0])?.token ?? null))
  const friendId = kind === 'battle' && picked ? heldBy(picked, 'friend') : null
  const who = token ? groupValue(token) : friendId ? friendValue(friendId) : kind === 'battle' ? NOBODY : ''
  const name = groups.find((candidate) => candidate.token === token)?.name ?? 'This group'

  const alone = useOpenBattle({ friendId, roster, source })
  const together = useGroupBattle({
    token: token ?? '',
    viewerId: me?.id ?? null,
    rosterId: roster?.id,
    playedAt: loading ? null : playedAt,
  })
  const hidden = useHiddenListGame(token ?? '', onClose)
  const league = useRoundsGame({ token: token ?? '', name, kind, onClose, onPage: token !== null && token === group?.token })
  const setups = { battle: token ? together : alone, hidden, 'round-robin': league, 'last-list': league }
  const pending = [alone, together, hidden, league].some((each) => each.pending)
  const labels = disambiguatedPlayerLabels(friends)
  const faces = new Map(
    [...played, ...unplayed].map(({ link, people }) => ['group' in link ? groupValue(link.group) : friendValue(link.friend), people]),
  )
  const lastPlayed = [...faces.keys()]
  const place = (value: string) => (lastPlayed.includes(value) ? lastPlayed.indexOf(value) : Infinity)
  const everyone = [
    ...(kind === 'battle'
      ? friends.map((person) => ({
          value: friendValue(person.id),
          name: labels.get(person.id) ?? person.name,
          people: [person],
          group: 'Friends',
        }))
      : []),
    ...groups.map((each) => {
      const busy = rounds ? running.get(each.token) : undefined
      return {
        value: groupValue(each.token),
        name: each.name,
        people: faces.get(groupValue(each.token)) ?? [{ id: each.token, name: each.name }],
        description: busy ? `Already playing ${gamePhrase(busy)}` : undefined,
        group: 'Groups',
      }
    }),
  ].toSorted((one, other) => place(one.value) - place(other.value) || 0)
  const options = [
    ...(kind === 'battle' ? [{ value: NOBODY, name: 'Nobody yet', icon: <UserRoundPlus aria-hidden className="size-5" /> }] : []),
    // Whoever the page it was opened on is about comes first.
    ...everyone.toSorted((one, other) => Number(other.value === openedOn) - Number(one.value === openedOn)),
  ]

  return (
    <GameForm
      kind={kind}
      onKindChange={onKindChange}
      pendingRef={pendingRef}
      pending={pending}
      roster={roster?.name}
      setup={kind === 'battle' || token ? setups[kind] : { ...setups[kind], fields: null, settings: undefined, ready: false }}
    >
      {kind === 'battle' || groups.length ? (
        <WhoWith
          known={openedOn}
          value={who}
          options={options}
          detail={who === NOBODY ? 'Share a link, or play on your own.' : null}
          searchPlaceholder={kind === 'battle' ? 'Search friends and groups…' : 'Search groups…'}
          disabled={pending}
          onChange={setPicked}
        />
      ) : groupsRead.error ? (
        <Problem error={groupsRead.error} />
      ) : groupsRead.data ? (
        <div className="space-y-2">
          <p className="text-sm text-dim">You play this with a group, and you aren’t in one yet.</p>
          <NewGroupButton variant="outline" onCreated={(created) => setPicked(groupValue(created))} />
        </div>
      ) : null}
    </GameForm>
  )
}

const gamePhrase = (league: Pick<League, 'elimination'>) => (league.elimination ? 'last list standing' : 'a round robin')

const battleAction = (pending: boolean) => (
  <>
    <Swords /> {pending ? 'Opening…' : 'Open battle'}
  </>
)

/** A battle with nobody in it yet, or a friend invited to it. */
function useOpenBattle({ friendId, roster, source }: { friendId: string | null; roster: Props['roster']; source: string }): Setup {
  const battle = useNewBattle()
  return {
    fields: null,
    ready: true,
    pending: battle.isPending,
    start: () => {
      advanceOnboarding('battle', 'battle-kind', 'battle-setup-size')
      battle.mutate({ friendId: friendId ?? undefined, rosterId: roster?.id, source })
    },
    action: battleAction(battle.isPending),
  }
}

/** Both games played over several rounds. A group runs one at a time, and starting one puts a finished one in its history. */
function useRoundsGame({
  token,
  name,
  kind,
  onClose,
  onPage,
}: {
  token: string
  name: string
  kind: GameKind
  onClose: () => void
  /** Opened from the group's own page, which then stays the same page. */
  onPage: boolean
}): Setup {
  const navigate = useNavigate()
  // Read again as the dialog opens when the page's own read failed, so opening it again is the way past that.
  const { data: league, isError: unread } = useQuery({ ...groupLeagueQuery(token), enabled: token !== '' })
  const show = () => {
    onClose()
    void navigate({
      to: '/groups/$token',
      params: { token },
      hash: FIXTURES_HASH,
      replace: onPage,
      resetScroll: false,
      state: (state) => ({ ...state, ledTo: undefined }),
    })
  }
  const { start, valid, fields, summary, problem } = useStartLeague({ token, elimination: kind === 'last-list', onStarted: show })
  const busy = league && !league.complete ? league : null
  return {
    fields: unread ? (
      <p className="text-sm text-dim">Couldn’t check whether one is running. Close this and try again.</p>
    ) : busy ? (
      <div className="space-y-2">
        <p className="text-sm text-dim">
          {name} is already {busy.published ? 'playing' : 'setting up'} {gamePhrase(busy)}, and a group plays one of these at a time.
        </p>
        <Button type="button" variant="outline" size="sm" onClick={show}>
          {busy.elimination ? <Trophy /> : <Grid3x3 />} See {busy.elimination ? 'last list standing' : 'the round robin'}
        </Button>
      </div>
    ) : (
      problem
    ),
    settings: unread || busy ? undefined : { summary, fields, invalid: !valid },
    ready: valid && league !== undefined && !busy,
    pending: start.isPending,
    start: () => start.mutate(),
    action: (
      <>
        {kind === 'last-list' ? <Trophy /> : <Grid3x3 />} {start.isPending ? 'Starting…' : 'Start game'}
      </>
    ),
  }
}

function GameForm({
  kind,
  onKindChange,
  pendingRef,
  pending,
  roster,
  setup,
  children,
}: {
  kind: GameKind
  onKindChange: (kind: GameKind) => void
  pendingRef: RefObject<boolean>
  pending: boolean
  /** The list a battle opens with. */
  roster?: string
  setup: Setup
  children: ReactNode
}) {
  useEffect(() => {
    pendingRef.current = pending
    return () => void (pendingRef.current = false)
  }, [pendingRef, pending])
  const game = kind === 'battle' ? null : GROUP_GAMES[kind]
  const title = useRef<HTMLHeadingElement>(null)
  const shown = useRef(kind)
  useEffect(() => {
    // What was pressed went with the screen it was on, so the one it led to takes the keyboard and is read out.
    if (shown.current !== kind) title.current?.focus()
    shown.current = kind
  }, [kind])
  const detail = game?.detail ?? (roster ? `Playing ${roster}` : null)
  return (
    <DialogContent showCloseButton={!pending} aria-busy={pending}>
      <DialogHeader>
        <div className="flex items-center gap-2">
          {game ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Back to New battle"
              disabled={pending}
              className="-ml-1.5"
              onClick={() => onKindChange('battle')}
            >
              <ArrowLeft />
            </Button>
          ) : null}
          <DialogTitle ref={title} tabIndex={-1} className="text-2xl outline-none">
            {game?.name ?? 'New battle'}
          </DialogTitle>
        </div>
        {detail ? <DialogDescription>{detail}</DialogDescription> : null}
      </DialogHeader>
      <form
        className="contents"
        onSubmit={(event) => {
          event.preventDefault()
          setup.start()
        }}
      >
        {/* Each screen starts from its top, wherever the one before was scrolled to. */}
        <DialogBody key={kind}>
          {children}
          {setup.fields}
          {setup.settings ? <Settings key={kind} {...setup.settings} /> : null}
          {/* Only a battle can open with a list, so playing one offers nothing else. */}
          {kind === 'battle' && !roster ? <GroupGames disabled={pending} onPick={onKindChange} /> : null}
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

function GroupGames({ disabled, onPick }: { disabled: boolean; onPick: (kind: GameKind) => void }) {
  const id = useId()
  return (
    // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- A fieldset can't be named by a paragraph.
    <div role="group" aria-labelledby={id} className="space-y-1.5">
      <p id={id} className="eyebrow">
        Or start a group game
      </p>
      <div className="divide-y divide-edge border-y border-edge">
        {(Object.keys(GROUP_GAMES) as (keyof typeof GROUP_GAMES)[]).map((kind) => {
          const { name, icon: Icon, detail } = GROUP_GAMES[kind]
          return (
            <button key={kind} type="button" disabled={disabled} className={cn(LINE, 'hover:bg-raised')} onClick={() => onPick(kind)}>
              <Icon aria-hidden className="size-5 shrink-0 text-dim" />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">{name}</span> <span className="block text-xs text-dim">{detail}</span>
              </span>
              <ChevronRight aria-hidden className="size-4 shrink-0 text-dim" />
            </button>
          )
        })}
      </div>
    </div>
  )
}

function Settings({ summary, fields, invalid = false }: NonNullable<Setup['settings']>) {
  const [open, setOpen] = useState(false)
  return (
    <Collapsible open={open || invalid} onOpenChange={setOpen}>
      {/* Open, the last of its rows closes it. */}
      <CollapsibleTrigger className={cn(LINE, 'border-y border-edge data-panel-open:border-b-transparent')}>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium">Settings</span> <span className="block text-xs text-dim">{summary}</span>
        </span>
        <DisclosureChevron />
      </CollapsibleTrigger>
      <CollapsibleContent className="space-y-4 pt-2">{fields}</CollapsibleContent>
    </Collapsible>
  )
}

/** Opened from a friend's or group's page, it says who that is rather than asking. */
function WhoWith({ known, ...picker }: { known: string | null } & Omit<ComponentProps<typeof PeoplePicker>, 'label'>) {
  const [changing, setChanging] = useState(false)
  const faces = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // Change went as it was pressed.
    if (changing) faces.current?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus()
  }, [changing])
  const answer = known !== null && picker.value === known && !changing ? picker.options.find(({ value }) => value === known) : undefined
  if (!answer)
    return (
      <div ref={faces}>
        <PeoplePicker label="Who with" {...picker} />
      </div>
    )
  return (
    <div className="flex items-center gap-3">
      {answer.people ? <AvatarStack people={answer.people} /> : null}
      <div className="min-w-0 flex-1">
        <p className="eyebrow">Who with</p>
        <p className="truncate font-semibold">{answer.name}</p>
      </div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-label="Change who with"
        disabled={picker.disabled}
        onClick={() => setChanging(true)}
      >
        Change
      </Button>
    </div>
  )
}

function useHiddenListGame(token: string, onClose: () => void): Setup {
  const refresh = useGroupRefresh(token)
  const { fields, summary, status, valid, save } = useSealedEventSettings({
    mode: { kind: 'create', groupToken: token },
    sealedEvent: null,
    onClose: () => {
      onClose()
      void refresh()
    },
  })
  return {
    fields: status,
    settings: { summary, fields, invalid: !valid },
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

function useGroupBattle({
  token,
  viewerId,
  rosterId,
  playedAt,
}: {
  token: string
  viewerId: string | null
  rosterId?: string
  /** Null while it loads. The first opponent starts out picked, so none show until their order is known. */
  playedAt: ((id: string) => number | null) | null
}): Setup {
  const { data: group, error: unread } = useQuery({ ...groupQuery(token), enabled: token !== '' })
  const play = usePlayGroupGame(token)
  const referee = useRefereeGroupGame(token)
  const opponents = (group?.members ?? [])
    .filter((member) => member.status === 'accepted' && member.userId !== viewerId)
    .map((member) => ({ ...member, playedAt: playedAt?.(member.userId) ?? 0 }))
    .toSorted((one, other) => other.playedAt - one.playedAt)
  // Refereeing seats two people besides the reader.
  const canReferee = opponents.length >= 2
  const [wantsReferee, setRefereeing] = useState(false)
  const refereeing = wantsReferee && canReferee
  // A shape is offered only when the group has enough other members to fill it.
  const shapes = TABLE_SHAPES.filter(
    (candidate) => (refereeing ? refereedSeats(candidate) : seatsFor(candidate)).length <= opponents.length,
  )
  // What was set for one group may not fit the next one picked.
  const [wantedShape, setShape] = useState<TableShape>('1v1')
  const shape = shapes.includes(wantedShape) ? wantedShape : '1v1'
  const [role, setRole] = useState<SoloPairRole>('solo')
  const [picked, setPicked] = useState<Record<string, string>>({})
  const seats = refereeing ? refereedSeats(shape) : seatsFor(shape, role)
  // A duel starts against whoever was played last.
  const seatedIn = (seat: Seat) =>
    opponents.find((member) => member.userId === picked[seat.id])?.userId ??
    (shape === '1v1' && !refereeing ? (opponents[0]?.userId ?? null) : null)
  const players = seatedPlayers(seats, seatedIn)
  const sides = refereeing ? refereedSides(seats, seatedIn) : null
  const labels = disambiguatedPlayerLabels(opponents.map((member) => ({ id: member.userId, name: member.name })))
  const pending = play.isPending || referee.isPending
  const error = play.error ?? referee.error
  return {
    settings:
      shapes.length > 1 || canReferee
        ? {
            summary: [`${TABLE_SHAPE_LABELS[shape].name}, ${TABLE_SHAPE_LABELS[shape].count}`, ...(refereeing ? ['You referee'] : [])].join(
              ' · ',
            ),
            fields: (
              <>
                {shapes.length > 1 ? (
                  <Segments
                    label="Battle format"
                    value={shape}
                    options={shapes.map((candidate) => ({ value: candidate, ...TABLE_SHAPE_LABELS[candidate] }))}
                    disabled={pending}
                    onChange={(next) => (setShape(next), setPicked({}))}
                  />
                ) : null}
                {shape === '2v1' && !refereeing ? (
                  <Segments
                    label="Your role"
                    value={role}
                    options={[
                      { value: 'solo', name: 'I’m solo', detail: 'Face two opponents' },
                      { value: 'pair', name: 'I’m on the pair', detail: 'Bring an ally' },
                    ]}
                    disabled={pending}
                    onChange={(next) => (setRole(next), setPicked({}))}
                  />
                ) : null}
                {canReferee ? (
                  <FieldRows>
                    <FieldRow
                      label="Referee a game between others"
                      htmlFor="group-game-referee"
                      help={
                        refereeing
                          ? `${seats.length > 2 ? 'All players are' : 'Both players are'} seated now and can play their side from their own phones. You can run every side from yours, and the game counts for the group as if they had played it.`
                          : null
                      }
                    >
                      <Switch
                        id="group-game-referee"
                        checked={refereeing}
                        disabled={pending}
                        onCheckedChange={(next) => (setRefereeing(next), setShape('1v1'), setPicked({}))}
                      />
                    </FieldRow>
                  </FieldRows>
                ) : null}
              </>
            ),
          }
        : undefined,
    ready: Boolean(group && playedAt) && seats.every(seatedIn),
    pending,
    start: () => {
      advanceOnboarding('battle', 'battle-kind', 'battle-setup-size')
      if (sides) referee.mutate(sides)
      else play.mutate({ opponentIds: players.opponentIds, allyId: players.allyId ?? undefined, rosterId })
    },
    action: battleAction(pending),
    fields: unread ? (
      <Problem error={unread} />
    ) : !group || !playedAt ? null : (
      <>
        {opponents.length ? (
          <>
            {seats.length === 1 ? (
              <PeoplePicker
                label={seats[0]!.label}
                value={seatedIn(seats[0]!)}
                options={opponents.map((member) => ({
                  value: member.userId,
                  name: labels.get(member.userId) ?? member.name,
                  people: [{ ...member, id: member.userId }],
                }))}
                searchPlaceholder="Search players…"
                disabled={pending}
                onChange={(id) => setPicked({ [seats[0]!.id]: id })}
              />
            ) : (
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
            )}
          </>
        ) : (
          <p className="text-sm text-dim">Nobody else is here yet. Add people or send an invite link first.</p>
        )}
        {pending ? <output className="sr-only">Starting battle…</output> : null}
        {error ? <Problem error={error} /> : null}
      </>
    ),
  }
}
