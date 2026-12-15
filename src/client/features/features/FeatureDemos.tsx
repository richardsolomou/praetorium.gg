/**
 * One demo per feature on the features page: the app's own component, as a new player first sees it, drawn from the sample
 * data. Each reads nothing and changes nothing, so a visitor's page asks the server for none of it.
 */
import type { ComponentType } from 'react'
import { BellRing } from 'lucide-react'
import { UnitProfile, WeaponProfiles } from '../../components/DatasheetProfiles'
import { AttachedUnitBlock } from '../rosters/builder/AttachedUnitBlock'
import { PickControl, WargearRow } from '../rosters/builder/LoadoutControls'
import { PointsChip } from '../rosters/builder/PointsChip'
import { Section } from '../rosters/builder/Section'
import { UnitCard } from '../rosters/builder/UnitCard'
import { AssessmentResults } from '../rosters/RosterGradesDialog'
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
  COLLECTION,
  COMBAT,
  DATASHEET,
  FORM,
  KOTC_BOARD,
  LOADOUT_CHOICE,
  LOADOUT_ESTIMATES,
  LOADOUT_OPTIONS,
  REMINDERS,
  REPORT,
  REPORT_PLAYERS,
  REVIEW,
  SHELVES,
  TRACKER,
  UPDATE_GROUPS,
  VIEWER,
  WINNING_LISTS,
  shelfPoints,
} from './sampleFeatures'

const nothing = () => undefined
const NO_MARKS = new Map()
const ODDS = { estimates: LOADOUT_ESTIMATES, profiles: new Map() }

type Card = (typeof SHELVES)[number]['blocks'][number]['bodyguard']

function BuilderCard({ card }: { card: Card }) {
  return <UnitCard unit={card.unit} warlord={card.warlord} joined={card.joined} selected={false} editable={false} />
}

function BuilderDemo() {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <p className="min-w-0 text-sm">
          <span className="font-semibold text-bone">{ARMY.name}</span>
          <span className="text-dim">
            {' '}
            · {ARMY.faction.displayName} · {ARMY.detachment}
          </span>
        </p>
        <PointsChip points={ARMY_POINTS} />
      </div>
      {SHELVES.map((shelf) => (
        <Section
          key={shelf.title}
          title={shelf.title}
          count={shelf.blocks.reduce((total, block) => total + 1 + block.joined.length, 0)}
          points={shelfPoints(shelf.blocks)}
        >
          <div className="phone-bleed">
            {shelf.blocks.map(({ bodyguard, joined }) =>
              joined.length ? (
                <AttachedUnitBlock key={bodyguard.unit.entryId} name={bodyguard.unit.name} bodyguard={<BuilderCard card={bodyguard} />}>
                  {joined.map((card) => (
                    <BuilderCard key={card.unit.entryId} card={card} />
                  ))}
                </AttachedUnitBlock>
              ) : (
                <BuilderCard key={bodyguard.unit.entryId} card={bodyguard} />
              ),
            )}
          </div>
        </Section>
      ))}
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

function TrackerDemo() {
  // The tracker pins its scoreboard under the header; here it sits in the flow, framed like the other demos.
  return <Scoreboard view={TRACKER.battle} clock={null} sides={TRACKER.sides} heading="h3" className="static mx-0 rounded-lg border" />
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

function GradesDemo() {
  return (
    <div className="grid gap-5">
      <AssessmentResults review={REVIEW} />
    </div>
  )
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

function PointsUpdatesDemo() {
  return <UpdateChanges groups={UPDATE_GROUPS} named={false} omitted={0} marks={NO_MARKS} />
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

function ColosseumDemo() {
  return (
    <div className="grid gap-3 sm:grid-cols-[minmax(0,16rem)_1fr] sm:items-center">
      <TerrainBoard layout={KOTC_BOARD.layout} deployment={KOTC_BOARD.deployment} templates={[]} ariaLabel={KOTC_BOARD.layout.name} />
      <div className="grid gap-2 text-sm">
        <p className="flex flex-wrap items-center gap-2">
          <span className="chip">600 points</span>
          <span className="chip">1v1</span>
        </p>
        <p className="text-dim">The builder holds a list to the format’s limits, and the battle sets up on its own battlefield.</p>
        <p className="text-xs text-faint">A board drawn for the sample, not the published layout.</p>
      </div>
    </div>
  )
}

const REMINDER_ROWS = REMINDERS.map(({ summary, ...row }) => ({
  ...row,
  rule: <RuleSummaryText summary={summary} className="mt-2 text-xs" abilities={false} links={false} />,
}))

function RemindersDemo() {
  return (
    <div>
      <p className="flex items-center gap-2 font-display text-lg font-bold">
        <BellRing className="size-4 text-parchment" aria-hidden /> Battle reminders
      </p>
      <p className="mb-2 text-sm text-dim">Start of your shooting phase</p>
      <ReminderList rows={REMINDER_ROWS} />
      <p className="mt-2 text-xs text-faint">Shown only on your screen.</p>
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

export const DEMOS: Record<FeatureId, ComponentType> = {
  builder: BuilderDemo,
  simulator: SimulatorDemo,
  tracker: TrackerDemo,
  rules: RulesDemo,
  optimizer: OptimizerDemo,
  grades: GradesDemo,
  'tournament-lists': TournamentListsDemo,
  'points-updates': PointsUpdatesDemo,
  collection: CollectionDemo,
  colosseum: ColosseumDemo,
  reminders: RemindersDemo,
  replay: ReplayDemo,
  'play-your-way': PlayYourWayDemo,
  groups: GroupsDemo,
}
