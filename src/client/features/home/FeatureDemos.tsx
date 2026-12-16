/**
 * One demo per feature in the home showcase: the app's own components, as a new player first sees them, drawn from the
 * sample data. Each is a main piece and a second one a wide screen sets beside it, as the app's own wide layout does.
 * Each changes nothing, and only two read anything: the reminders and the Colosseum show the published rules, read as a
 * battle reads them once a visitor opens them, and fall back to the sample alone where that read fails.
 */
import { useQuery } from '@tanstack/react-query'
import { type ComponentType, useMemo, useState } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { KOTC_MATCHUP_ID } from '../../../contracts/terrain'
import { deploymentsQuery, terrainReferencesQuery } from '../../queries'
import { useVsDataSummaries } from '../../components/UnitFromVsData'
import { BellRing } from 'lucide-react'
import { UnitProfile, WeaponProfiles, WeaponSummary } from '../../components/DatasheetProfiles'
import { AttachedUnitBlock } from '../rosters/builder/AttachedUnitBlock'
import { PickControl, WargearRow } from '../rosters/builder/LoadoutControls'
import { PointsChip } from '../rosters/builder/PointsChip'
import { Section } from '../rosters/builder/Section'
import { UnitCard } from '../rosters/builder/UnitCard'
import { AssessmentCategories, AssessmentScores } from '../rosters/RosterGradesDialog'
import { DataChangesLine } from '../rosters/RosterDataChanges'
import { ReadinessSection } from '../rosters/RosterReadiness'
import { Loadout } from '../rosters/builder/Loadout'
import { ROSTER_ROWS } from '../rosters/RosterSummary'
import { WinningListCard } from '../rosters/WinningListsPage'
import { UpdateChanges } from '../changes/UpdateChanges'
import { ArmyHeader } from '../collection/ArmyHeader'
import { CollectionCard, CollectionCardGrid } from '../collection/CollectionCard'
import { ShelfLine } from '../collection/ShelfLine'
import { Counts } from '../profile/PlayerCollection'
import { CombatHistogram } from '../simulator/CombatHistogram'
import { CombatResults } from '../simulator/CombatResults'
import { LoadoutOddsContext, useOptionNote } from '../simulator/LoadoutOdds'
import { RuleSummaryText } from '../../components/RuleSummaryText'
import { ReminderList } from '../battle/ReminderList'
import { Scoreboard } from '../battle/Scoreboard'
import { TurnControl } from '../battle/TurnControl'
import { PrimaryMission, SecondaryMissions } from '../battle/MissionCards'
import { Stratagems } from '../battle/Stratagems'
import { FaceOff } from '../battle/setup/FaceOff'
import { Abilities } from '../reference/factions/FactionDatasheet'
import { CombatBuffList } from '../simulator/CombatBuffControls'
import { ServiceRecordPanel } from '../profile/ServiceRecordPanel'
import { Rounds } from '../groups/GroupLeague'
import { formatRules } from '../../../core/battleFormat'
import { recordFacets, serviceRecord } from '../../../core/serviceRecord'
import type { PlayerProfileFilter } from '../../queries'
import { placingLabel, countLabel } from '../../text'
import { Report, reportPlayers } from '../battle/Report'
import { BattleCard } from '../battles/BattleCard'
import { ResultLetter } from '../battles/BattleLines'
import { TerrainBoard } from '../reference/missions/TerrainBoard'
import { SealedEventResults } from '../sealedEvents/SealedEventResults'
import { eventName } from '../sealedEvents/sealedEvent'
import { sampleStandings, sampleTournament } from '../sealedEvents/sampleTournament'
import type { FeatureId } from './featureList'
import {
  ARMY,
  ARMY_POINTS,
  BATTLES,
  BUFFS,
  COLLECTION,
  COLOSSEUM_LIMIT,
  COMBAT,
  DATASHEET,
  DATASHEET_ABILITIES,
  FORM,
  LEAGUE,
  LEAGUE_NOW,
  LOADOUT_CHOICE,
  LOADOUT_ESTIMATES,
  LOADOUT_OPTIONS,
  LORD_LOADOUT,
  LORD_SHEETS,
  OPTIMIZED,
  READINESS,
  RECORD,
  REMINDERS,
  REPORT,
  REPORT_PLAYERS,
  REPRICED,
  REVIEW,
  SHELVES,
  UPDATE_GROUPS,
  VIEWER,
  WARGEAR_OPTIONS,
  WINNING_LISTS,
  shelfPoints,
} from './sampleFeatures'
import { CORE_KEYS, DUEL, DUEL_CLOCK, DUEL_READERS, DUEL_REPORT, DUEL_SIDES, TABLE, TABLE_ARMIES, TABLE_OPEN } from './sampleBattle'

