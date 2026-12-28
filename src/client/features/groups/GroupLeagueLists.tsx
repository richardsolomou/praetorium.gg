import { useMutation, useQuery } from '@tanstack/react-query'
import { FileLock2, Lock } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { pointsBudgetError, pointsLabel } from '../../../core/battle'
import { LEAGUE_LISTS_DEFAULT, LEAGUE_LISTS_MAX, LEAGUE_LISTS_MIN, type ListVariety } from '../../../core/leagueElimination'
import { SEALED_EVENT_DEFAULT_ROSTER_LIMIT } from '../../../core/sealedEvent'
import { Choice } from '../../components/Choice'
import { Problem } from '../../components/Problem'
import { countLabel } from '../../text'
import { drawGroupLeague, startSealedGroupLeague, type groupLeague } from '../../functions'
import { sealedEventQuery } from '../../queries'
import { useEntrantGroups } from '../sealedEvents/SealedEventEntrants'
import { SealedListLine, useRevealedFaction } from '../sealedEvents/SealedEventArmies'
import { UnsealRoster } from '../sealedEvents/SealedEventUnseal'
import { useSealList } from '../sealedEvents/SealList'
import { SealedEventRuleFields } from '../sealedEvents/SealedEventRuleFields'
import { useSealedEventRefresh } from '../sealedEvents/sealedEvent'
import { SealedEventRosterSharing } from '../sealedEvents/SealedEventRosterSharing'
import { memberNameOf, useGroupRefresh, type Group } from './group'
import { SealingPlayer } from './SealingPlayer'

type League = NonNullable<Awaited<ReturnType<typeof groupLeague>>>
type LeagueGame = NonNullable<League['game']>
type LeagueRule = Parameters<typeof SealedEventRuleFields>[0]['value']

export const leaguePoints = (game: LeagueGame) => pointsLabel(game.pointsBudget ?? game.rosterLimit ?? SEALED_EVENT_DEFAULT_ROSTER_LIMIT)

