import { type ReactNode, useState } from 'react'
import type { SubmittedUnit } from '../../../core/battle'
import { type CombatPatrol, patrolModels, patrolWargear } from '../../../core/combatPatrol'
import { Pane } from './builder/Pane'
import { Section } from './builder/Section'
import { UnitCard } from './builder/UnitCard'
import { RosterBody, RosterUnits } from './RosterPresentation'

type Piece = { name: string; count: number }
/** A patrol's unit as its card and pane draw it, each kind of model with what one of them carries. */
type ForceUnit = {
  key: string
  name: string
  models: number
  warlord: boolean
  wargear: readonly Piece[]
  kinds: readonly { name: string; count: number; wargear: readonly Piece[] }[]
}

export const patrolForce = (patrol: CombatPatrol): ForceUnit[] =>
  patrol.units.map((unit) => ({
    key: unit.id,
    name: unit.name,
    models: patrolModels(unit),
    warlord: unit.warlord === true,
    wargear: patrolWargear(unit),
    kinds: unit.models,
  }))

/** The same force as a battle froze it, whose lines count each piece over all their models. */
export const frozenForce = (units: readonly SubmittedUnit[]): ForceUnit[] =>
  units.map((unit) => ({
    key: unit.key,
    name: unit.name,
    models: unit.models,
    warlord: unit.warlord === true,
    wargear: unit.wargear ?? [],
    kinds: (unit.modelLines ?? [{ name: unit.name, models: unit.models, wargear: unit.wargear ?? [] }]).map((line) => ({
      name: line.name,
      count: line.models,
      wargear: line.wargear.map((piece) => ({ name: piece.name, count: piece.count / line.models })),
    })),
  }))

/** A Combat Patrol's Enhancement over its units, which nobody can change, beside the models of the one opened. */
export function PatrolForce({ units, enhancement }: { units: readonly ForceUnit[]; enhancement: ReactNode }) {
  const [open, setOpen] = useState<string | null>(null)
  const unit = units.find((each) => each.key === open)
  return (
    <RosterBody>
      <RosterUnits>
        <section>
          {/* Headed as the list's shelves are, without their count, since a patrol always has one. */}
          <h2 className="phone-bleed border-b border-parchment/60 bleed-px-0 pt-3 pb-1.5 font-display text-xl leading-tight font-bold text-bone max-sm:w-auto">
            Enhancement
          </h2>
          <div className="pb-1">{enhancement}</div>
        </section>
        <Section title="Units" count={units.length}>
          <div className="phone-bleed">
            {units.map((each) => (
              <UnitCard
                key={each.key}
                unit={{
                  entryId: each.key,
                  name: each.name,
                  modelCount: each.models,
                  wargear: [...each.wargear],
                  attachment: null,
                  enhancements: [],
                  upgrades: [],
                }}
                warlord={each.warlord}
                editable={false}
                selected={each.key === open}
                onSelect={() => setOpen(each.key)}
              />
            ))}
          </div>
        </Section>
      </RosterUnits>
      <Pane variant="loadout" threeColumn={false} open={unit !== undefined} title={unit?.name ?? 'Unit'} onClose={() => setOpen(null)}>
        {unit ? (
          <div className="px-3 pb-3 [--gutter:--spacing(3)]">
            {unit.kinds.map((kind) => (
              <Section key={kind.name} title={kind.name} count={kind.count}>
                <ul className="space-y-0.5 text-sm text-dim">
                  {kind.wargear.map((piece) => (
                    <li key={piece.name}>
                      {piece.count > 1 ? <span className="readout">{piece.count}x </span> : null}
                      {piece.name}
                    </li>
                  ))}
                </ul>
              </Section>
            ))}
          </div>
        ) : (
          <div className="flex h-full items-center justify-center p-6">
            <p className="max-w-52 text-center text-xs text-faint">Select a unit from the roster to see its loadout.</p>
          </div>
        )}
      </Pane>
    </RosterBody>
  )
}

export const ChosenEnhancement = ({ name }: { name: string | undefined }) => (
  <p className="py-1 text-sm font-semibold text-achieved">{name ?? 'None'}</p>
)