const nothing = () => undefined
const NO_MARKS = new Map()
const NO_OWNERS = {}
const ODDS = { estimates: LOADOUT_ESTIMATES, profiles: new Map() }

type Card = (typeof SHELVES)[number]['blocks'][number]['bodyguard']

function BuilderCard({ card, selected = false }: { card: Card; selected?: boolean }) {
  return <UnitCard unit={card.unit} warlord={card.warlord} joined={card.joined} selected={selected} editable={false} />
}

/** The army's header as the builder heads a list: its name, faction and Detachment, and its points. */
function ArmyLine({ points = ARMY_POINTS }: { points?: number }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <p className="min-w-0 text-sm">
        <span className="font-semibold text-bone">{ARMY.name}</span>
        <span className="text-dim">
          {' '}
          · {ARMY.faction.displayName} · {ARMY.detachment}
        </span>
      </p>
      <PointsChip points={points} />
    </div>
  )
}

/** The army's shelves, as the builder lists them; `selected` marks the unit whose pane is open. */
function Shelves({ selected }: { selected?: string }) {
  return SHELVES.map((shelf) => (
    <Section
      key={shelf.title}
      title={shelf.title}
      count={shelf.blocks.reduce((total, block) => total + 1 + block.joined.length, 0)}
      points={shelfPoints(shelf.blocks)}
    >
      <div className="phone-bleed">
        {shelf.blocks.map(({ bodyguard, joined }) =>
          joined.length ? (
            <AttachedUnitBlock
              key={bodyguard.unit.entryId}
              name={bodyguard.unit.name}
              bodyguard={<BuilderCard card={bodyguard} selected={bodyguard.unit.entryId === selected} />}
            >
              {joined.map((card) => (
                <BuilderCard key={card.unit.entryId} card={card} selected={card.unit.entryId === selected} />
              ))}
            </AttachedUnitBlock>
          ) : (
            <BuilderCard key={bodyguard.unit.entryId} card={bodyguard} selected={bodyguard.unit.entryId === selected} />
          ),
        )}
      </div>
    </Section>
  ))
}

function BuilderDemo() {
  return (
    <div>
      <ArmyLine />
      <Shelves selected={LORD_LOADOUT.entryId} />
    </div>
  )
}

/** The selected unit's pane, as the builder opens it beside the list; a choice made here only changes this pane. */
function BuilderAside() {
  const [unit, setUnit] = useState(LORD_LOADOUT)
  const choose = (key: string, optionId: string) =>
    setUnit((current) => ({
      ...current,
      choices: current.choices.map((choice) =>
        choice.key === key
          ? { ...choice, chosen: optionId, options: choice.options.map((option) => ({ ...option, count: option.id === optionId ? 1 : 0 })) }
          : choice,
      ),
    }))
  return (
    <div className="grid gap-1">
      <div className="flex items-baseline justify-between gap-3">
        <p className="font-display text-lg font-bold">{unit.name}</p>
        <PointsChip points={unit.points} />
      </div>
      <div className="-mx-2.5">
        <Loadout
          catalogueId=""
          unit={unit}
          detachmentIds={[]}
          picks={[]}
          pickIndex={null}
          onChoose={choose}
          onSpread={nothing}
          embedded
          sheets={LORD_SHEETS}
          detachmentRuleOwners={NO_OWNERS}
        />
      </div>
    </div>
  )
}

