import { type CombatPatrol, patrolModels } from '../../../core/combatPatrol'
import { countLabel } from '../../text'
import { ChoiceMark } from './ArmyChoiceFields'

const patrolFacts = (patrol: CombatPatrol) =>
  `${countLabel(patrol.units.length, 'unit')} · ${countLabel(
    patrol.units.reduce((total, unit) => total + patrolModels(unit), 0),
    'model',
  )}`

/** A faction's Combat Patrols to choose one from, in place of its Detachments at that size. */
export function PatrolField({
  factionName,
  patrols,
  chosenId,
  onChoose,
}: {
  factionName?: string
  patrols: readonly CombatPatrol[] | undefined
  chosenId: string | undefined
  onChoose: (patrol: CombatPatrol) => void
}) {
  return (
    <fieldset>
      <legend className="rubric">Combat Patrol</legend>
      {factionName ? null : <p className="mt-2 text-sm text-dim">Choose a faction to see its Combat Patrols.</p>}
      {factionName && !patrols?.length ? <p className="mt-2 text-sm text-dim">{factionName} has no Combat Patrol.</p> : null}
      {patrols?.length ? (
        <div className="phone-bleed mt-2 grid border-t border-edge sm:grid-cols-2 sm:gap-x-4">
          {patrols.map((patrol) => {
            const chosen = patrol.id === chosenId
            return (
              <button
                key={patrol.id}
                type="button"
                aria-label={`Select ${patrol.name}`}
                aria-pressed={chosen}
                onClick={() => onChoose(patrol)}
                className={`flex min-h-12 items-center gap-3 border-b border-edge bleed-px-2 py-2.5 text-left transition-colors ${chosen ? 'bg-parchment/6' : 'hover:bg-raised'}`}
              >
                <ChoiceMark chosen={chosen} />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm leading-tight font-medium text-bone">{patrol.name}</span>
                  <span className="mt-0.5 block text-xs text-dim">{patrolFacts(patrol)}</span>
                </span>
              </button>
            )
          })}
        </div>
      ) : null}
    </fieldset>
  )
}
