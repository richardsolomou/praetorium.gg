import { Check, Map as MapIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { joinedWith, type AttachedUnit } from '../../../../core/attachedUnits'
import { attachedUnitLabels, type SetupTick } from '../../../../core/battle'
import { formatList } from '../../../../core/text'
import type { BattleView } from '../../../../core/battleView'
import { Dialog } from '../../../components/Dialog'
import { SectionHeading } from '../../../components/SectionHeading'
import { type Army, NO_UNITS, type Side, sideName, unitless } from '../../../sides'
import { useDialogOverHistoryDialog } from '../../../useHistoryDialog'
import { START_HEADING } from '../../rosters/builder/StartParts'
import { ModelCount } from '../../rosters/builder/UnitCard'
import { BattleMapContent, useBattleMap } from '../MapCard'
import { SideDot } from '../PlayerName'
import { cn } from '@/lib/utils'
import { ArmyName, formationLabel, offPhone, SetupProgress, SetupSidePanel } from './chrome'
import { onTable, placesNext, unitsWith } from './deploySteps'
import { reserveUnitLabel, reserveUnits } from './reservesModel'
import { sideLabel, SideLabel } from './SideSwitch'
import { useMovedRow } from './useMovedRow'
import { UnitSheetButton } from './UnitSheetButton'
import { OUTLINE_TAG } from '../../../components/rosterSetup'

type Standing = AttachedUnit<Army['units'][number]>

/**
 * An attached unit is listed only for what every part of it carries, because Scouts asks that every model
 * in the unit has it.
 */
export function PrebattleUnits({ sides, shown, first }: { sides: Side[]; shown?: number; first?: number }) {
  return (
    <div className={`grid items-start gap-6 ${sides.length > 1 ? 'md:grid-cols-2' : ''}`}>
      {sides.map((side) => (
        <SetupSidePanel
          key={side.index}
          side={side}
          label={
            sides.length > 1 ? <SideLabel side={side} sides={sides} note={side.index === first ? 'Moves first' : undefined} /> : undefined
          }
          className={cn('space-y-3', offPhone(side, shown))}
        >
          {side.armies.map((army) => {
            const units = reserveUnits(army.units)
            const scouts = units.filter((unit) => onTable(unit) && unit.prebattleRules.includes('scouts'))
            return (
              <article key={army.playerId} className="space-y-2">
                <ArmyName army={army} multiple={side.armies.length > 1} />
                {scouts.length ? (
                  <section aria-label="Scouts">
                    <SectionHeading title="Scouts" count={scouts.length} className={START_HEADING} />
                    <UnitRows army={army} units={units} listed={scouts} />
                  </section>
                ) : (
                  <p className="text-xs text-dim">{unitless(army) ? NO_UNITS : 'No unit has a pre-battle move.'}</p>
                )}
              </article>
            )
          })}
        </SetupSidePanel>
      ))}
    </div>
  )
}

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
                key={`${army.playerId}:${unit.host.key}`}
                className="flex flex-wrap items-center justify-between gap-2 py-1 text-sm font-medium text-bone"
              >
                <span>
                  {name}
                  {unit.scoutsTransport?.whollyWithin === 'own-deployment-zone' ? (
                    <small className="block font-normal text-dim">Starts wholly within its deployment zone.</small>
                  ) : null}
                </span>
                <span className={`${OUTLINE_TAG} border-discarded/60 text-discarded`}>{formationLabel('scouts')}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  )
}

const MAP = 'map'

/** Either player ticks either army's units, and both see it. */
export function DeployUnits({
  view,
  sides,
  shown,
  onPlace,
}: {
  view: BattleView
  sides: Side[]
  shown?: number
  onPlace: (unit: NonNullable<SetupTick['unit']>, down: boolean) => void
}) {
  const { list, follow } = useMovedRow(view)
  const [, openOver] = useDialogOverHistoryDialog()
  const map = useBattleMap(view)
  const next = placesNext(view, sides)
  return (
    <div className="space-y-3">
      <div className="flex min-h-8 items-center justify-between gap-3 empty:hidden">
        {next ? (
          <p className="flex min-w-0 items-center gap-2 text-sm font-semibold text-bone">
            <SideDot side={next.index} />
            {sideLabel(next, sides)} places next
          </p>
        ) : null}
        {map ? (
          <Button variant="outline" size="sm" className="ml-auto" onClick={() => openOver(MAP)}>
            <MapIcon /> View map
          </Button>
        ) : null}
      </div>
      <div ref={list} className={`grid items-start gap-6 ${sides.length > 1 ? 'md:grid-cols-2' : ''}`}>
        {sides.map((side) => (
          <SetupSidePanel
            key={side.index}
            side={side}
            label={sides.length > 1 ? <SideLabel side={side} sides={sides} /> : undefined}
            className={cn('space-y-3', offPhone(side, shown))}
          >
            {side.armies.map((army) => (
              <DeployArmy
                key={army.playerId}
                army={army}
                multiple={side.armies.length > 1}
                onPlace={onPlace}
                follow={(unit) => follow(rowKey(army, unit), '[data-unit-tick]')}
              />
            ))}
          </SetupSidePanel>
        ))}
      </div>
      <MapOver map={map} />
    </div>
  )
}

function MapOver({ map }: { map: ReturnType<typeof useBattleMap> }) {
  const [value, , close] = useDialogOverHistoryDialog()
  return map && value === MAP ? (
    <Dialog history={false} open onOpenChange={(open) => (open ? undefined : close())}>
      <BattleMapContent {...map} />
    </Dialog>
  ) : null
}

