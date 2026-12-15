/**
 * PROTOTYPE, throwaway: one live demo per feature for the /prototype/features page, each the app's own component fed
 * from `PROTOTYPE_sampleData`. Variants share these and differ only in how the page lays them out.
 *
 * Where a feature has no component that draws from plain props, its demo says so in `FEATURES[].component` and uses
 * the nearest presentational piece.
 */
import { useState, type ComponentType, type ReactNode } from 'react'
import { BellRing, Bell, Boxes, BookOpen, ClipboardCheck, Crosshair, Hammer, RefreshCw, RotateCcw, Swords, Target, Trophy, Users, WandSparkles, Dices, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { OUTLINE_TAG } from '../../components/rosterSetup'
import { KeywordList } from '../../components/Keyword'
import { UnitProfile, WeaponProfiles } from '../../components/DatasheetProfiles'
import { ModelCounter } from '../../components/ModelCounter'
import { PointsChip } from '../rosters/builder/PointsChip'
import { RosterListRow } from '../rosters/builder/RosterListRow'
import { AssessmentResults } from '../rosters/RosterGradesDialog'
import { WinningListCard } from '../rosters/WinningListsPage'
import { ROSTER_ROWS as ROSTER_ROWS_CLASS } from '../rosters/RosterSummary'
import { RosterUpdatesNotice } from '../rosters/RosterUpdatesNotice'
import { UpdateChanges } from '../changes/UpdateChanges'
import { CollectionCard, CollectionCardGrid } from '../collection/CollectionCard'
import { CombatResults } from '../simulator/CombatResults'
import { CombatHistogram } from '../simulator/CombatHistogram'
import { LoadoutOddsContext, useOptionNote } from '../simulator/LoadoutOdds'
import { Scoreboard } from '../battle/Scoreboard'
import { Report } from '../battle/Report'
import { BattleLines, ResultLetter } from '../battles/BattleLines'
import { Standings } from '../leaderboard/Standings'
import { SealedEventResults } from '../sealedEvents/SealedEventResults'
import { sampleStandings, sampleTournament } from '../sealedEvents/sampleTournament'
import { TerrainBoard } from '../reference/missions/TerrainBoard'
import { estimateKey } from '../../../core/combatLoadouts'
import {
  ARMY,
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
  REPORT_PLAYERS,
  REVIEW,
  ROSTER_ROWS,
  STANDINGS,
  UPDATE_GROUPS,
  WINNING_FACTIONS,
  WINNING_LISTS,
  reportEntries,
  trackerSides,
  trackerView,
  PLAYERS,
} from './PROTOTYPE_sampleData'

const nothing = () => undefined

/** The sample's tag, as `/tournaments/sample` marks its made-up event. */
export function SampleTag({ className }: { className?: string }) {
  return <span className={cn(OUTLINE_TAG, 'border-info/50 text-info', className)}>Sample</span>
}

/* ------------------------------------------------------------------ demos */

export function BuilderDemo() {
  const [selected, setSelected] = useState<number | null>(0)
  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <p className="min-w-0 text-sm">
          <span className="font-semibold text-bone">{ARMY.name}</span>
          <span className="text-dim"> · {ARMY.faction.displayName} · {ARMY.detachment}</span>
        </p>
        <PointsChip points={ARMY.points} />
      </div>
      <div className="phone-bleed divide-y divide-edge border-y border-edge">
        {ROSTER_ROWS.map((row) => (
          <RosterListRow key={row.members[0]!.index} members={row.members} points={row.points} ridesIn={row.ridesIn} selected={selected} onSelect={setSelected} />
        ))}
      </div>
      <p className="mt-2 text-right text-xs text-dim">
        <span className="readout text-bone">{ARMY.points}</span> / {ARMY.limit} pts · Legal
      </p>
    </div>
  )
}

export function SimulatorDemo({ histogram = true }: { histogram?: boolean }) {
  return (
    <div className="grid gap-4">
      <p className="text-sm text-dim">
        <span className="font-semibold text-bone">{COMBAT.attacker}</span> attacking <span className="font-semibold text-bone">{COMBAT.defender}</span>
      </p>
      {/* The live summary pins itself to the viewport's foot; here it sits in the flow. */}
      <div className="[&_[data-results-summary]]:static">
        <CombatResults ranged={COMBAT.ranged} melee={COMBAT.melee} combined={COMBAT.combined} updating={false} failed={false} inDialog={false} selected supported />
      </div>
      {histogram ? (
        <div>
          <p className="mb-1 text-xs font-semibold text-dim">Wounds caused, shooting + melee</p>
          <CombatHistogram distribution={COMBAT.combined.damage} />
        </div>
      ) : null}
    </div>
  )
}