function SimulatorDemo() {
  return (
    <div className="grid gap-4">
      <p className="text-sm text-dim">
        <span className="font-semibold text-bone">{COMBAT.attacker}</span> attacking{' '}
        <span className="font-semibold text-bone">{COMBAT.defender}</span>
      </p>
      {/* The simulator pins its summary to the foot of the screen; here it stays with its demo. */}
      <div className="[&_[data-results-summary]]:static">
        <CombatResults
          ranged={COMBAT.ranged}
          melee={COMBAT.melee}
          combined={COMBAT.combined}
          updating={false}
          failed={false}
          inDialog={false}
          selected
          supported
        />
      </div>
      <div>
        <p className="mb-1 text-xs font-semibold text-dim">Wounds caused, shooting + melee</p>
        <CombatHistogram distribution={COMBAT.combined.damage} />
      </div>
    </div>
  )
}

/** Each side's rules and buffs; switching one only changes what this list shows. */
function SimulatorAside() {
  const [selections, setSelections] = useState(() => BUFFS.map((buffs) => buffs.selections))
  return (
    <div className="grid gap-6 sm:grid-cols-2">
      {BUFFS.map((buffs, at) => (
        <CombatBuffList
          key={buffs.side}
          side={buffs.side}
          detachmentNames={buffs.detachmentNames}
          enhancements={[]}
          rules={buffs.rules}
          selections={selections[at]!}
          ready
          onChoose={nothing}
          onSelectRule={(ruleId, choice) =>
            setSelections((current) => current.map((side, index) => (index === at ? { ...side, [ruleId]: choice } : side)))
          }
          // The published rules hold their words, which the sample does not copy.
          renderRuleLabel={(rule) => <span className="min-w-0 text-left text-sm text-bone">{rule.name}</span>}
          empty=""
        />
      ))}
    </div>
  )
}

const READERS = reportPlayers(DUEL_READERS)
const sendNothing = () => undefined

function TrackerDemo() {
  return (
    <div className="grid gap-4">
      {/* The tracker pins its scoreboard under the header; here it sits in the flow, framed like the other demos. */}
      <Scoreboard view={DUEL} clock={null} sides={DUEL_SIDES} heading="h3" className="static mx-0 rounded-lg border" />
      <Report token="sample-tracker" players={READERS} entries={DUEL_REPORT} />
    </div>
  )
}

/** The phase controls the tracker docks beside the score, here in the page's flow. */
function DuelTurn() {
  return (
    <TurnControl
      view={DUEL}
      clock={DUEL_CLOCK}
      send={sendNothing}
      pending={false}
      blockReason={null}
      onAdvance={nothing}
      own={false}
      className="relative overflow-hidden rounded-xl border border-edge bg-panel p-3 shadow-part"
    />
  )
}

const DECIMUS = DUEL_SIDES[0]!
const noReference = () => undefined

/** The side taking its turn: its phase controls, then its mission cards and the Stratagems it can play now. */
function TrackerAside() {
  const cards = { view: DUEL, side: DECIMUS, pending: false, send: sendNothing, referenceFor: noReference, guides: DUEL.guides }
  return (
    <div className="grid gap-5">
      <DuelTurn />
      <PrimaryMission {...cards} />
      <SecondaryMissions {...cards} />
      <DuelStratagems />
    </div>
  )
}

/** The Stratagems the side taking its turn can play in this phase. */
function DuelStratagems() {
  return (
    <div className="min-w-0 space-y-2">
      <h3 className="text-base font-semibold text-bone">Stratagems</h3>
      <Stratagems side={DECIMUS} phase={DUEL.phase} coreKeys={CORE_KEYS} pending={false} send={sendNothing} writtenFor={noReference} />
    </div>
  )
}

function RulesDemo() {
  return (
    <div className="grid gap-3">
      <div>
        <p className="font-display text-lg font-bold">{DATASHEET.name}</p>
        <p className="text-xs text-dim">{DATASHEET.keywords}</p>
      </div>
      <UnitProfile profile={DATASHEET.profile} />
      <div className="phone-bleed border-t border-edge">
        <WeaponProfiles weapons={DATASHEET.weapons} rules={[]} />
      </div>
    </div>
  )
}

/** The datasheet's abilities by name, and the weapons it may swap to. */
function RulesAside() {
  return (
    <div className="grid gap-5">
      <Abilities abilities={DATASHEET_ABILITIES} rules={[]} />
      <WeaponSummary title="Wargear options" weapons={WARGEAR_OPTIONS} rules={[]} />
    </div>
  )
}