const rowKey = (army: Army, unit: Standing) => `${army.playerId}:${unit.host.key}`

function DeployArmy({
  army,
  multiple,
  onPlace,
  follow,
}: {
  army: Army
  multiple: boolean
  onPlace: (unit: NonNullable<SetupTick['unit']>, down: boolean) => void
  follow: (unit: Standing) => void
}) {
  const units = reserveUnits(army.units)
  const standing = units.filter(onTable)
  const waiting = standing.filter((unit) => !unit.host.placed)
  const down = standing.filter((unit) => unit.host.placed)
  // A passenger is named on its transport's row, so only one whose transport is held back is missing too.
  const held = units.filter((unit) => !onTable(unit) && !standing.some(({ host }) => host.key === unit.host.embarkedIn))
  const place = (unit: Standing, placed: boolean) => onPlace({ playerId: army.playerId, key: unit.host.key }, placed)
  return (
    <article className="space-y-2">
      <div className="flex min-h-8 items-center justify-between gap-3">
        <ArmyName army={army} multiple={multiple} />
        {waiting.length ? (
          <Button
            variant="outline"
            size="sm"
            className="shrink-0"
            aria-label={`Mark all placed: ${army.roster?.name ?? army.playerName}`}
            onClick={() => {
              follow(waiting[0]!)
              waiting.forEach((unit) => place(unit, true))
            }}
          >
            Mark all placed
          </Button>
        ) : null}
      </div>
      {standing.length ? (
        <SetupProgress value={down.length} of={standing.length}>
          {down.length} of {standing.length} placed
        </SetupProgress>
      ) : (
        <p className="text-xs text-dim">{unitless(army) ? NO_UNITS : 'No unit starts on the table.'}</p>
      )}
      {[
        { title: 'To place', listed: waiting },
        { title: 'Placed', listed: down },
      ].map(({ title, listed }) =>
        listed.length ? (
          <section key={title} aria-label={title}>
            <SectionHeading title={title} count={listed.length} className={START_HEADING} />
            <UnitRows
              army={army}
              units={units}
              listed={listed}
              rule="infiltrators"
              isPlaced={(unit) => Boolean(unit.host.placed)}
              onToggle={(unit) => {
                // The next unit in the list takes the keyboard's place, so ticking down it never jumps to where the last one went.
                const at = listed.indexOf(unit)
                follow(listed[at + 1] ?? listed[at - 1] ?? unit)
                place(unit, !unit.host.placed)
              }}
            />
          </section>
        ) : null,
      )}
      {held.length ? (
        <p className="text-xs text-dim">Held back: {formatList(held.map((unit) => reserveUnitLabel(army.units, unit)))}</p>
      ) : null}
    </article>
  )
}

function UnitRows({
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
  /** Marked on the units that carry it. */
  rule?: 'infiltrators'
  isPlaced?: (unit: Standing) => boolean
  onToggle?: (unit: Standing) => void
}) {
  return listed.map((unit) => (
    <UnitRow
      key={unit.host.key}
      rowKey={rowKey(army, unit)}
      label={attachedUnitLabels(army.units, unit)}
      unit={unit}
      passengers={units.filter(({ host }) => host.embarkedIn === unit.host.key).map((passenger) => reserveUnitLabel(army.units, passenger))}
      rule={rule}
      placed={isPlaced?.(unit)}
      onToggle={onToggle && (() => onToggle(unit))}
      sheet={<UnitSheetButton army={army} unit={unit.host} />}
    />
  ))
}

function UnitRow({
  rowKey: key,
  label: { name, joined },
  unit,
  passengers,
  rule,
  placed,
  onToggle,
  sheet,
}: {
  rowKey: string
  label: ReturnType<typeof attachedUnitLabels>
  unit: Standing
  passengers: string[]
  /** Marked on the units that carry it. */
  rule?: 'infiltrators'
  placed?: boolean
  onToggle?: () => void
  sheet: ReactNode
}) {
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
          <span className="block wrap-break-word font-semibold">
            <span>{name}</span>
            <ModelCount models={unit.host.models} />
          </span>
          {joined.length ? <span className="block text-3xs text-dim">{joinedWith(joined)}</span> : null}
          {passengers.length ? <span className="block wrap-break-word text-3xs text-dim">Embarked: {formatList(passengers)}</span> : null}
        </span>
      </span>
      {rule && unit.prebattleRules.includes(rule) ? (
        <span className={`${OUTLINE_TAG} border-discarded/60 text-discarded`}>{formationLabel(rule)}</span>
      ) : null}
    </>
  )
  // Inside a `phone-bleed` side a row runs to the screen's edges, as wide as the side and both gutters, its contents where they were.
  const row =
    'flex min-w-0 flex-auto flex-wrap items-center justify-between gap-2 py-1.5 pr-1 pl-[calc(--spacing(1)+var(--phone-bleed,0px))] text-left'
  return (
    <div
      data-row-key={key}
      className="phone-bleed flex w-full items-center border-b border-edge pr-(--phone-bleed,0px) max-sm:w-[calc(100%+2*var(--phone-bleed))]"
    >
      {onToggle ? (
        <button
          type="button"
          data-unit-tick
          aria-pressed={placed}
          className={`${row} hover:bg-raised ${placed ? 'opacity-70' : ''}`}
          onClick={onToggle}
        >
          {body}
        </button>
      ) : (
        <div className={row}>{body}</div>
      )}
      {sheet}
    </div>
  )
}