function OptimizerRows() {
  const note = useOptionNote()
  const [chosen, setChosen] = useState('reaper-autocannon')
  return (
    <div className="phone-bleed divide-y divide-edge border-y border-edge">
      {LOADOUT_OPTIONS.map((option) => (
        // As RosterListRow does: one button under the row, so the odds' own tooltip buttons are not nested in it.
        <div
          key={option.id}
          className={cn(
            'relative bleed-px-2 py-2 text-sm transition-colors',
            chosen === option.id ? 'bg-edge/70 shadow-[inset_2px_0_0_var(--color-parchment)]' : 'hover:bg-edge/50',
          )}
        >
          <button
            type="button"
            aria-label={option.name}
            aria-pressed={chosen === option.id}
            onClick={() => setChosen(option.id)}
            className="absolute inset-0 cursor-pointer"
          />
          <span className="pointer-events-none relative block [&_button]:pointer-events-auto">
            <span className="font-semibold text-bone">{option.name}</span>
            {note?.(LOADOUT_CHOICE, option.id)}
          </span>
        </div>
      ))}
    </div>
  )
}

export function OptimizerDemo() {
  return (
    <div>
      <p className="mb-2 text-sm text-dim">
        One Terminator’s weapon, against <span className="font-semibold text-bone">{COMBAT.defender}</span>
      </p>
      <LoadoutOddsContext.Provider value={{ estimates: LOADOUT_ESTIMATES, profiles: new Map() }}>
        <OptimizerRows />
      </LoadoutOddsContext.Provider>
    </div>
  )
}