function OptimizerRows() {
  const note = useOptionNote()
  return (
    <ul className="space-y-1.5">
      {LOADOUT_OPTIONS.map((option) => (
        <WargearRow
          key={option.id}
          name={option.name}
          count={option.taken ? 1 : 0}
          weapons={[option.weapon]}
          abilities={[]}
          rules={[]}
          annotation={note?.(LOADOUT_CHOICE, option.id)}
          control={<PickControl name={option.name} count={option.taken ? 1 : 0} editable={false} />}
        />
      ))}
    </ul>
  )
}

function OptimizerDemo() {
  return (
    <div>
      <p className="mb-2 text-sm text-dim">
        One Terminator’s weapon, against <span className="font-semibold text-bone">{COMBAT.defender}</span>
      </p>
      <LoadoutOddsContext.Provider value={ODDS}>
        <OptimizerRows />
      </LoadoutOddsContext.Provider>
    </div>
  )
}

/** Whom the options are weighed against, and what the best of them does to it. */
function OptimizerAside() {
  return (
    <div className="grid gap-4">
      <div className="grid gap-2">
        <p className="text-sm text-dim">
          Against <span className="font-semibold text-bone">{COMBAT.defender}</span>
        </p>
        <UnitProfile profile={OPTIMIZED.defender} />
      </div>
      <div className="grid gap-2">
        <p className="text-sm text-dim">
          With the best loadout, <span className="font-semibold text-bone">{OPTIMIZED.best}</span>
        </p>
        <div className="[&_[data-results-summary]]:static">
          <CombatResults
            ranged={OPTIMIZED.ranged}
            melee={OPTIMIZED.melee}
            combined={OPTIMIZED.combined}
            updating={false}
            failed={false}
            inDialog={false}
            selected
            supported
          />
        </div>
      </div>
      <div>
        <p className="mb-1 text-xs font-semibold text-dim">Wounds caused, shooting + melee</p>
        <CombatHistogram distribution={OPTIMIZED.combined.damage} />
      </div>
    </div>
  )
}

function GradesDemo() {
  return <AssessmentScores review={REVIEW} />
}

function GradesAside() {
  return <AssessmentCategories review={REVIEW} />
}

function TournamentListsDemo() {
  return (
    <div className={`phone-bleed ${ROSTER_ROWS}`}>
      {WINNING_LISTS.map(({ list, faction }) => (
        <WinningListCard key={list.id} list={list} faction={faction} opening={false} disabled onImport={nothing} activity={null} sample />
      ))}
    </div>
  )
}

const WINNER = WINNING_LISTS[0]!.list

/** The first list opened, as its page reads: where it placed, then its units. */
function TournamentListsAside() {
  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-edge pb-2 text-xs text-dim">
        <span className="chip shrink-0">{placingLabel(WINNER.placing)}</span>
        <span className="shrink-0">{WINNER.record}</span>
        <span className="min-w-0 truncate">{WINNER.event.name}</span>
        {WINNER.event.players !== null ? <span className="shrink-0">{countLabel(WINNER.event.players, 'player')}</span> : null}
      </div>
      <div className="mt-3">
        {/* The list's own total: the stage shows only its first shelves. */}
        <ArmyLine points={WINNER.points} />
        <Shelves />
      </div>
    </div>
  )
}

function PointsUpdatesDemo() {
  return <UpdateChanges groups={UPDATE_GROUPS} named={false} omitted={0} marks={NO_MARKS} />
}

/** The army after the update: its header says what changed, and the repriced units show their new points. */
function PointsUpdatesAside() {
  return (
    <div>
      <ArmyLine />
      <DataChangesLine changes={UPDATE_GROUPS[0]!.changes} />
      <Section title="Repriced" count={REPRICED.length} points={REPRICED.reduce((total, unit) => total + unit.points, 0)}>
        <div className="phone-bleed">
          {REPRICED.map((unit) => (
            <UnitCard key={unit.entryId} unit={unit} selected={false} editable={false} />
          ))}
        </div>
      </Section>
    </div>
  )
}

