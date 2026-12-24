import { Check } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { attachedUnitList, joinedWith, type AttachedUnit } from '../../../../core/attachedUnits'
import { canTransport, transportLabel } from '../../../../core/battle'
import { formatList } from '../../../../core/text'
import { FilterChip } from '../../../components/FilterChip'
import { type Army, NO_UNITS, type Side, sideName, unitless } from '../../../sides'
import { parseStored, useStoredValue, writeStoredValue } from '../../../storedValue'
import { shelvesOf } from '../../../unitGroups'
import { cn } from '@/lib/utils'
import { formationLabel, offPhone, SetupSidePanel } from './chrome'
import { onTable, placedId, placedSchema, unitsWith } from './deploySteps'
import { reserveUnitLabel } from './reservesModel'
import { OUTLINE_TAG } from '../../../components/rosterSetup'

type Rule = 'infiltrators' | 'scouts'

type Standing = AttachedUnit<Army['units'][number]>

/**
 * Every unit on the table with Scouts, side by side: a move made after both armies are down.
 *
 * An attached unit is one unit and is listed once, carrying only what every part of
 * it carries, because Scouts asks that every model in the unit has it.
 * Nothing is recorded: where a model stands is the board's business.
 */
export function PrebattleUnits({ sides, shown }: { sides: Side[]; shown?: number }) {
  return (
    <div className={`grid items-start gap-6 ${sides.length > 1 ? 'md:grid-cols-2' : ''}`}>
      {sides.map((side) => (
        <SetupSidePanel key={side.index} side={side} className={cn('space-y-3', offPhone(side, shown))}>
          {side.armies.map((army) => {
            const units = attachedUnitList(army.units)
            const standing = units.filter(onTable)
            const carrying = standing.filter((unit) => unit.prebattleRules.includes('scouts'))
            return (
              <ArmyUnits
                key={army.playerId}
                army={army}
                chip={unitless(army) ? '' : `${standing.length} on the table`}
                multiple={side.armies.length > 1}
              >
                {carrying.length ? (
                  <Shelves army={army} units={units} listed={carrying} rule="scouts" />
                ) : (
                  <p className="text-xs text-dim">{unitless(army) ? NO_UNITS : 'No unit has a pre-battle move.'}</p>
                )}
              </ArmyUnits>
            )
          })}
        </SetupSidePanel>
      ))}
    </div>
  )
}