/** A new league's settings and how to start it, which New game frames. */
export function useStartLeague({ group, onStarted }: { group: Group; onStarted: () => void }) {
  const refresh = useGroupRefresh(group.token)
  const [format, setFormat] = useState<'round-robin' | 'elimination'>('round-robin')
  const [listsEach, setListsEach] = useState(LEAGUE_LISTS_DEFAULT)
  const [variety, setVariety] = useState<ListVariety>('detachments')
  const [sealing, setSealing] = useState(false)
  const elimination = format === 'elimination'
  const sealed = elimination || sealing
  const [rule, setRule] = useState<LeagueRule>({
    format: '1v1',
    rosterLimit: SEALED_EVENT_DEFAULT_ROSTER_LIMIT,
    allowances: [],
    rounds: null,
    teams: null,
    pointsBudget: null,
    soloPoints: null,
    allyPoints: null,
    sharedPoints: false,
  })
  const start = useMutation({
    mutationFn: () =>
      sealed
        ? startSealedGroupLeague({
            data: {
              token: group.token,
              rosterLimit: rule.rosterLimit,
              pointsBudget: rule.pointsBudget,
              allowances: rule.allowances,
              elimination: elimination ? { listsEach, variety } : null,
            },
          })
        : drawGroupLeague({ data: { token: group.token } }),
    // Waited for either way: the League tab exists only once the group is read with its league, and a start whose answer was lost
    // may have made one, which a second press would redraw.
    onSettled: async (_, error) => {
      await refresh()
      if (!error) onStarted()
    },
  })
  return {
    start,
    valid: !sealed || !pointsBudgetError(rule.rosterLimit, rule.pointsBudget),
    fields: (
      <>
        <Choice
          label="League format"
          value={format}
          columns={2}
          options={[
            { value: 'round-robin', name: 'Round robin', detail: 'Everyone plays everyone once.' },
            { value: 'elimination', name: 'List elimination', detail: 'A list that loses is out. The last player with a list wins.' },
          ]}
          disabled={start.isPending}
          onChange={setFormat}
        />
        {elimination ? (
          <>
            <div className="space-y-1.5">
              <Label htmlFor="league-lists-each">Lists per player</Label>
              <Select value={String(listsEach)} disabled={start.isPending} onValueChange={(value) => value && setListsEach(Number(value))}>
                <SelectTrigger id="league-lists-each" className="h-11 w-full">
                  <SelectValue>{() => countLabel(listsEach, 'list')}</SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {Array.from({ length: LEAGUE_LISTS_MAX - LEAGUE_LISTS_MIN + 1 }, (_, at) => LEAGUE_LISTS_MIN + at).map((count) => (
                    <SelectItem key={count} value={String(count)}>
                      {countLabel(count, 'list')}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-dim">Everyone seals theirs before it starts. More lists make a longer league.</p>
            </div>
            <Choice
              label="A player’s lists need"
              value={variety}
              options={[
                { value: 'detachments', name: 'Different detachments', detail: 'One faction is enough to take part.' },
                { value: 'factions', name: 'Different factions', detail: 'For players with several armies.' },
                { value: 'any', name: 'No limit', detail: 'Even the same list again.' },
              ]}
              disabled={start.isPending}
              onChange={setVariety}
            />
          </>
        ) : (
          <div className="space-y-1.5">
            <label htmlFor="league-sealed" className="flex items-center justify-between gap-3">
              <span className="text-sm font-medium">Seal lists before it starts</span>
              <Switch id="league-sealed" checked={sealed} disabled={start.isPending} onCheckedChange={setSealing} />
            </label>
            <p className="text-sm text-dim">
              {sealed
                ? 'Each player seals one list in secret to join. Publishing reveals them all, and every game is played with them.'
                : 'Each of you picks a list when a game starts.'}
            </p>
          </div>
        )}
        {sealed ? (
          <SealedEventRuleFields
            value={rule}
            pairing={false}
            duel
            shapeLock={null}
            disabled={start.isPending}
            onChange={(next) => setRule({ ...next, format: '1v1' })}
          />
        ) : null}
        {start.error ? <Problem error={start.error} /> : null}
      </>
    ),
  }
}

/** In a draft league that seals lists, sealing one is joining. */
export function SealLeagueList({
  group,
  game,
  sealed,
  primary,
  label,
}: {
  group: Group
  game: LeagueGame
  sealed: boolean
  primary: boolean
  /** Where a player seals more than one, what this one's button says. */
  label?: string
}) {
  const refreshGame = useSealedEventRefresh(game.token)
  const refreshGroup = useGroupRefresh(group.token)
  // Every league game is one on one, so each list plays alone and seals its Force Disposition.
  const seal = useSealList({
    token: game.token,
    playsAlone: true,
    requiredLimit: game.rosterLimit,
    pointsBudget: game.pointsBudget,
    revealed: game.revealedAt !== null,
    onSealed: () => Promise.all([refreshGame(), refreshGroup()]),
  })
  return (
    <>
      <Button variant={sealed || !primary ? 'outline' : 'default'} onClick={seal.open}>
        {sealed ? (
          <>
            <Lock /> {label ?? 'Swap your list'}
          </>
        ) : game.revealedAt !== null ? (
          <>
            <FileLock2 /> {label ?? 'Seal a replacement'}
          </>
        ) : (
          <>
            <FileLock2 /> {label ?? 'Seal a list to join'}
          </>
        )}
      </Button>
      {seal.element}
    </>
  )
}

export function LeagueSealing({
  group,
  league,
  game,
  viewerId,
}: {
  group: Group
  league: League
  game: LeagueGame
  viewerId: string | null
}) {
  // Only the viewer's own list is named before the reveal, so nobody else needs the record.
  const { data: record } = useQuery({ ...sealedEventQuery(game.token), enabled: viewerId !== null && game.sealedIds.includes(viewerId) })
  const ownList = record?.entries.find((entry) => entry.userId === viewerId)?.rosterName ?? null
  return (
    <ul aria-label="Sealed lists" className="divide-y divide-edge">
      {league.players.map((player) => (
        <SealingPlayer
          key={player.userId}
          group={group}
          userId={player.userId}
          viewerId={viewerId}
          sealed={game.sealedIds.includes(player.userId)}
          list={player.userId === viewerId ? ownList : null}
        />
      ))}
    </ul>
  )
}

export function useLeagueLists({
  group,
  game,
  viewerId,
  playerIds,
}: {
  group: Group
  game: LeagueGame | null
  viewerId: string | null
  /** A running league's players, whose lists stay listed while unsealed. */
  playerIds?: readonly string[]
}) {
  const { data: record } = useQuery({ ...sealedEventQuery(game?.token ?? ''), enabled: game !== null })
  const nameOf = memberNameOf(group)
  const factionOf = useRevealedFaction()
  const running = playerIds !== undefined
  const entries = record?.entries.filter((entry) => (playerIds ?? game?.sealedIds ?? []).includes(entry.userId)) ?? []
  const groups = useEntrantGroups(record ?? undefined, entries, (entry) => nameOf(entry.userId))
  if (!game || !record) return null
  const revealed = new Map(groups.flatMap((side) => side.entries).map((entry) => [entry.userId, entry]))
  const own = entries.find((entry) => entry.userId === viewerId)
  return {
    own: own?.submitted ? (
      <SealedEventRosterSharing token={game.token} eventToken={game.token} userId={own.userId} />
    ) : running && own ? (
      <SealLeagueList group={group} game={game} sealed={false} primary />
    ) : null,
    detail: (userId: string) => {
      const entry = revealed.get(userId)
      return entry ? (
        <SealedListLine
          entry={entry}
          faction={factionOf(entry)}
          className="text-xs"
          view={{ token: game.token, eventToken: game.token, label: nameOf(userId) }}
        />
      ) : null
    },
    actions: (userId: string) => {
      const entry = revealed.get(userId)
      if (!entry?.army) return null
      const named = nameOf(userId)
      return running && group.organizer ? (
        <UnsealRoster token={game.token} eventToken={game.token} userId={userId} label={named} labelled />
      ) : null
    },
  }
}