function CollectionDemo() {
  const totals = COLLECTION.reduce(
    (sum, entry) => ({ owned: sum.owned + entry.owned, built: sum.built + entry.built, painted: sum.painted + entry.painted }),
    { owned: 0, built: 0, painted: 0 },
  )
  return (
    <div className="@container/army space-y-3">
      <ArmyHeader name={ARMY.faction.displayName} faction={ARMY.faction} detail={`${COLLECTION.length} datasheets`} totals={totals} />
      <CollectionCardGrid className="phone-bleed">
        {COLLECTION.map((entry) => (
          <CollectionCard key={entry.name} name={entry.name}>
            <ShelfLine owned={entry.owned} built={entry.built} painted={entry.painted} />
            <Counts label={entry.name} counts={{ owned: entry.owned, built: entry.built, painted: entry.painted }} />
          </CollectionCard>
        ))}
      </CollectionCardGrid>
    </div>
  )
}

/** The army's list against the collection, as the builder checks it: what is owned, short, and left to build or paint. */
function CollectionAside() {
  return (
    <div className="grid gap-3">
      <ArmyLine />
      <ReadinessSection readiness={READINESS} empty={false} list nameOf={nothing} defaultOpen />
    </div>
  )
}

const COLOSSEUM = [KOTC_MATCHUP_ID]

function ColosseumDemo() {
  const deployments = useQuery(deploymentsQuery())
  const references = useQuery(terrainReferencesQuery(COLOSSEUM))
  // The current Colosseum comes first, as the battle table offers it.
  const board = references.data?.layouts.flatMap((layout) => {
    const deployment = deployments.data?.find((pattern) => pattern.id === layout.deploymentId)
    return layout.geometry && deployment ? [{ layout, deployment }] : []
  })[0]
  const loading = !board && (deployments.isPending || references.isPending)
  return (
    <div className="grid gap-3">
      {/* Narrower than a phone's stage, so the format's line still shows under the board. */}
      {board ? (
        <div className="w-full max-w-md max-lg:mx-auto max-sm:max-w-64">
          <TerrainBoard
            layout={board.layout}
            deployment={board.deployment}
            templates={references.data?.templates ?? []}
            ariaLabel={`${board.deployment.name} battlefield`}
          />
        </div>
      ) : loading ? (
        <Skeleton className="aspect-square w-full max-w-md max-lg:mx-auto max-sm:max-w-64" />
      ) : null}
      <div className="grid gap-2 text-sm">
        <p className="flex flex-wrap items-center gap-2">
          <span className="chip">600 points</span>
          <span className="chip">1v1</span>
        </p>
        <p className="text-dim">The builder holds a list to the format’s limits, and the battle sets up on its own battlefield.</p>
      </div>
    </div>
  )
}

const COLOSSEUM_RULES = formatRules(COLOSSEUM_LIMIT)

