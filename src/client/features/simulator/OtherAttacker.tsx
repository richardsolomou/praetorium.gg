import { useEffect, useEffectEvent } from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { AttackerPhases } from '../../../contracts/simulatorState'
import { ControlTooltip } from '../../components/ControlTooltip'
import { DisclosureChevron } from '../../components/DisclosureChevron'
import { useStableValue } from '../../useStableValue'
import { hasUnloadedMember } from './attachmentProblems'
import { CombatantCard } from './CombatantCard'
import { CombatBuffControls } from './CombatBuffControls'
import { Choice } from './CombatControls'
import { combatantPoints, joinedUnitName, totalPoints } from './combatantSummary'
import { CompareRostersContext, type RosterNavigation } from './SideUnitPicker'
import type { SessionSide } from './simulatorSession'
import { type Combatant, type CombatRoster, useCombatant } from './useCombatant'
import type { JoiningAttacker } from './useFocusFire'

/** What the matchup and its link read of a unit attacking after the first. */
export type OtherAttackerReport = {
  shared: SessionSide | null
  remembered: SessionSide | null
  /** Its name with its attached units, as recent simulations keep it. */
  name: string
  pending: boolean
  failed: boolean
  points: number | null
  joining: Omit<JoiningAttacker, 'phases'> | null
}

const PHASE_CHOICES = [
  ['both', 'Shooting and melee'],
  ['ranged', 'Shooting only'],
  ['melee', 'Melee only'],
] as const

/** Another unit attacking the same defender, chosen and equipped as the first is. */
export function OtherAttacker({
  side,
  initial,
  roster,
  rosters,
  phases,
  defender,
  onPhases,
  onReport,
  onRemove,
}: {
  /** Its heading, such as "Attacker 2". */
  side: string
  initial: SessionSide | null
  roster?: CombatRoster
  rosters?: RosterNavigation
  phases: AttackerPhases
  defender: Combatant
  onPhases: (phases: AttackerPhases) => void
  onReport: (report: OtherAttackerReport) => void
  onRemove: () => void
}) {
  const combatant = useCombatant(roster, initial)
  const { snapshot, price, sheets, unit } = combatant
  const points = combatantPoints(combatant)
  const report = useStableValue<OtherAttackerReport>({
    shared: combatant.shared,
    remembered: combatant.remembered,
    name: joinedUnitName(combatant),
    pending: Boolean(combatant.pick) && !combatant.ready,
    failed: price.isError || sheets.isError,
    points: points && totalPoints(points),
    joining:
      snapshot && unit
        ? {
            side: { name: unit.name, snapshot, rules: combatant.allRules, choices: snapshot.ruleChoices },
            preferences: combatant.weaponPreferences,
            ...(snapshot.allocationRequired || snapshot.companions.some((companion) => companion.allocationRequired)
              ? {
                  blocked: hasUnloadedMember(sheets.data?.attachmentErrors)
                    ? `Fix ${unit.name}’s attachments to calculate its attacks.`
                    : `Choose ${unit.name}’s surviving models and weapons to calculate its attacks.`,
                }
              : {}),
          }
        : null,
  })
  // Reported only when it changes: the handler is new on every draw of the matchup, which each report draws again.
  const reported = useEffectEvent(onReport)
  useEffect(() => reported(report), [report])
  return (
    // Only the first attacker's side opens the roster comparison, which fields one roster against another.
    <CompareRostersContext.Provider value={null}>
      <section aria-label={side} className="phone-bleed border-t border-edge bleed-px-0 pb-3">
        <CombatantCard
          side={side}
          combatant={combatant}
          rosters={rosters}
          headingAction={
            <ControlTooltip label={`Remove ${side.toLowerCase()}`}>
              <Button variant="ghost" size="icon-sm" aria-label={`Remove ${side.toLowerCase()}`} onClick={onRemove}>
                <X aria-hidden />
              </Button>
            </ControlTooltip>
          }
        />
        <Choice label="Attacks in" ariaLabel={`${side} attacks in`} value={phases} choices={PHASE_CHOICES} onChange={onPhases} />
        {unit ? (
          <details className="mt-2">
            <summary className="flex cursor-pointer list-none items-center gap-1.5 py-1.5 text-xs text-dim outline-none hover:text-bone focus-visible:ring-2 focus-visible:ring-primary [&::-webkit-details-marker]:hidden">
              <DisclosureChevron className="size-3.5" />
              Rules & buffs
            </summary>
            <div className="pt-2">
              <CombatBuffControls side={side} combatant={combatant} opponent={defender} />
            </div>
          </details>
        ) : null}
      </section>
    </CompareRostersContext.Provider>
  )
}