/** The units that move once the first turn is settled, by side, asked with who takes it; nothing where no unit does. */
export function PrebattleMoves({ sides }: { sides: Side[] }) {
  const moving = sides.map((side) => ({ side, units: unitsWith([side], 'scouts') })).filter(({ units }) => units.length)
  if (!moving.length) return null
  return (
    <section data-prebattle-moves className="space-y-2 border-t border-edge pt-4">
      <h3 className="text-base font-semibold text-bone">Pre-battle moves</h3>
      <p className="text-sm text-dim">Move these before you start, beginning with whoever goes first.</p>
      {moving.map(({ side, units }) => (
        <div key={side.index}>
          <p className="text-xs text-dim">{side.isViewer ? 'Your side' : sideName(side)}</p>
          <ul>
            {units.map(({ army, unit, name }) => (
              <li
                key={placedId(army, unit)}
                className="flex flex-wrap items-center justify-between gap-2 py-1 text-sm font-medium text-bone"
              >
                {name}
                <span className={`${OUTLINE_TAG} border-discarded/60 text-discarded`}>{formationLabel('scouts')}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  )
}

type Shown = 'all' | 'waiting' | 'placed'

/**
 * Every unit starting on the table, ticked off as it is set up so the table can see what is
 * down and what is left while the sides alternate.
 *
 * The ticks stay on this device: setting up changes nothing the battle keeps, and the
 * models on the board are the record either side trusts.
 */
export function DeployUnits({
  sides,
  storageKey,
  onAllPlaced,
  shown: shownSide,
}: {
  sides: Side[]
  /** The side a phone shows, where a wide screen shows both. */
  shown?: number
  storageKey: string
  /** Told when the last unit goes down, and when one comes back up. */
  onAllPlaced: (placed: boolean) => void
}) {
  const placed = new Set(parseStored(placedSchema, useStoredValue(storageKey)))
  const [shown, setShown] = useState<Shown>('all')
  const toggle = (id: string) => {
    const next = new Set(placed)
    if (!next.delete(id)) next.add(id)
    writeStoredValue(storageKey, next.size ? JSON.stringify([...next]) : null)
    const all = sides.flatMap((side) =>
      side.armies.flatMap((army) =>
        attachedUnitList(army.units)
          .filter(onTable)
          .map((unit) => placedId(army, unit)),
      ),
    )
    const down = (ticks: ReadonlySet<string>) => all.every((unit) => ticks.has(unit))
    if (down(next) !== down(placed)) onAllPlaced(down(next))
  }
  const show = (choice: Exclude<Shown, 'all'>) => setShown(shown === choice ? 'all' : choice)

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-1.5">
        <span className="text-sm font-medium text-dim">Show only</span>
        <FilterChip label="To place" hint="Show only units not yet set up" pressed={shown === 'waiting'} onToggle={() => show('waiting')} />
        <FilterChip label="Placed" hint="Show only units already set up" pressed={shown === 'placed'} onToggle={() => show('placed')} />
      </div>
      <div className={`grid items-start gap-6 ${sides.length > 1 ? 'md:grid-cols-2' : ''}`}>
        {sides.map((side) => (
          <SetupSidePanel key={side.index} side={side} className={cn('space-y-3', offPhone(side, shownSide))}>
            {side.armies.map((army) => {
              const units = attachedUnitList(army.units)
              const standing = units.filter(onTable)
              const down = standing.filter((unit) => placed.has(placedId(army, unit)))
              const listed =
                shown === 'all' ? standing : standing.filter((unit) => placed.has(placedId(army, unit)) === (shown === 'placed'))
              return (
                <ArmyUnits
                  key={army.playerId}
                  army={army}
                  chip={unitless(army) ? '' : `${down.length} of ${standing.length} placed`}
                  multiple={side.armies.length > 1}
                >
                  {listed.length ? (
                    <Shelves
                      army={army}
                      units={units}
                      listed={listed}
                      rule="infiltrators"
                      isPlaced={(unit) => placed.has(placedId(army, unit))}
                      onToggle={(unit) => toggle(placedId(army, unit))}
                    />
                  ) : (
                    <p className="text-xs text-dim">
                      {unitless(army)
                        ? NO_UNITS
                        : !standing.length
                          ? 'No unit starts on the table.'
                          : shown === 'placed'
                            ? 'Nothing placed yet.'
                            : 'Every unit is placed.'}
                    </p>
                  )}
                </ArmyUnits>
              )
            })}
          </SetupSidePanel>
        ))}
      </div>
    </div>
  )
}

function ArmyUnits({ army, chip, multiple, children }: { army: Army; chip: string; multiple: boolean; children: ReactNode }) {
  return (
    <article className="space-y-2">
      {/* Inside a `phone-bleed` side its rules, and its units' below, run to the screen's edges, their text on the gutter. */}
      <div className="phone-bleed flex items-baseline justify-between gap-2 border-b border-edge bleed-px-0 pb-1">
        <span className="min-w-0">
          <span className="block break-words text-sm font-semibold">{army.roster?.name ?? 'No army chosen'}</span>
          {multiple ? <span className="block text-3xs text-dim">{army.playerName}</span> : null}
        </span>
        <span className="shrink-0 text-xs text-dim">{chip}</span>
      </div>
      {children}
    </article>
  )
}

function Shelves({
  army,
  units,
  listed,
  rule,
  isPlaced,
  onToggle,
}: {
  army: Army
  units: Standing[]
  listed: Standing[]
  rule: Rule
  isPlaced?: (unit: Standing) => boolean
  onToggle?: (unit: Standing) => void
}) {
  return shelvesOf(listed, (unit) => unit.host.group).map((shelf) => (
    <section key={shelf.id} className="space-y-1">
      <p className="text-sm font-medium text-dim">{shelf.plural}</p>
      {shelf.units.map((unit) => (
        <UnitRow
          key={unit.host.key}
          name={canTransport(unit.host) ? (transportLabel(army.units, unit.host.key) ?? unit.host.name) : unit.host.name}
          unit={unit}
          passengers={units.filter(({ host }) => host.embarkedIn === unit.host.key).map((passenger) => reserveUnitLabel(units, passenger))}
          rule={rule}
          placed={isPlaced?.(unit)}
          onToggle={onToggle && (() => onToggle(unit))}
        />
      ))}
    </section>
  ))
}

function UnitRow({
  name,
  unit,
  passengers,
  rule,
  placed,
  onToggle,
}: {
  name: string
  unit: Standing
  passengers: string[]
  rule: Rule
  placed?: boolean
  onToggle?: () => void
}) {
  const { joined } = unit
  const body = (
    <>
      <span className="flex min-w-0 items-center gap-2">
        {onToggle ? (
          <span
            aria-hidden
            className={`flex size-4 shrink-0 items-center justify-center rounded-sm border ${placed ? 'border-parchment bg-parchment text-parchment-ink' : 'border-runner'}`}
          >
            {placed ? <Check className="size-3" strokeWidth={3} /> : null}
          </span>
        ) : null}
        <span className="min-w-0">
          <span className="block wrap-break-word text-sm font-medium">{name}</span>
          {joined.length ? <span className="block text-3xs text-dim">{joinedWith(joined.map((character) => character.name))}</span> : null}
          {passengers.length ? <span className="block wrap-break-word text-3xs text-dim">Embarked: {formatList(passengers)}</span> : null}
        </span>
      </span>
      {unit.prebattleRules.includes(rule) ? (
        <span className={`${OUTLINE_TAG} border-discarded/60 text-discarded`}>{formationLabel(rule)}</span>
      ) : null}
    </>
  )
  // Inside a `phone-bleed` side a row runs to the screen's edges, as wide as the side and both gutters, its contents where they were.
  const row =
    'phone-bleed flex w-full flex-wrap items-center justify-between gap-2 border-b border-edge px-[calc(--spacing(1)+var(--phone-bleed,0px))] py-1.5 text-left max-sm:w-[calc(100%+2*var(--phone-bleed))]'
  return onToggle ? (
    <button type="button" aria-pressed={placed} className={`${row} hover:bg-raised ${placed ? 'opacity-70' : ''}`} onClick={onToggle}>
      {body}
    </button>
  ) : (
    <div className={row}>{body}</div>
  )
}