/** The format's limits, each as the builder's format restrictions name it. */
function ColosseumAside() {
  return (
    <section className="grid gap-2">
      <h3 className="rubric">Format restrictions</h3>
      <ul className="phone-bleed divide-y divide-edge border-y border-edge">
        {COLOSSEUM_RULES.map((rule) => (
          <li key={rule.id} className="py-2">
            <span className="block text-sm text-bone">{rule.label}</span>
            <span className="mt-0.5 block text-xs text-dim">{rule.hint}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

/**
 * A summary's space while it loads: skeleton bars that wrap as a text of about its length does, so the rows below stay put
 * when it lands, at any width, as `RuleSummarySkeleton`'s two fixed bars would not. Four x's and a space run about as wide
 * as five and a half characters of a summary, measured against these four from 360 to 1440 pixels wide.
 */
function SummarySpace({ length }: { length: number }) {
  return (
    <p data-rule-summary-loading aria-hidden className="mt-2 font-rules text-xs text-transparent select-none">
      <span className="animate-pulse rounded-md bg-muted box-decoration-clone">{'xxxx '.repeat(Math.round(length / 5.5))}</span>
    </p>
  )
}

function RemindersDemo() {
  // No book names the current rules version, which a battle of today's lists reads its alerts' summaries in.
  const summaryOf = useVsDataSummaries(
    '',
    REMINDERS.map((reminder) => reminder.vsDataId),
  )
  // As a battle shows them: a row waits for its summary, and one without stays by its name and units.
  const rows = REMINDERS.map(({ vsDataId, summaryLength, ...row }) => {
    const summary = summaryOf(vsDataId)
    return {
      ...row,
      rule:
        summary === undefined ? (
          <SummarySpace length={summaryLength} />
        ) : summary ? (
          <RuleSummaryText summary={summary} className="mt-2 text-xs" abilities={false} links={false} />
        ) : null,
    }
  })
  return (
    <div>
      <p className="flex items-center gap-2 font-display text-lg font-bold">
        <BellRing className="size-4 text-parchment" aria-hidden /> Battle reminders
      </p>
      <p className="mb-2 text-sm text-dim">Start of your shooting phase</p>
      <ReminderList rows={rows} />
      <p className="mt-2 text-xs text-faint">Shown only on your screen.</p>
    </div>
  )
}

/** The battle the reminders come up in: its score, the phase they came up at, and what else that phase offers. */
function RemindersAside() {
  return (
    <div className="grid gap-4">
      <Scoreboard view={DUEL} clock={null} sides={DUEL_SIDES} heading="h3" className="static mx-0 rounded-lg border" />
      <DuelTurn />
      <DuelStratagems />
    </div>
  )
}

function ReplayDemo() {
  return (
    <div className="grid gap-4">
      <div className="flex items-center gap-3">
        <span className="text-xs text-dim">Your last five</span>
        <span className="flex gap-1">
          {FORM.map((outcome, at) => (
            // The five are a sequence, newest first, so their place is their identity.
            // oxlint-disable-next-line react/no-array-index-key
            <ResultLetter key={at} outcome={outcome} />
          ))}
        </span>
      </div>
      <Report token="sample" players={reportPlayers(REPORT_PLAYERS)} entries={REPORT} />
    </div>
  )
}

const FACETS = recordFacets(RECORD, VIEWER)

/** The player's record over their games, as their profile folds it; its filters narrow it here too. */
function ReplayAside() {
  const [filter, setFilter] = useState<PlayerProfileFilter>({})
  const record = useMemo(() => serviceRecord(RECORD, VIEWER, filter), [filter])
  return <ServiceRecordPanel record={record} facets={FACETS} filter={filter} onFilter={setFilter} links={false} />
}

function PlayYourWayDemo() {
  return (
    <ul className="phone-bleed card-stack">
      {BATTLES.map((battle) => (
        <li key={battle.token}>
          <BattleCard battle={battle} viewerId={VIEWER} compact sample />
        </li>
      ))}
    </ul>
  )
}

/** A 2v2 setting up, as its table reads: who faces whom, with an open place for the fourth. */
function PlayYourWayAside() {
  return <FaceOff view={TABLE} sides={TABLE_ARMIES} open={TABLE_OPEN} sample />
}

const TOURNAMENT = sampleTournament('results')

function GroupsDemo() {
  return (
    <SealedEventResults
      event={eventName(TOURNAMENT)}
      rows={sampleStandings('results')}
      format="swiss"
      partial={false}
      entries={TOURNAMENT.entries}
      label={(entry) => entry.name}
      sample
    />
  )
}

const SAMPLE_GROUP = { token: 'sample-group' }

/** A group's league round by round: the games due, and the results in. */
function GroupsAside() {
  return <Rounds group={SAMPLE_GROUP} league={LEAGUE} viewerId={null} now={LEAGUE_NOW} sample />
}

/** A feature's main piece, which every width shows, and the second one a wide screen sets beside it. */
export type Demo = { main: ComponentType; aside: ComponentType }

export const DEMOS: Record<FeatureId, Demo> = {
  builder: { main: BuilderDemo, aside: BuilderAside },
  simulator: { main: SimulatorDemo, aside: SimulatorAside },
  tracker: { main: TrackerDemo, aside: TrackerAside },
  rules: { main: RulesDemo, aside: RulesAside },
  optimizer: { main: OptimizerDemo, aside: OptimizerAside },
  grades: { main: GradesDemo, aside: GradesAside },
  'tournament-lists': { main: TournamentListsDemo, aside: TournamentListsAside },
  'points-updates': { main: PointsUpdatesDemo, aside: PointsUpdatesAside },
  collection: { main: CollectionDemo, aside: CollectionAside },
  colosseum: { main: ColosseumDemo, aside: ColosseumAside },
  reminders: { main: RemindersDemo, aside: RemindersAside },
  replay: { main: ReplayDemo, aside: ReplayAside },
  'play-your-way': { main: PlayYourWayDemo, aside: PlayYourWayAside },
  groups: { main: GroupsDemo, aside: GroupsAside },
}