export function GradesDemo({ clipped = false }: { clipped?: boolean }) {
  return (
    <div className={cn('grid gap-5', clipped && 'relative max-h-[26rem] overflow-hidden')}>
      <AssessmentResults review={REVIEW} />
      {clipped ? <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-linear-to-t from-panel to-transparent" /> : null}
    </div>
  )
}

export function TournamentListsDemo() {
  return (
    <div className={cn(ROSTER_ROWS_CLASS, 'phone-bleed')}>
      {WINNING_LISTS.map((list, at) => (
        <WinningListCard
          key={list.id}
          list={list as never}
          faction={WINNING_FACTIONS[at]}
          opening={false}
          disabled
          onImport={nothing}
          activity={null}
        />
      ))}
    </div>
  )
}

export function PointsUpdatesDemo() {
  return (
    <div className="grid gap-4">
      {/* Inert: its Got it button clears the notice on the server. */}
      <div inert>
        <RosterUpdatesNotice ids={['sample-1', 'sample-2']} />
      </div>
      <UpdateChanges groups={UPDATE_GROUPS} named={false} omitted={0} marks={new Map()} />
    </div>
  )
}

export function CollectionDemo() {
  const [owned, setOwned] = useState(() => new Map(COLLECTION.map((entry) => [entry.entryId, entry.owned])))
  return (
    <div className="@container/army">
      <CollectionCardGrid>
        {COLLECTION.map((entry) => {
          const count = owned.get(entry.entryId) ?? 0
          return (
            <CollectionCard
              key={entry.entryId}
              name={entry.name}
              description={count >= entry.needed ? `Enough for ${ARMY.name}` : `${entry.needed - count} short for ${ARMY.name}`}
            >
              <ModelCounter
                count={count}
                label={entry.name}
                inputLabel={`${entry.name} models owned`}
                max={999}
                compact
                onChange={(models) => setOwned((current) => new Map(current).set(entry.entryId, models))}
              />
            </CollectionCard>
          )
        })}
      </CollectionCardGrid>
    </div>
  )
}

/**
 * No prop-only component: `ReminderDialog` is a modal and reads its rule summaries from the server. These rows reuse
 * its article markup with ability names and units only, so no rules text is shown.
 */
export function RemindersDemo() {
  return (
    <div>
      <p className="flex items-center gap-2 font-display text-lg font-bold">
        <BellRing className="size-4 text-parchment" aria-hidden /> Battle reminders
      </p>
      <p className="text-sm text-dim">Start of your command phase</p>
      <div className="phone-bleed mt-2 divide-y divide-edge border-y border-edge">
        {REMINDERS.map((reminder) => (
          <article key={reminder.ability} className="bleed-px-0 py-3">
            <h3 className="text-sm font-semibold text-bone">{reminder.ability}</h3>
            <p className="mt-0.5 text-xs text-dim">{reminder.units}</p>
          </article>
        ))}
      </div>
      <p className="mt-2 text-xs text-faint">Shown only on your screen.</p>
    </div>
  )
}

export function TrackerDemo() {
  return (
    <div className="[&_[data-scoreboard]]:static [&_[data-scoreboard]]:mx-0 [&_[data-scoreboard]]:rounded-lg [&_[data-scoreboard]]:border">
      <Scoreboard view={trackerView() as never} clock={null as never} sides={trackerSides() as never} />
    </div>
  )
}

export function ReplayDemo() {
  return (
    <div className="grid gap-4">
      <div className="flex items-center gap-3">
        <span className="text-xs text-dim">Your last five</span>
        <span className="flex gap-1">
          {FORM.map((outcome, at) => (
            <ResultLetter key={at} outcome={outcome} />
          ))}
        </span>
      </div>
      <Report token="sample" players={REPORT_PLAYERS} entries={reportEntries()} />
    </div>
  )
}

export function PlayYourWayDemo() {
  return (
    <div className="phone-bleed">
      <BattleLines battles={BATTLES} viewerId={PLAYERS.you.id} />
    </div>
  )
}

export function GroupsDemo({ table = 'tournament' }: { table?: 'tournament' | 'league' }) {
  if (table === 'league') return <Standings table={{ faction: null, players: STANDINGS.length, rows: STANDINGS }} viewerId={PLAYERS.you.id} title="Tuesday league" />
  const event = sampleTournament('results')
  return (
    <SealedEventResults
      event="Autumn Open"
      rows={sampleStandings('results')}
      format="swiss"
      partial={false}
      entries={event.entries}
      label={(entry) => entry.name}
      sample
    />
  )
}

export function KotcDemo() {
  return (
    <div className="grid gap-3 sm:grid-cols-[minmax(0,16rem)_1fr] sm:items-center">
      <TerrainBoard layout={KOTC_BOARD.layout} deployment={KOTC_BOARD.deployment} templates={[]} ariaLabel="Sample duel battlefield" />
      <div className="grid gap-2 text-sm">
        <p className="flex flex-wrap items-center gap-2">
          <span className="chip">600 points</span>
          <span className="chip">1v1</span>
        </p>
        <p className="text-dim">The builder holds a list to the format’s limits, and the battle sets up on its own battlefield.</p>
        <p className="text-xs text-faint">A drawn sample board, not the published layout.</p>
      </div>
    </div>
  )
}

export function RulesDemo() {
  return (
    <div className="grid gap-3">
      <div>
        <p className="font-display text-lg font-bold">{DATASHEET.name}</p>
        <p className="text-xs text-dim">
          <KeywordList value={DATASHEET.keywords.join(', ')} rules={[]} />
        </p>
      </div>
      <UnitProfile profile={DATASHEET.profile as never} />
      <div className="phone-bleed border-t border-edge">
        <WeaponProfiles weapons={DATASHEET.weapons as never} rules={[]} />
      </div>
    </div>
  )
}

/* --------------------------------------------------------------- features */

export type FeatureGroup = 'core' | 'lists' | 'games'

export type Feature = {
  id: string
  group: FeatureGroup
  icon: LucideIcon
  title: string
  text: string
  /** Where Try it goes: the real feature, signed out. */
  href: string
  tryLabel: string
  Demo: ComponentType
  /** The real component(s) the demo draws, for the report. */
  component: string
  /** True where no component draws from plain props, so the demo leans on the nearest piece. */
  hard?: boolean
}

export const FEATURES: Feature[] = [
  {
    id: 'builder',
    group: 'core',
    icon: Hammer,
    title: 'Roster builder',
    text: 'Build a list against the current points and checks, with attached leaders, transports and enhancements on one line each.',
    href: '/rosters/new',
    tryLabel: 'Start a list',
    Demo: BuilderDemo,
    component: 'RosterListRow + PointsChip',
  },
  {
    id: 'simulator',
    group: 'core',
    icon: Dices,
    title: 'Combat simulator',
    text: 'Pick two units and see the chance to destroy, the wounds and the models lost, shooting and melee together.',
    href: '/simulator',
    tryLabel: 'Open the simulator',
    Demo: SimulatorDemo,
    component: 'CombatResults + CombatHistogram',
  },
  {
    id: 'tracker',
    group: 'core',
    icon: Target,
    title: 'Battle tracker',
    text: 'Score, command points, phase and whose turn it is, on one strip both players read across the table.',
    href: '/battles',
    tryLabel: 'Watch a live battle',
    Demo: TrackerDemo,
    component: 'Scoreboard (cast view and sides)',
  },
  {
    id: 'rules',
    group: 'core',
    icon: BookOpen,
    title: 'Rules reference',
    text: 'Every datasheet’s profiles, weapons and keywords, readable offline once downloaded.',
    href: '/factions',
    tryLabel: 'Browse factions',
    Demo: RulesDemo,
    component: 'UnitProfile + WeaponProfiles + KeywordList',
  },
  {
    id: 'optimizer',
    group: 'lists',
    icon: WandSparkles,
    title: 'Optimize your wargear',
    text: 'Find the loadout that does most against a target, or run one whole list against another.',
    href: '/simulator',
    tryLabel: 'Try the optimizer',
    Demo: OptimizerDemo,
    component: 'LoadoutOddsContext + useOptionNote (option rows are the demo’s own)',
    hard: true,
  },
  {
    id: 'grades',
    group: 'lists',
    icon: ClipboardCheck,
    title: 'Roster grades',
    text: 'Score a list out of 100 against tournament lists of the same size, centred on your faction’s, and see what it lacks.',
    href: '/rosters/discover',
    tryLabel: 'Grade a tournament list',
    Demo: () => <GradesDemo clipped />,
    component: 'AssessmentResults (exported from RosterGradesDialog)',
  },
  {
    id: 'tournament-lists',
    group: 'lists',
    icon: Trophy,
    title: 'Tournament lists',
    text: 'Browse tournament lists from recent events that are still legal today, and copy one to edit.',
    href: '/rosters/discover',
    tryLabel: 'Browse tournament lists',
    Demo: TournamentListsDemo,
    component: 'WinningListCard',
  },
  {
    id: 'points-updates',
    group: 'lists',
    icon: RefreshCw,
    title: 'Points updates',
    text: 'Saved lists a points or datasheet update changed are flagged, so nothing is out of date on game day.',
    href: '/changes',
    tryLabel: 'See the latest update',
    Demo: PointsUpdatesDemo,
    component: 'RosterUpdatesNotice (inert) + UpdateChanges',
  },
  {
    id: 'collection',
    group: 'lists',
    icon: Boxes,
    title: 'Your collection',
    text: 'Mark the models you own and filter the builder to them.',
    href: '/collection',
    tryLabel: 'Open your collection',
    Demo: CollectionDemo,
    component: 'CollectionCard + CollectionCardGrid + ModelCounter',
  },
  {
    id: 'kotc',
    group: 'lists',
    icon: Crosshair,
    title: 'King of the Colosseum',
    text: 'The 600-point format, with its own limits in the builder and its own battlefield at the table.',
    href: '/rosters/new',
    tryLabel: 'Start a 600-point list',
    Demo: KotcDemo,
    component: 'TerrainBoard (hand-drawn geometry)',
    hard: true,
  },
  {
    id: 'reminders',
    group: 'games',
    icon: Bell,
    title: 'Ability reminders',
    text: 'Your abilities come up in the phase they apply to, only on your screen.',
    href: '/docs/play-the-game',
    tryLabel: 'How reminders work',
    Demo: RemindersDemo,
    component: 'none: ReminderDialog markup, names only',
    hard: true,
  },
  {
    id: 'replay',
    group: 'games',
    icon: RotateCcw,
    title: 'Replay and record',
    text: 'Every turn is kept, so a disagreement can be settled afterwards. Games against friends count in your record.',
    href: '/leaderboard',
    tryLabel: 'See the leaderboard',
    Demo: ReplayDemo,
    component: 'Report (supplied entries) + ResultLetter',
  },
  {
    id: 'play-your-way',
    group: 'games',
    icon: Swords,
    title: 'Play your way',
    text: 'Play 1v1, 2v1 or 2v2 with friends, or a practice game on your own to learn the tracker.',
    href: '/battles',
    tryLabel: 'Browse public battles',
    Demo: PlayYourWayDemo,
    component: 'BattleLines → BattleCard',
  },
  {
    id: 'groups',
    group: 'games',
    icon: Users,
    title: 'Groups, leagues and tournaments',
    text: 'Keep a running table with your group, or run a tournament where everyone seals a list first.',
    href: '/tournaments/sample',
    tryLabel: 'Walk through a sample tournament',
    Demo: GroupsDemo,
    component: 'SealedEventResults (sampleTournament) / Standings',
  },
]

export const GROUP_NAMES: Record<FeatureGroup, string> = { core: 'The essentials', lists: 'Lists', games: 'Games' }

export const featuresIn = (group: FeatureGroup) => FEATURES.filter((feature) => feature.group === group)

export const featureById = (id: string) => FEATURES.find((feature) => feature.id === id)!

/** A feature's heading line: its icon and title, as HomeFeatures sets them. */
export function FeatureTitle({ feature, as: Tag = 'h3', className }: { feature: Feature; as?: 'h2' | 'h3' | 'h4'; className?: string }) {
  const Icon = feature.icon
  return (
    <Tag className={cn('flex items-center gap-2 font-sans text-lg leading-tight font-bold normal-case', className)}>
      <Icon className="size-4.5 shrink-0 text-dim" aria-hidden />
      {feature.title}
    </Tag>
  )
}

/** The part a demo sits in, so it reads as a working sample apart from the page's own copy. */
export function DemoPart({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn('relative min-w-0 part p-3 [--gutter:--spacing(3)] sm:p-4 sm:[--gutter:--spacing(4)]', className)}>
      {children}
    </div>
  )
}
