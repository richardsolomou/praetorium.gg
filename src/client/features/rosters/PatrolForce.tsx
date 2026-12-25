import { type ReactNode, useState } from 'react'
import type { Datasheet } from '../../../contracts/catalogue'
import type { SubmittedUnit } from '../../../core/battle'
import { type CombatPatrol, fieldedPatrolUnit, type PatrolUnit, patrolModels, patrolWargear } from '../../../core/combatPatrol'
import { countLabel } from '../../text'
import { BaseSizes } from './builder/BaseSizes'
import { baseNeeds } from './builder/baseNeeds'
import { profilesCarry } from './builder/loadoutModel'
import { Pane } from './builder/Pane'
import { Section } from './builder/Section'
import { UnitCard } from './builder/UnitCard'
import { PatrolDatasheet } from './PatrolDatasheet'
import { PatrolPrintSheets } from './PatrolPrintSheets'
import { EnhancementText, patrolDetachmentRules, PatrolRules } from './PatrolRules'
import { RosterBody, RosterUnits } from './RosterPresentation'

type Piece = { name: string; count: number }
/** A patrol's unit as its card and pane draw it, each kind of model with what one of them carries. */
export type ForceUnit = {
  key: string
  name: string
  models: number
  warlord: boolean
  wargear: readonly Piece[]
  kinds: readonly { name: string; count: number; wargear: readonly Piece[] }[]
  /** The patrol's own record of it, which holds its datasheet; absent once its book no longer has the patrol. */
  patrolUnit?: PatrolUnit
}

export const patrolForce = (patrol: CombatPatrol): ForceUnit[] =>
  patrol.units.map((unit) => ({
    key: unit.id,
    name: unit.name,
    models: patrolModels(unit),
    warlord: unit.warlord === true,
    wargear: patrolWargear(unit),
    kinds: unit.models,
    patrolUnit: unit,
  }))

/** The same force as a battle froze it, whose lines count each piece over all their models, with the datasheets of `patrol`. */
export const frozenForce = (units: readonly SubmittedUnit[], patrol: CombatPatrol | null | undefined): ForceUnit[] =>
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
    patrolUnit: fieldedPatrolUnit(patrol, unit),
  }))

/** The bases its models stand on, as any other unit's model count opens them; none where VS Data leaves one of them out. */
const basesOf = ({ models, patrolUnit }: ForceUnit) =>
  baseNeeds(
    patrolUnit?.models.map(({ name, baseSize }) => ({ models: [name], size: baseSize ?? null })),
    patrolUnit?.models.map(({ name, count }) => ({ name, count, holding: () => null })) ?? [],
    models,
  )

/** A Combat Patrol's Enhancement over its units, which nobody can change, and its rules, beside the models of the one opened. */
export function PatrolForce({
  catalogueId,
  units,
  patrol,
  enhancement,
}: {
  catalogueId: string
  units: readonly ForceUnit[]
  /** The patrol as its book has it now, whose rules are shown; absent once it no longer does. */
  patrol: CombatPatrol | null | undefined
  enhancement: ReactNode
}) {
  const [open, setOpen] = useState<string | null>(null)
  const unit = units.find((each) => each.key === open)
  const sheet = unit?.patrolUnit?.sheet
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
        {patrol ? <PatrolRules catalogueId={catalogueId} patrol={patrol} /> : null}
        <PatrolPrintSheets catalogueId={catalogueId} units={units} />
      </RosterUnits>
      <Pane
        variant="loadout"
        threeColumn={false}
        open={unit !== undefined}
        title={unit?.name ?? 'Unit'}
        actions={
          unit && sheet ? (
            <BaseSizes needs={basesOf(unit)} models={unit.models}>
              <span className="text-sm text-dim">{countLabel(unit.models, 'model')}</span>
            </BaseSizes>
          ) : undefined
        }
        onClose={() => setOpen(null)}
      >
        {unit && sheet ? (
          // Keyed so another unit's datasheet starts from the top.
          <PatrolDatasheet
            key={unit.key}
            catalogueId={catalogueId}
            sheet={sheet}
            detachmentRules={patrolDetachmentRules(patrol)}
            models={
              carriedApart(unit.kinds, sheet)
                ? unit.kinds.map((kind) => (
                    <div key={kind.name}>
                      <h3 className="eyebrow mb-1.5 flex items-baseline justify-between gap-2 text-bone">
                        <span className="min-w-0">{kind.name}</span>
                        <span className="readout normal-case text-dim">{kind.count}</span>
                      </h3>
                      <Pieces wargear={kind.wargear} />
                    </div>
                  ))
                : null
            }
          />
        ) : unit ? (
          <div className="px-3 pb-3 [--gutter:--spacing(3)]">
            {unit.kinds.map((kind) => (
              <Section key={kind.name} title={kind.name} count={kind.count}>
                <Pieces wargear={kind.wargear} />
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

/** Whether its weapons don't already say what each model carries: several kinds of model, or a piece with no stat line. */
const carriedApart = (kinds: ForceUnit['kinds'], sheet: Datasheet) =>
  kinds.length > 1 || kinds.some(({ wargear }) => wargear.some(({ name }) => !profilesCarry(sheet.profiles, name)))

const Pieces = ({ wargear }: { wargear: readonly Piece[] }) => (
  <ul className="space-y-0.5 text-sm text-dim">
    {wargear.map((piece) => (
      <li key={piece.name}>
        {piece.count > 1 ? <span className="readout">{piece.count}x </span> : null}
        {piece.name}
      </li>
    ))}
  </ul>
)

export const ChosenEnhancement = ({ catalogueId, name, rule }: { catalogueId: string; name: string | undefined; rule?: string }) => (
  <div className="py-1">
    <p className="text-sm font-semibold text-achieved">{name ?? 'None'}</p>
    <EnhancementText catalogueId={catalogueId} rule={rule} />
  </div>
)
