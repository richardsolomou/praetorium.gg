import { useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { ArrowRight, Check, Eye, FileLock2, Play, ShieldCheck, Swords, UserPlus } from 'lucide-react'
import { posthog } from 'posthog-js'
import { useEffect, useState, type ReactNode } from 'react'
import { warmLocalRules } from '../../offline/construction'
import { afterPaint } from '../../afterPaint'
import { Button } from '@/components/ui/button'
import { buttonClass } from '../../components/buttonClass'
import { GAME_SIZES, pointsSize } from '../../../core/battle'
import {
  isTeamFormat,
  sealedEventRegistrationFull,
  sealedEventEntryPoints,
  sealedEventRevealChecklist,
  sealedEventSharesPoints,
  sealedEventSealingClosed,
  sealedEventStage,
  sealedEventTableShape,
  mayRevealSealedEvent,
  readsAlliedSealedEventRoster,
  readsSealedRoster,
  sealedEventPlaysAlone,
  type SealedEventEntryView,
  ownTable,
} from '../../../core/sealedEvent'
import { createSealedEventBattle, joinSealedEvent, submitSealedEventRoster } from '../../functions'
import { rosterWaivers, WaiverConfirmDialog } from '../../components/FormatWaivers'
import { entrantLabels } from '../../playerLabels'
import { battlesFrom, type QueryData, sealedEventBattlesQuery, sealedEventResultsQuery } from '../../queries'
import { TournamentBattles } from './TournamentBattles'
import type { BattleListSearch, BattlesSearch } from '../battles/battleSearch'
import type { BattleOrder } from '../../../core/battleFilter'
import type { SavedRoster } from '../rosters/rosterLibrary'
import { DoublesBattleChooser, SealedEventBattleChooser, OneOnOneBattleChooser, startBattleLabel } from './SealedEventBattleChoosers'
import { EntrantGroup, EntrantList, EntrantRow, sealStatus, useEntrantGroups, ViewRosterButton } from './SealedEventEntrants'
import { SectionHeading } from '../../components/SectionHeading'
import { useSealDisposition } from './SealDisposition'
import {
  doublesTeams,
  entryProgress,
  entryRules,
  eventName,
  sealedEventNextStep,
  sealedEventNoun,
  namesPhrase,
  organizerName,
  useSealedEventRefresh,
  type EntryStage,
  type EntryStep,
  type SealedEvent,
} from './sealedEvent'
import { InvitePanel, OrganizerEntrants } from './SealedEventOrganizer'
import { SealedEventArmies } from './SealedEventArmies'
import { OpenTableBattlefield } from './OpenTableBattlefield'
import { SealedEventReadiness, RevealRostersDialog } from './SealedEventReadiness'
import { RosterChooser } from './SealedEventRosterChooser'
import { SealedEventCombatDialog } from './SealedEventCombatDialog'
import { SealedEventResults } from './SealedEventResults'
import { useNow } from '../../useNow'
import { forfeited, SealedEventRounds, swissProgress } from './SealedEventRounds'
import { SquadAction, StartSquad } from './SealedEventSquads'
import { TeamDispositionPanel } from './SealedEventTeamDisposition'
import { TeamWarlordPanel } from './SealedEventTeamWarlord'
import { SealedEventRosterSharing } from './SealedEventRosterSharing'
import { Problem } from '../../components/Problem'
import { formatList } from '../../text'
import { useStartBattle } from '../battles/useStartBattle'
import { useMoment } from '../../dates'

export type TournamentBattlesSearch = Omit<BattlesSearch, 'view'>
const battleListOf = ({ order: _order, ...search }: TournamentBattlesSearch): BattleListSearch => search

type ClickAction = {
  label: string
  icon?: ReactNode
  variant?: 'default' | 'outline'
  pending?: boolean
  /** Marks the reveal, which the sealed event guide points at. */
  reveal?: true
  onClick: () => void
}
type Action = ClickAction | { label: string; to: '/sign-in' | '/tournaments' } | { label: string; battle: string }

type Status = {
  title: string
  detail?: string
  sealed?: true
  action?: Action
  /** A quieter second press, kept when the reveal takes over the card's action. */
  secondary?: ClickAction
  steps?: EntryStep[]
}

export function SealedEventView({
  sealedEvent,
  token,
  viewerId,
  isOrganizer,
  startBattle,
  chooseRoster,
  battles,
  onBattles,
}: {
  battles: TournamentBattlesSearch
  onBattles: (next: BattleListSearch, order: BattleOrder | undefined) => void
  sealedEvent: SealedEvent
  token: string
  viewerId: string | null
  isOrganizer: boolean
  startBattle?: boolean
  chooseRoster?: boolean
}) {
  const { defaultMissionPackId, openBattle } = useStartBattle()
  const refresh = useSealedEventRefresh(token)
  // Sealing a roster and starting a battle price lists with the rules on this device, which take a moment to prepare.
  useEffect(() => warmLocalRules(), [])
  const revealed = Boolean(sealedEvent.revealedAt)
  const battleHistory = useInfiniteQuery({ ...sealedEventBattlesQuery(token, sealedEvent.eventToken), enabled: revealed })
  const { data: results } = useQuery({ ...sealedEventResultsQuery(token, sealedEvent.eventToken), enabled: revealed })
  const moment = useMoment()
  const now = useNow(sealedEvent.sealBy)
  const [choosingBattle, setChoosingBattle] = useState(Boolean(startBattle))
  const [simulating, setSimulating] = useState<string | null>(null)
  const [revealing, setRevealing] = useState(false)
  // A join can wait in the offline queue, so the chooser opens once the sealed event shows the entry, not on the reply.
  const [chooseOnEntry, setChooseOnEntry] = useState(false)
  const join = useMutation({
    mutationFn: () => joinSealedEvent({ data: { token, eventToken: sealedEvent.eventToken } }),
    onSuccess: async () => {
      setChooseOnEntry(true)
      await refresh()
    },
  })
  const battleFormat = sealedEventTableShape(sealedEvent.format)
  const battle = useMutation({
    onMutate: () => posthog.capture('battle_creation_submitted', { format: battleFormat, source: 'sealed-event' }),
    onError: () => posthog.capture('battle_creation_failed', { format: battleFormat, reason: 'request', source: 'sealed-event' }),
    mutationFn: async (players: { opponentId: string; allyId?: string; secondOpponentId?: string }) =>
      createSealedEventBattle({
        data: { token, eventToken: sealedEvent.eventToken, ...players, missionPackId: await defaultMissionPackId() },
      }),
    onSuccess: ({ token: battleToken }) => openBattle(battleToken),
  })
  // Counted when the chooser appears, whether the page or a casual battle's sealed event prompt opened it.
  useEffect(() => {
    if (choosingBattle) posthog.capture('battle_creation_started', { source: 'sealed-event' })
  }, [choosingBattle])
  const openBattleChooser = () => {
    battle.reset()
    setChoosingBattle(true)
  }
  const closeBattleChooser = () => {
    battle.reset()
    setChoosingBattle(false)
  }

  const eventBattles = battlesFrom(battleHistory.data)
  const ownEntry = viewerId ? sealedEvent.entries.find((entry) => entry.userId === viewerId) : undefined
  const seal = useSealRoster({ sealedEvent, token, ownEntry, revealed, startOpen: Boolean(chooseRoster), refresh })
  const entryStatusNow = ownEntry?.status
  // A duel needs nothing from the organizer before a roster, so a new entrant's next step opens straight away.
  const duel = !isTeamFormat(sealedEvent.format)
  if (chooseOnEntry && entryStatusNow === 'accepted') {
    setChooseOnEntry(false)
    if (duel && !revealed) seal.show()
  }
  const accepted = sealedEvent.entries.filter((entry) => entry.status === 'accepted')
  const sealedEntrants = accepted.filter((entry) => entry.submitted)
  const labels = entrantLabels(sealedEvent.entries)
  const label = (entry: SealedEventEntryView) => labels.get(entry.userId) ?? entry.name
  const ownTeam = ownEntry?.teamId ? (doublesTeams(accepted).find((team) => team.id === ownEntry.teamId)?.members ?? []) : []
  const ownSideSealed =
    sealedEvent.format === '2v2' || ownEntry?.teamId ? ownTeam.length === 2 && ownTeam.every((entry) => entry.submitted) : true
  // A legacy event fixed no size, so a 1v1 there is only between rosters sealed at the same one.
  const oneOnOneEntrants =
    sealedEvent.format === null
      ? sealedEntrants.filter(
          (entry) =>
            typeof ownEntry?.sealedLimit === 'number' &&
            GAME_SIZES.some((size) => size.limit === ownEntry.sealedLimit) &&
            entry.sealedLimit === ownEntry.sealedLimit,
        )
      : sealedEntrants
  const readsRoster = (entry: SealedEventEntryView) => entry.submitted && readsSealedRoster(sealedEvent.format, ownEntry ?? null, entry)
  const allies = ownEntry && !revealed ? accepted.filter((entry) => readsAlliedSealedEventRoster(sealedEvent.format, entry, ownEntry)) : []
  const swiss = sealedEvent.rounds !== null
  const swissProgressNow = swissProgress(sealedEvent, eventBattles)
  const table = swiss ? ownTable(sealedEvent, viewerId, swissProgressNow.round) : undefined
  // At a team tournament the viewer's team meets another before any of its players has a table.
  const ownMeeting = sealedEvent.squadMatches.find(
    (match) => match.round === swissProgressNow.round && ownEntry?.squadId && [match.aId, match.bId].includes(ownEntry.squadId),
  )
  const tableOpponent = table ? (table.aId === viewerId ? table.bId : table.aId) : null
  const tableForfeited = Boolean(table && !table.battleToken && forfeited(table, sealedEvent.entries))
  // In Swiss rounds the only battle to start is the viewer's own unplayed table, unless a player there has dropped.
  const swissOpponent = table && !table.battleToken && !tableForfeited ? tableOpponent : null
  const met = new Set(results?.met.flatMap(([one, other]) => (one === viewerId ? [other] : other === viewerId ? [one] : [])))
  const opponents = oneOnOneEntrants.filter((entry) => entry.userId !== viewerId)
  const yetToPlay = opponents.filter((entry) => !met.has(entry.userId)).map(label)
  // A duel entrant hears who is left to play; a blank line holds its height while results load, so the page does not jump.
  const playDetail =
    battleFormat !== '1v1' || !ownEntry?.submitted || !revealed
      ? undefined
      : swiss
        ? swissDetail(table, ownEntry.dropped, tableForfeited, swissProgressNow, ownMeeting, () => {
            const entry = sealedEvent.entries.find((candidate) => candidate.userId === tableOpponent)
            return entry ? label(entry) : 'your opponent'
          })
        : !opponents.length
          ? 'Nobody else joined.'
          : !results
            ? '\u00a0'
            : yetToPlay.length
              ? `Still to play: ${namesPhrase(yetToPlay)}.`
              : 'You have played everyone. Rematches count too.'
  const alone = swiss ? !swissOpponent : battleFormat === '1v1' && !opponents.length
  // A Swiss round is one battle, so the card takes its player back to it; open play keeps offering another instead.
  const resume = swiss
    ? eventBattles.find((candidate) => candidate.token === table?.battleToken && candidate.status !== 'finished')?.token
    : undefined
  const tables = new Map(sealedEvent.pairings.flatMap((pairing) => (pairing.battleToken ? [[pairing.battleToken, pairing] as const] : [])))
  const registrationFull = sealedEventRegistrationFull(entryRules(sealedEvent), accepted.length, sealedEvent.occupiedCount)
  const entryCard = entryStatus({
    sealedEvent,
    ownEntry,
    signedIn: viewerId !== null,
    isOrganizer,
    registrationFull,
    ownSideSealed,
    allies: allies.map(label),
    playDetail,
    alone,
    join: () => join.mutate(),
    joining: join.isPending,
    choose: seal.open,
    play: swissOpponent ? () => battle.mutate({ opponentId: swissOpponent }) : openBattleChooser,
    playLabel: swissOpponent ? `Start your round ${swissProgressNow.round} battle` : undefined,
    resume,
    sealingClosed: sealedEventSealingClosed(sealedEvent, now),
    sealBy: sealedEvent.sealBy === null ? null : moment(sealedEvent.sealBy),
    playing: battle.isPending,
  })
  // Once every check passes, opening the rosters is the event's next step for anyone who may, so it leads their card.
  const revealReady =
    !revealed &&
    mayRevealSealedEvent(isOrganizer, ownEntry ?? null, !!sealedEvent.tournament) &&
    sealedEventRevealChecklist(sealedEvent, sealedEvent.entries, now).every((check) => check.done)
  const status: Status = revealReady
    ? {
        ...entryCard,
        action: { label: 'Reveal all rosters', icon: <Eye />, reveal: true, onClick: () => setRevealing(true) },
        secondary: entryCard.action && 'onClick' in entryCard.action ? entryCard.action : undefined,
      }
    : entryCard
  const problem = join.error ?? (duel ? battle.error : null)
  // Before the reveal a row offers only your own or an ally's roster; once the rosters are out, the cards carry every one.
  const row = (entry: SealedEventEntryView, detail: ReactNode = sealStatus(entry, revealed), controls?: ReactNode, last?: ReactNode) => (
    <EntrantRow key={entry.userId} entry={entry} label={label(entry)} detail={detail} sealing={!revealed && entry.status === 'accepted'}>
      {controls}
      {!revealed && readsRoster(entry) ? (
        <ViewRosterButton token={token} eventToken={sealedEvent.eventToken} userId={entry.userId} label={label(entry)} />
      ) : null}
      {last}
    </EntrantRow>
  )
  // The revealed rosters split by side or pair the way the entrant list does, so a pairing reads the same before and after.
  const groups = useEntrantGroups(sealedEvent, accepted, label)
  const squadAction = (group: { squadId?: string }) =>
    !revealed && group.squadId && ownEntry?.status === 'accepted' ? (
      <SquadAction token={token} sealedEvent={sealedEvent} squadId={group.squadId} viewerSquadId={ownEntry.squadId} />
    ) : undefined
  // Once the rosters are out, each player shows with their roster, so the entrant list has nothing left to say.
  const entrants = revealed ? null : isOrganizer ? (
    <OrganizerEntrants sealedEvent={sealedEvent} token={token} row={row} squadAction={squadAction} />
  ) : (
    <section>
      <SectionHeading title="Entrants" count={accepted.length} />
      {!accepted.length ? (
        <p className="text-sm text-dim">No entrants yet. Players show up here once they’re in.</p>
      ) : (
        <div className="space-y-4">
          {groups.map((group) =>
            group.title ? (
              <EntrantGroup key={group.key} group={group.key} title={group.title} detail={group.detail} action={squadAction(group)}>
                <EntrantList>{group.entries.map((entry) => row(entry))}</EntrantList>
              </EntrantGroup>
            ) : (
              <EntrantList key={group.key}>{group.entries.map((entry) => row(entry))}</EntrantList>
            ),
          )}
        </div>
      )}
    </section>
  )
  // In Swiss rounds the status card and the rounds say what comes next once the first is paired.
  const nextStep =
    swiss && revealed && isOrganizer && !swissProgressNow.round
      ? 'Check players in, then pair round 1 below.'
      : !(swiss && revealed) && (isOrganizer || ownEntry?.status === 'accepted')
        ? sealedEventNextStep(
            sealedEventStage(sealedEvent, sealedEvent.entries, Boolean(results?.rows.some((result) => result.played)), now),
            // The same facts that give the status card its start-battle action.
            { organizer: isOrganizer, canPlay: Boolean(ownEntry?.submitted) && ownSideSealed && !alone },
            sealedEvent,
          )
        : null
  const aside = isOrganizer ? <aside className="space-y-3">{!revealed ? <InvitePanel sealedEvent={sealedEvent} /> : null}</aside> : null

  return (
    <>
      {simulating && revealed && ownEntry?.submitted && viewerId ? (
        <SealedEventCombatDialog
          token={token}
          eventToken={sealedEvent.eventToken}
          viewerId={viewerId}
          opponentId={simulating}
          entries={sealedEntrants.map((entry) => ({
            userId: entry.userId,
            label: label(entry),
            owner: { name: label(entry), image: entry.image },
          }))}
          teams={groups.flatMap((group) =>
            group.teamId && group.entries.length > 1 && group.entries.every((entry) => sealedEntrants.includes(entry))
              ? [group.entries.map((entry) => entry.userId)]
              : [],
          )}
          onClose={() => setSimulating(null)}
        />
      ) : null}
      {/* The status card below reads whether this is empty to know it leads the page. */}
      <div data-sealed-event-sharing>
        {revealed && viewerId && ownEntry?.status === 'accepted' && ownEntry.submitted ? (
          <SealedEventRosterSharing
            key={sealedEvent.eventToken}
            className="mb-6"
            cardClassName="phone-bleed bleed-px-0 max-sm:border-t-0"
            token={token}
            eventToken={sealedEvent.eventToken}
            userId={viewerId}
          />
        ) : null}
      </div>
      {/* The reader's own next step leads the side column, and a phone, where it comes first. */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_18rem] lg:grid-rows-[auto_1fr]">
        <div className="lg:col-start-2 lg:row-start-1">
          <EntryStatusCard status={status} problem={problem} token={token} />
          {!revealed && ownEntry?.team && ownEntry.team.choices.length > 1 ? (
            <div className="mt-3">
              <TeamDispositionPanel token={token} eventToken={sealedEvent.eventToken} team={ownEntry.team} />
            </div>
          ) : null}
          {!revealed && viewerId && ownEntry?.team && ownEntry.team.warlordChoices.length > 1 ? (
            <div className="mt-3">
              <TeamWarlordPanel
                token={token}
                eventToken={sealedEvent.eventToken}
                viewerId={viewerId}
                team={ownEntry.team}
                nameOf={(userId) => {
                  const entry = sealedEvent.entries.find((candidate) => candidate.userId === userId)
                  return entry ? label(entry) : 'Your teammate'
                }}
              />
            </div>
          ) : null}
        </div>
        <div className="min-w-0 space-y-6 lg:col-start-1 lg:row-span-2 lg:row-start-1">
          {nextStep ? (
            <p data-sealed-event-next-step className="flex items-start gap-2 text-sm text-dim">
              <ArrowRight className="mt-0.5 size-4 shrink-0 text-parchment" aria-hidden />
              <span>
                <span className="font-semibold text-bone">Next: </span>
                {nextStep}
              </span>
            </p>
          ) : null}
          {!revealed && (isOrganizer || accepted.length) ? (
            <SealedEventReadiness token={token} sealedEvent={sealedEvent} viewerId={viewerId} isOrganizer={isOrganizer} label={label} />
          ) : null}
          {!revealed && sealedEvent.teams && ownEntry?.status === 'accepted' && !ownEntry.squadId ? (
            <StartSquad token={token} sealedEvent={sealedEvent} />
          ) : null}
          {revealed ? (
            <SealedEventArmies
              token={token}
              eventToken={sealedEvent.eventToken}
              event={eventName(sealedEvent)}
              groups={groups}
              viewerId={viewerId}
              revealedBy={sealedEvent.revealedByName}
              label={label}
              canUnseal={isOrganizer}
              dropBy={!swiss || sealedEvent.teams ? null : isOrganizer ? 'organizer' : ownEntry?.status === 'accepted' ? 'player' : null}
              onSimulate={ownEntry?.status === 'accepted' && ownEntry.submitted ? setSimulating : null}
            />
          ) : null}
          {revealed && !swiss ? (
            <OpenTableBattlefield
              sealedEvent={sealedEvent}
              token={token}
              organizes={isOrganizer}
              battles={eventBattles}
              noun="tournament"
            />
          ) : null}
          {revealed && swiss ? (
            <SealedEventRounds
              sealedEvent={sealedEvent}
              token={token}
              battles={eventBattles}
              viewerId={viewerId}
              isOrganizer={isOrganizer}
              entries={sealedEvent.entries}
              label={label}
              onPlay={(opponentId) => battle.mutate({ opponentId })}
              playing={battle.isPending}
              results={results}
            />
          ) : null}
          {revealed ? (
            <TournamentBattles
              sealedEvent={sealedEvent}
              token={token}
              search={battleListOf(battles)}
              order={battles.order}
              onChange={onBattles}
              viewerId={viewerId}
              label={
                swiss
                  ? (candidate) => {
                      const pairing = tables.get(candidate.token)
                      return pairing ? `Round ${pairing.round} · Table ${pairing.table}` : 'Not counted'
                    }
                  : undefined
              }
            />
          ) : null}
          {results ? <EventResults sealedEvent={sealedEvent} results={results} accepted={accepted} label={label} /> : null}
          {entrants}
        </div>
        <div className="lg:col-start-2">{aside}</div>
      </div>

      {revealReady ? <RevealRostersDialog sealedEvent={sealedEvent} token={token} open={revealing} onOpenChange={setRevealing} /> : null}
      {seal.element}
      {ownEntry?.status === 'accepted' ? (
        <OwnBattleChooser
          key={sealedEvent.eventToken}
          sealedEvent={sealedEvent}
          ownEntry={ownEntry}
          accepted={accepted}
          oneOnOneEntrants={oneOnOneEntrants}
          open={choosingBattle}
          pending={battle.isPending}
          error={battle.error}
          onIntentChange={() => battle.reset()}
          onClose={closeBattleChooser}
          onStart={(players) => battle.mutate(players, { onSuccess: () => setChoosingBattle(false) })}
        />
      ) : null}
    </>
  )
}

/** `show` opens the chooser during a render, `open` from a press. */
function useSealRoster({
  sealedEvent,
  token,
  ownEntry,
  revealed,
  startOpen,
  refresh,
}: {
  sealedEvent: SealedEvent
  token: string
  ownEntry: SealedEventEntryView | undefined
  revealed: boolean
  startOpen: boolean
  refresh: () => Promise<void>
}) {
  const [choosing, setChoosing] = useState(startOpen)
  const [sealing, setSealing] = useState<SavedRoster | null>(null)
  const submit = useMutation({
    mutationFn: async ({ rosterId, disposition }: { rosterId: string; disposition?: string }) => {
      await afterPaint()
      return submitSealedEventRoster({ data: { token, eventToken: sealedEvent.eventToken, rosterId, disposition } })
    },
    onSuccess: async () => {
      setChoosing(false)
      await refresh()
    },
  })
  const seatPoints = ownEntry ? sealedEventEntryPoints(sealedEvent, ownEntry) : null
  const sealCard = useSealDisposition(ownEntry ? sealedEventPlaysAlone(sealedEvent, ownEntry) : false, (rosterId, disposition) =>
    submit.mutate({ rosterId, disposition }),
  )
  return {
    show: () => setChoosing(true),
    open: () => {
      submit.reset()
      setChoosing(true)
    },
    element: (
      <>
        <RosterChooser
          open={choosing}
          pending={submit.isPending}
          error={submit.error}
          failedRosterId={submit.variables?.rosterId ?? null}
          requiredLimit={seatPoints === null ? (ownEntry?.requiredLimit ?? null) : sealedEvent.rosterLimit}
          pointsBudget={sealedEvent.pointsBudget}
          seatPoints={seatPoints}
          shared={ownEntry ? sealedEventSharesPoints(sealedEvent, ownEntry) : false}
          revealed={revealed}
          onClose={() => {
            if (submit.isPending) return
            submit.reset()
            setChoosing(false)
          }}
          onChoose={(roster) => {
            submit.reset()
            // An event that records its allowances answers for every waiver itself: it seals the allowed ones and refuses the rest.
            if (sealedEvent.allowances === null && rosterWaivers(roster).length) setSealing(roster)
            else void sealCard.choose(roster)
          }}
        />
        <WaiverConfirmDialog
          roster={sealing}
          noun="roster"
          consequence="this roster may not be legal here. The organizer and every opponent see what it waives at reveal."
          confirmLabel="Seal it anyway"
          pending={submit.isPending}
          onCancel={() => setSealing(null)}
          onConfirm={(roster) => {
            void sealCard.choose(roster)
            setSealing(null)
          }}
        />
        {sealCard.dialog}
      </>
    ),
  }
}

function EventResults({
  sealedEvent,
  results,
  accepted,
  label,
}: {
  sealedEvent: SealedEvent
  results: NonNullable<QueryData<typeof sealedEventResultsQuery>>
  accepted: SealedEventEntryView[]
  label: (entry: SealedEventEntryView) => string
}) {
  return (
    <>
      {results.teams && sealedEvent.squadMatches.length ? (
        <SealedEventResults
          event={eventName(sealedEvent)}
          rows={results.teams}
          format={sealedEvent.teams?.scoring === 'points' ? 'teamPoints' : 'teamGames'}
          partial={results.partial}
          entries={sealedEvent.squads.map((squad) => ({ userId: squad.id, name: squad.name, image: null }))}
          label={(squad) => squad.name}
          title="Team results"
        />
      ) : null}
      {results.swiss && sealedEvent.pairings.length ? (
        <SealedEventResults
          event={eventName(sealedEvent)}
          rows={results.swiss}
          format="swiss"
          partial={results.partial}
          entries={accepted}
          label={label}
        />
      ) : results.rows.some((result) => result.played) ? (
        <SealedEventResults event={eventName(sealedEvent)} rows={results.rows} partial={results.partial} entries={accepted} label={label} />
      ) : null}
    </>
  )
}

function OwnBattleChooser({
  sealedEvent,
  ownEntry,
  accepted,
  oneOnOneEntrants,
  onStart,
  ...chooser
}: {
  sealedEvent: SealedEvent
  ownEntry: SealedEventEntryView
  accepted: SealedEventEntryView[]
  oneOnOneEntrants: SealedEventEntryView[]
  open: boolean
  pending: boolean
  error: Error | null
  onIntentChange: () => void
  onClose: () => void
  onStart: (players: { opponentId: string; allyId?: string; secondOpponentId?: string }) => void
}) {
  const shared = { ...chooser, ownUserId: ownEntry.userId }
  const format = sealedEventTableShape(sealedEvent.format)
  if (format === '1v1')
    return <OneOnOneBattleChooser {...shared} entries={oneOnOneEntrants} onStart={(opponentId) => onStart({ opponentId })} />
  if (format === '2v2') return <DoublesBattleChooser {...shared} entries={accepted} onStart={(opponentId) => onStart({ opponentId })} />
  return sealedEvent.rosterLimit ? (
    <SealedEventBattleChooser
      {...shared}
      ownRequiredLimit={ownEntry.requiredLimit}
      rosterLimit={sealedEvent.rosterLimit}
      entries={accepted.filter((entry) => entry.submitted)}
      onStart={onStart}
    />
  ) : null
}

export function entryStatus({
  sealedEvent,
  ownEntry,
  signedIn,
  isOrganizer,
  registrationFull,
  ownSideSealed,
  allies,
  playDetail,
  alone,
  join,
  joining,
  choose,
  play,
  playLabel,
  resume,
  sealingClosed,
  sealBy,
  playing,
}: {
  sealedEvent: SealedEvent
  ownEntry: SealedEvent['entries'][number] | undefined
  signedIn: boolean
  isOrganizer: boolean
  registrationFull: boolean
  ownSideSealed: boolean
  allies: string[]
  playDetail: string | undefined
  /** A duel with nobody else in it, where there is no battle to start. */
  alone: boolean
  join: () => void
  joining: boolean
  choose: () => void
  play: () => void
  /** What the play action says when it starts one battle in particular, such as a Swiss table. */
  playLabel?: string
  /** The reader's own battle here that is still being played, which the card takes them back to. */
  resume?: string
  /** Whether the roster deadline has passed, and when it falls, read in the viewer's timezone. */
  sealingClosed: boolean
  sealBy: string | null
  playing: boolean
}): Status {
  const steps = (stage: EntryStage) => entryProgress(sealedEvent, stage)
  const { noun } = sealedEventNoun(sealedEvent)
  const revealed = Boolean(sealedEvent.revealedAt)
  const hidden = allies.length
    ? `Only ${allies.length > 2 ? `${allies.length} allies` : formatList(allies)} can see it before the reveal.`
    : 'Hidden until the reveal.'
  if (!ownEntry || ownEntry.status !== 'accepted') {
    if (revealed && isOrganizer) return { title: 'The rosters are out', detail: `You run this ${noun} without a roster of your own.` }
    if (revealed)
      return {
        title: 'The rosters are out',
        detail: `Everyone here sealed a roster in secret, the rosters opened together, and now they play each other. ${organizerName(sealedEvent)} runs it.`,
        action: signedIn && !sealedEvent.group ? { label: 'Start your own tournament', to: '/tournaments' } : undefined,
      }
    if (!signedIn) return { title: 'Registration is open', action: { label: 'Sign in to join', to: '/sign-in' }, steps: steps('join') }
    if (ownEntry?.status === 'pending')
      return { title: 'Waiting for approval', detail: `${organizerName(sealedEvent)} will let you in.`, steps: steps('join') }
    if (sealingClosed) return { title: 'Entry has closed', detail: 'The roster deadline has passed.' }
    const rejoin = ownEntry?.status === 'rejected'
    if (registrationFull) return { title: rejoin ? `You are not in this ${noun}` : `This ${noun} is full` }
    if (isOrganizer && !rejoin)
      return {
        title: 'You are not playing',
        detail: `You run this ${noun} without a roster of your own.`,
        action: { label: 'Join as a player', icon: <UserPlus />, variant: 'outline', pending: joining, onClick: join },
      }
    return {
      title: rejoin ? `You are not in this ${noun}` : `Join this ${noun}`,
      detail: rejoin
        ? 'Your request was turned down.'
        : sealedEvent.tournament?.admission === 'approval'
          ? `${sealedEvent.tournament.ownerName} approves each player.`
          : undefined,
      action: { label: rejoin ? 'Request to join again' : `Join ${noun}`, icon: <UserPlus />, pending: joining, onClick: join },
      steps: steps('join'),
    }
  }
  if (!revealed && sealedEvent.teams && !ownEntry.squadId)
    return {
      title: 'Join a team',
      detail: `Teams of ${sealedEvent.teams.size} play each other. Join one below or start your own.`,
      action: ownEntry.submitted ? undefined : { label: 'Choose a roster', icon: <FileLock2 />, variant: 'outline', onClick: choose },
      steps: steps('assign'),
    }
  if (!revealed && ownEntry.requiredLimit === null && isTeamFormat(sealedEvent.format)) {
    const doubles = sealedEvent.format === '2v2'
    return {
      title: doubles ? 'Waiting for a teammate' : 'Waiting for your size',
      detail: isOrganizer
        ? doubles
          ? 'Pair yourself with a teammate below.'
          : 'Give yourself a solo or allied size below.'
        : doubles
          ? `${organizerName(sealedEvent)} pairs players into teams.`
          : `${organizerName(sealedEvent)} decides who plays solo or allied.`,
      steps: steps('assign'),
    }
  }
  // A list that splits its pair's points has no size of its own to name.
  const points = sealedEventSharesPoints(sealedEvent, ownEntry)
    ? null
    : (sealedEventEntryPoints(sealedEvent, ownEntry) ?? ownEntry.requiredLimit)
  const size = points ? `${pointsSize(points)} ` : ''
  if (!revealed && !ownEntry.submitted && sealingClosed)
    return {
      title: 'The roster deadline has passed',
      detail: 'Nobody can seal now, so you sit this one out.',
      steps: steps('seal'),
    }
  if (!ownEntry.submitted)
    return {
      title: revealed ? 'Seal another roster' : `Seal your ${size}roster`,
      detail: revealed ? 'The organizer unsealed your roster.' : [hidden, sealBy ? `Seal by ${sealBy}.` : null].filter(Boolean).join(' '),
      action: { label: 'Choose a roster', icon: <FileLock2 />, onClick: choose },
      steps: steps('seal'),
    }
  // The pair's card is the one thing left to do before the reveal, so it leads the card until it is chosen.
  if (!revealed && ownEntry.team && ownEntry.team.choices.length > 1 && !ownEntry.team.disposition)
    return {
      title: 'Choose your team’s Force Disposition',
      detail: 'Your team plays one card. Choose it below before the rosters are revealed.',
      action: { label: 'Swap roster', variant: 'outline', onClick: choose },
      steps: steps('reveal'),
    }
  if (!revealed && ownEntry.team && ownEntry.team.warlordChoices.length > 1 && !ownEntry.team.warlord)
    return {
      title: 'Choose your team’s Warlord',
      detail: 'Each roster names its own Warlord and your team fields one. Choose whose below before the rosters are revealed.',
      action: { label: 'Swap roster', variant: 'outline', onClick: choose },
      steps: steps('reveal'),
    }
  if (!revealed)
    return {
      title: 'Your roster is sealed',
      detail: hidden,
      sealed: true,
      action: { label: 'Swap roster', variant: 'outline', onClick: choose },
      steps: steps('reveal'),
    }
  if (!ownSideSealed) return { title: 'Waiting for your teammate', detail: 'They are sealing another roster.', steps: steps('seal') }
  return {
    title: 'The rosters are out',
    detail: playDetail,
    action: resume
      ? { label: 'Resume battle', battle: resume }
      : alone
        ? undefined
        : {
            label: playLabel ?? startBattleLabel(sealedEventTableShape(sealedEvent.format)),
            icon: <Swords />,
            pending: playing,
            onClick: play,
          },
    // A player who dropped has nothing left to play, so no step stays current.
    steps: ownEntry.dropped ? steps('play').map((step) => ({ ...step, state: 'done' as const })) : steps('play'),
  }
}

export function EntryStatusCard({ status, problem, token }: { status: Status; problem: Error | null; token: string }) {
  const { action } = status
  return (
    <div className="space-y-5">
      <section
        data-onboarding="sealed-event-status"
        data-entry-status
        aria-labelledby="sealed-event-entry-status"
        // Leading a phone's page, it sits under the header's rule rather than drawing a second one right below it.
        className="phone-bleed border-y border-edge max-sm:in-[[data-sealed-event-sharing]:empty+*]:border-t-0"
      >
        <div className="space-y-3 bleed-px-0 py-4">
          <div className="min-w-0">
            <h2
              id="sealed-event-entry-status"
              className={`flex items-center gap-2 text-2xl leading-tight ${status.sealed ? 'text-parchment' : ''}`}
            >
              {status.sealed ? <ShieldCheck className="size-5 shrink-0" aria-hidden /> : null}
              <span className="min-w-0 break-words">{status.title}</span>
            </h2>
            {status.detail ? <p className="mt-1.5 text-sm text-dim">{status.detail}</p> : null}
          </div>
          {action ? (
            'battle' in action ? (
              <Link
                to="/battles/$token"
                params={{ token: action.battle }}
                className={buttonClass({ size: 'lg', className: 'w-full pointer-coarse:h-11' })}
              >
                <Play /> {action.label}
              </Link>
            ) : 'to' in action ? (
              <Link
                {...(action.to === '/sign-in' ? { to: '/sign-in', search: { next: `/tournaments/${token}` } } : { to: '/tournaments' })}
                className={buttonClass({
                  size: 'lg',
                  variant: action.to === '/tournaments' ? 'outline' : 'default',
                  className: 'w-full pointer-coarse:h-11',
                })}
              >
                {action.label}
              </Link>
            ) : (
              <Button
                data-onboarding={action.reveal ? 'sealed-event-reveal' : undefined}
                size="lg"
                variant={action.variant ?? 'default'}
                className="w-full pointer-coarse:h-11"
                disabled={action.pending}
                onClick={action.onClick}
              >
                {action.icon} {action.label}
              </Button>
            )
          ) : null}
          {status.secondary ? (
            <Button
              variant="outline"
              className="w-full pointer-coarse:h-11"
              disabled={status.secondary.pending}
              onClick={status.secondary.onClick}
            >
              {status.secondary.icon} {status.secondary.label}
            </Button>
          ) : null}
          {problem ? <Problem error={problem} /> : null}
        </div>
      </section>
      {status.steps ? <EntryProgress steps={status.steps} /> : null}
    </div>
  )
}

function EntryProgress({ steps }: { steps: EntryStep[] }) {
  const current = steps.findIndex((step) => step.state === 'current')
  return (
    <div>
      <p className="mb-2 flex items-baseline justify-between gap-3">
        <span className="eyebrow">Your progress</span>
        {current >= 0 ? (
          <span className="text-xs text-dim">
            Step {current + 1} of {steps.length}
          </span>
        ) : null}
      </p>
      <ol aria-label="Your progress" className="phone-bleed divide-y divide-edge border-y border-edge">
        {steps.map((step, index) => (
          <li
            key={step.label}
            aria-current={step.state === 'current' ? 'step' : undefined}
            className={`flex min-h-10 items-center gap-3 bleed-px-1 py-2 text-sm ${step.state === 'current' ? 'bg-parchment/5' : ''}`}
          >
            <span
              aria-hidden
              className={`grid w-5 shrink-0 place-items-center tabular-nums ${step.state === 'current' ? 'font-semibold text-parchment' : 'text-faint'}`}
            >
              {step.state === 'done' ? <Check className="size-4 text-parchment" /> : index + 1}
            </span>
            <span
              className={`flex min-w-0 flex-1 flex-wrap items-center gap-2 font-medium ${step.state === 'upcoming' ? 'text-dim' : 'text-bone'}`}
            >
              {step.label}
              {step.state === 'done' ? <span className="sr-only"> (done)</span> : null}
              {step.state === 'current' ? <span className="text-xs font-normal text-parchment">Now</span> : null}
            </span>
          </li>
        ))}
      </ol>
    </div>
  )
}

export function swissDetail(
  table: ReturnType<typeof ownTable>,
  dropped: boolean,
  forfeit: boolean,
  progress: ReturnType<typeof swissProgress>,
  meeting: { bId: string | null } | undefined,
  opponent: () => string,
) {
  if (dropped) return 'You’re out of the Swiss rounds. Your results stay in the table.'
  if (!progress.round) return 'Waiting for the organizer to pair round 1.'
  if (meeting && !meeting.bId) return `Your team has a bye in round ${progress.round}: it counts as a win.`
  if (meeting && !table) return `Round ${progress.round}: your team chooses who plays whom below.`
  if (!table) return `Round ${progress.round} is under way.`
  if (!table.bId) return `You have a bye in round ${progress.round}: it counts as a win.`
  if (forfeit) return `${opponent()} dropped out, so round ${progress.round} counts as a bye for you.`
  if (!table.battleToken) return `Round ${progress.round}: you play ${opponent()}.`
  if (progress.open.some((pairing) => pairing.battleToken === table.battleToken))
    return `Round ${progress.round}: your battle against ${opponent()} is under way.`
  return progress.complete
    ? progress.round < progress.rounds
      ? `Waiting for the organizer to pair round ${progress.round + 1}.`
      : 'Every round is played.'
    : progress.round < progress.rounds
      ? `Your round ${progress.round} battle is done. Round ${progress.round + 1} is paired once every table has finished.`
      : `Your last battle is done. The results are final once every table has finished.`
}
