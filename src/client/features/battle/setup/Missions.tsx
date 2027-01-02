import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { FIXED_SECONDARIES } from '../../../../core/battleFormat'
import { sameMissionId } from '../../../../core/legacyIds'
import { asSentence } from '../../../text'
import type { MissionDetails } from '../MissionCards'
import { useArmyRules } from '../sideRules'
import { WarlordToggles } from './ArmySetup'
import { cn } from '@/lib/utils'
import { offPhone, SetupSidePanel, useDispositionNames } from './chrome'
import { PickPrimary, SecondariesChoice } from './Prep'
import { SideDispositionChoice } from './SideDispositionChoice'
import { SideSwitch } from './SideSwitch'
import { TwistChoice } from './TwistChoice'
import { RULES_FAILED } from './setupItems'
import type { BattleSetup } from './useBattleSetup'

/**
 * On a pack that gives primaries by Detachment, as Combat Patrol, each side picks its own primary and none
 * deals secondaries.
 */
export function Missions({ setup, onRead }: { setup: BattleSetup; onRead: (details: MissionDetails) => void }) {
  const { view, table, standing, patrol, pack, twists, references } = setup
  const nameDisposition = useDispositionNames()
  const send = (command: Parameters<NonNullable<BattleSetup['send']>>[0]) => setup.send?.(command)
  // The dataslate is the instance's rather than any one army's, so it is said once under both sides.
  const rules = useArmyRules(table.flatMap((side) => side.armies.map((army) => army.roster)))
    .map((result) => result.data)
    .find((data) => data)
  const cardFor = (missionId: string) =>
    patrol
      ? patrol.primaries.find((card) => sameMissionId(card.key, missionId))
      : ((pack ?? { missions: references?.packs.flatMap((entry) => entry.missions) ?? [] }).missions.find((entry) => entry.id === missionId)
          ?.card ?? undefined)
  const [chosen, setChosen] = useState<number | null>(null)
  const shown = table.length > 1 ? (chosen ?? table.find((side) => side.isViewer)?.index ?? table[0]!.index) : undefined
  const undecided = standing.sides.filter((side) => side.disposition === 'missing' && side.maySetDisposition)
  return (
    <>
      {setup.packProblem ? (
        <p className="text-sm text-discarded">{setup.packProblem}.</p>
      ) : setup.retryRules ? (
        <div className="flex flex-wrap items-center gap-3">
          <p className="min-w-0 flex-1 text-sm text-discarded">{RULES_FAILED}.</p>
          <Button variant="outline" size="sm" onClick={setup.retryRules}>
            Try again
          </Button>
        </div>
      ) : standing.problem ? (
        <p className="text-sm text-discarded">{asSentence(standing.problem.message)}</p>
      ) : null}
      {shown === undefined ? null : (
        <SideSwitch
          sides={table}
          shown={shown}
          note={(side) => (undecided.some((candidate) => candidate.side === side.index) ? 'To choose' : null)}
          onShow={setChosen}
        />
      )}
      <div className="grid items-start gap-6 md:grid-cols-2">
        {table.map((side) => {
          const state = standing.sides[side.index]!
          const mission = state.mission ?? side.mission
          return (
            <SetupSidePanel key={side.index} side={side} named className={cn('space-y-3', offPhone(side, shown))}>
              {mission ? (
                <PrimaryName mission={mission} card={cardFor(mission.id)} onRead={onRead} />
              ) : (
                <p className="py-1 text-sm text-dim">
                  {patrol
                    ? 'Pick this side’s primary.'
                    : undecided.some((candidate) => candidate.side === side.index)
                      ? 'Choose a Force Disposition to set the primary.'
                      : undecided.length
                        ? 'Waiting for the other side’s Force Disposition.'
                        : setup.primaryShared
                          ? 'Primary not chosen yet.'
                          : 'No mission for this matchup.'}
                </p>
              )}
              {patrol ? <PickPrimary setup={setup} side={side} /> : null}
              {!patrol || side.dispositionChoices.length > 1 ? (
                <SideDispositionChoice side={side} nameDisposition={nameDisposition} send={send} />
              ) : null}
              {side.warlordChoices.length > 1 && state.maySetWarlord ? <Warlords side={side} busy={setup.busy} send={send} /> : null}
              {patrol ? null : (
                <div className="space-y-2">
                  <h4 className="text-sm font-medium text-dim">Secondary missions</h4>
                  {/* Said where the choice is made, because a hand short of its two keeps the missions from being dealt. */}
                  {state.secondaryMode === 'fixed' && state.fixed.length < FIXED_SECONDARIES ? (
                    <p className="text-xs font-medium text-discarded">
                      Need {FIXED_SECONDARIES}, selected {state.fixed.length}
                    </p>
                  ) : null}
                  <SecondariesChoice setup={setup} side={side} />
                </div>
              )}
            </SetupSidePanel>
          )
        })}
      </div>
      {twists.length ? (
        <TwistChoice
          twists={twists}
          chosenId={view.settings.twistId}
          primaryId={view.settings.twistPrimaryId ?? null}
          twistPrimaries={view.settings.twistPrimaries === true}
          disabled={setup.busy}
          primaryName={(id) => cardFor(id)?.name}
          onChoose={(twistId) => setup.configure({ twistId, twistPrimaryId: null })}
          onChoosePrimary={(twistPrimaryId) => setup.configure({ twistPrimaryId })}
        />
      ) : null}
      {rules?.dataslate ? <p className="text-2xs text-dim">{rules.dataslate.replaceAll('-', ' ')}</p> : null}
    </>
  )
}

function Warlords({ side, busy, send }: Parameters<typeof WarlordToggles>[0]) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-sm font-medium text-dim">Warlord</span>
      <WarlordToggles side={side} busy={busy} send={send} />
    </div>
  )
}

function PrimaryName({
  mission,
  card,
  onRead,
}: {
  mission: { name: string }
  card: MissionDetails['card'] | undefined
  onRead: (details: MissionDetails) => void
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h4 className="min-w-0 text-xl break-words">{mission.name}</h4>
      {card ? (
        <Button
          variant="outline"
          size="sm"
          aria-label={`Read card for ${mission.name}`}
          onClick={() => onRead({ name: mission.name, card, type: 'Primary mission' })}
        >
          Read card
        </Button>
      ) : null}
    </div>
  )
}
