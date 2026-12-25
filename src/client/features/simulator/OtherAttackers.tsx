import { Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { MAX_FOCUS_FIRE_ATTACKERS } from '../../../core/combat'
import { OtherAttacker } from './OtherAttacker'
import type { SessionSide } from './simulatorSession'
import type { RosterNavigation } from './SideUnitPicker'
import type { Combatant, CombatRoster } from './useCombatant'
import { otherSide, type useOtherAttackers } from './useOtherAttackers'

type Props = {
  others: ReturnType<typeof useOtherAttackers>
  defender: Combatant
  fieldedRoster?: (side: SessionSide | null) => CombatRoster | undefined
  rosters?: (index: number) => RosterNavigation
}

export function OtherAttackers({ others, defender, fieldedRoster, rosters }: Props) {
  const { joined, attackers, add, edit, moveEarlier, remove } = others
  return (
    <div ref={attackers}>
      {joined.map((slot, index) => (
        <OtherAttacker
          key={slot.key}
          side={`Attacker ${index + 2}`}
          initial={otherSide(slot)}
          roster={fieldedRoster?.(otherSide(slot)) ?? slot.roster}
          rosters={rosters?.(index)}
          phases={slot.phases}
          defender={defender}
          onPhases={(phases) => edit(slot.key, { phases })}
          onReport={(report) => edit(slot.key, { report })}
          onEarlier={index ? () => moveEarlier(index) : undefined}
          onRemove={() => remove(slot.key)}
        />
      ))}
      <div className="phone-bleed space-y-2 border-t border-edge bleed-px-0 py-3">
        {joined.length ? (
          <p className="text-xs text-dim">
            They attack in this order: every unit shoots, then every unit fights, and each meets what the ones before it leave. Manual
            modifiers to attacks apply to Attacker 1 only.
          </p>
        ) : null}
        {joined.length < MAX_FOCUS_FIRE_ATTACKERS - 1 ? (
          <Button variant="outline" data-add-attacker className="max-sm:h-11" onClick={add}>
            <Plus aria-hidden />
            Add another attacker
          </Button>
        ) : null}
      </div>
    </div>
  )
}
