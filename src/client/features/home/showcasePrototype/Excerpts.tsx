/*
 * PROTOTYPE (throwaway): the one piece of each feature that explains it, cut from the same sample data and the same app
 * components as the full demos, sized to sit in a fixed stage.
 */
import type { ComponentType } from 'react'
import { AttachedUnitBlock } from '../../rosters/builder/AttachedUnitBlock'
import { PointsChip } from '../../rosters/builder/PointsChip'
import { Section } from '../../rosters/builder/Section'
import { UnitCard } from '../../rosters/builder/UnitCard'
import { AssessmentResults } from '../../rosters/RosterGradesDialog'
import { ArmyHeader } from '../../collection/ArmyHeader'
import { CollectionCard, CollectionCardGrid } from '../../collection/CollectionCard'
import { ShelfLine } from '../../collection/ShelfLine'
import { Counts } from '../../profile/PlayerCollection'
import { CombatResults } from '../../simulator/CombatResults'
import { Report, reportPlayers } from '../../battle/Report'
import { ResultLetter } from '../../battles/BattleLines'
import { SealedEventResults } from '../../sealedEvents/SealedEventResults'
import { eventName } from '../../sealedEvents/sealedEvent'
import { sampleStandings, sampleTournament } from '../../sealedEvents/sampleTournament'
import { DEMOS } from '../FeatureDemos'
import type { FeatureId } from '../featureList'
import { ARMY, COLLECTION, COMBAT, FORM, REPORT, REPORT_PLAYERS, REVIEW, SHELVES, shelfPoints } from '../sampleFeatures'

type Card = (typeof SHELVES)[number]['blocks'][number]['bodyguard']

const BuilderCard = ({ card }: { card: Card }) => (
  <UnitCard unit={card.unit} warlord={card.warlord} joined={card.joined} selected={false} editable={false} />
)

/** The army's first shelf: a squad with its leader attached and a unit riding in a transport. */
function BuilderExcerpt() {
  const shelf = SHELVES[0]!
  const units = shelf.blocks.reduce((total, block) => total + 1 + block.joined.length, 0)
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <p className="min-w-0 truncate text-sm">
          <span className="font-semibold text-bone">{ARMY.name}</span>
          <span className="text-dim"> · {ARMY.faction.displayName}</span>
        </p>
        <PointsChip points={shelfPoints(shelf.blocks)} />
      </div>
      <Section title={shelf.title} count={units} points={shelfPoints(shelf.blocks)}>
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
      </Section>
    </div>
  )
}

/** The headline odds only, without the spread of wounds under them. */
function SimulatorExcerpt() {
  // The breakdown starts open, so the shooting and melee split shows beside the total.
  return (
    <div className="grid gap-3" ref={(element) => element?.querySelector('details')?.setAttribute('open', '')}>
      <p className="text-sm text-dim">
        <span className="font-semibold text-bone">{COMBAT.attacker}</span> attacking{' '}
        <span className="font-semibold text-bone">{COMBAT.defender}</span>
      </p>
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
    </div>
  )
}

/** The gauges and the plan; the per-category breakdown under them is hidden. */
function GradesExcerpt() {
  return (
    <div className="grid gap-5 [&>section~div]:hidden">
      <AssessmentResults review={REVIEW} />
    </div>
  )
}

function CollectionExcerpt() {
  const shown = COLLECTION.slice(0, 4)
  const totals = COLLECTION.reduce(
    (sum, entry) => ({ owned: sum.owned + entry.owned, built: sum.built + entry.built, painted: sum.painted + entry.painted }),
    { owned: 0, built: 0, painted: 0 },
  )
  return (
    <div className="@container/army space-y-3">
      <ArmyHeader name={ARMY.faction.displayName} faction={ARMY.faction} detail={`${COLLECTION.length} datasheets`} totals={totals} />
      <CollectionCardGrid>
        {shown.map((entry) => (
          <CollectionCard key={entry.name} name={entry.name}>
            <ShelfLine owned={entry.owned} built={entry.built} painted={entry.painted} />
            <Counts label={entry.name} counts={{ owned: entry.owned, built: entry.built, painted: entry.painted }} />
          </CollectionCard>
        ))}
      </CollectionCardGrid>
    </div>
  )
}

function ReplayExcerpt() {
  return (
    <div className="grid gap-4">
      <div className="flex items-center gap-3">
        <span className="text-xs text-dim">Your last five</span>
        <span className="flex gap-1">
          {FORM.map((outcome, at) => (
            // oxlint-disable-next-line react/no-array-index-key
            <ResultLetter key={at} outcome={outcome} />
          ))}
        </span>
      </div>
      <Report token="sample" players={reportPlayers(REPORT_PLAYERS)} entries={REPORT.slice(0, 4)} />
    </div>
  )
}

const TOURNAMENT = sampleTournament('results')

/** The top of the final standings. */
function GroupsExcerpt() {
  return (
    <SealedEventResults
      event={eventName(TOURNAMENT)}
      rows={sampleStandings('results').slice(0, 4)}
      format="swiss"
      partial={false}
      entries={TOURNAMENT.entries}
      label={(entry) => entry.name}
      sample
    />
  )
}

export const EXCERPTS: Record<FeatureId, ComponentType> = {
  ...DEMOS,
  builder: BuilderExcerpt,
  simulator: SimulatorExcerpt,
  grades: GradesExcerpt,
  collection: CollectionExcerpt,
  replay: ReplayExcerpt,
  groups: GroupsExcerpt,
}
