/**
 * PROTOTYPE, throw away (richardsolomou/richardsolomou-hedge#166).
 * Three variants of a deployment planner on the mission reference layout dialog, switchable with `?variant=A|B|C`
 * on the matchup route (`&layout=A` opens that layout's dialog straight away). Rosters and bases are fake.
 */
import { useNavigate, useSearch } from '@tanstack/react-router'
import { ChevronLeft, ChevronRight, Eye, EyeOff, Plus, Trash2, X } from 'lucide-react'
import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { cn } from '@/lib/utils'
import { DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../../../components/Dialog'
import type { Point, TerrainGeometry } from '../../../../../contracts/terrain'
import { type MeasurementSource, TerrainBoard } from '../TerrainBoard'
import type { TerrainPiece, TerrainTemplate } from '../terrainGeometry'
import {
  autoPlace,
  type Base,
  baseLabel,
  baseSight,
  baseSize,
  formation,
  type PlacedModel,
  pointInZone,
  prototypeRosters,
  type PrototypeUnit,
  visibleShare,
} from './plannerPrototype'

const VARIANTS = [
  ['A', 'Side panel'],
  ['B', 'Measure / Plan tabs'],
  ['C', 'Army step, then board'],
] as const
type Variant = (typeof VARIANTS)[number][0]

const pressed = 'data-[pressed]:bg-bone/10 data-[pressed]:text-bone'
const selectClass = 'h-9 w-full min-w-0 rounded-lg border border-edge bg-sunken px-2 text-sm text-bone'

type Zone = { player: string; name: string; colour: string; points: Point[] }

export type PlannerProps = {
  title: string
  description: string
  layout: { name: string; pieces: TerrainPiece[]; geometry: TerrainGeometry | null; publisherUrl?: string }
  deployment?: {
    name: string
    zones: Zone[]
    attackerTerritory?: Point[] | null
    objectives: Point[]
  }
  templates: TerrainTemplate[]
  ariaLabel?: string
  show: MeasurementSource[]
  /** The dialog's existing "Measure to" row. */
  measureRow: ReactNode
  /** The dialog's existing legend and notes under the board. */
  legend: ReactNode
}

export function PlannerPrototype(props: PlannerProps) {
  const search = useSearch({ strict: false }) as { variant?: string }
  const navigate = useNavigate()
  const variant: Variant = VARIANTS.some(([key]) => key === search.variant) ? (search.variant as Variant) : 'A'
  const planner = usePlanner(props.layout.geometry, props.deployment?.zones ?? [])
  const go = (next: Variant) =>
    void navigate({ to: '.', search: ((previous: object) => ({ ...previous, variant: next })) as never, replace: true, resetScroll: false })
  const body =
    variant === 'A' ? (
      <VariantA {...props} planner={planner} />
    ) : variant === 'B' ? (
      <VariantB {...props} planner={planner} />
    ) : (
      <VariantC {...props} planner={planner} />
    )
  return (
    <DialogContent size="lg" fill>
      {import.meta.env.DEV ? <PrototypeSwitcher current={variant} onChange={go} /> : null}
      {body}
    </DialogContent>
  )
}

/* ---------------------------------------------------------------- state */

type Planner = ReturnType<typeof usePlanner>

function usePlanner(geometry: TerrainGeometry | null, zones: Zone[]) {
  const [rosterId, setRosterId] = useState(prototypeRosters[0]!.id)
  const [side, setSide] = useState(zones[0]?.player ?? 'attacker')
  const [placed, setPlaced] = useState<PlacedModel[]>([])
  const [selected, setSelected] = useState<{ unitId: string; modelId: string } | null>(null)
  const [sight, setSight] = useState(false)
  const [dragOne, setDragOne] = useState(false)
  const [dragging, setDragging] = useState(false)
  const roster = prototypeRosters.find((entry) => entry.id === rosterId)!
  const zone = zones.find((entry) => entry.player === side) ?? zones[0]
  const unitOf = (unitId: string) => roster.units.find((unit) => unit.id === unitId)
  const placedUnits = new Set(placed.map((model) => model.unitId))

  const place = (unit: PrototypeUnit, current = placed) => {
    const existing = current.map((model) => {
      const { width, depth } = baseSize(unitOf(model.unitId)!.base)
      return { position: model.position, radius: Math.max(width, depth) / 2 }
    })
    return [...current, ...(zone ? autoPlace(unit, zone.points, existing) : formation(unit, { x: 30, y: 22 }))]
  }

  const selectedUnit = selected ? unitOf(selected.unitId) : undefined
  const selectedModel = selected ? placed.find((model) => model.id === selected.modelId) : undefined
  const sightPolygons = useMemo(
    () => (sight && geometry && selectedModel && selectedUnit ? baseSight(selectedModel.position, selectedUnit.base, geometry) : []),
    [sight, geometry, selectedModel, selectedUnit],
  )
  const share = useMemo(
    () => (!dragging && geometry && sightPolygons.length ? visibleShare(sightPolygons, geometry.board) : null),
    [dragging, geometry, sightPolygons],
  )
  const outside =
    selectedUnit && zone
      ? placed.filter((model) => model.unitId === selectedUnit.id && !wholly(model, selectedUnit.base, zone.points)).length
      : 0

  return {
    roster,
    zone,
    zones,
    side,
    placed,
    placedUnits,
    selected,
    selectedUnit,
    selectedModel,
    sight,
    sightPolygons,
    share,
    outside,
    dragOne,
    dragging,
    unitOf,
    setDragging,
    setDragOne,
    setSight,
    chooseRoster(id: string) {
      setRosterId(id)
      setPlaced([])
      setSelected(null)
    },
    chooseSide(player: string) {
      setSide(player)
      setPlaced([])
      setSelected(null)
    },
    toggleUnit(unit: PrototypeUnit) {
      if (placedUnits.has(unit.id)) {
        setPlaced(placed.filter((model) => model.unitId !== unit.id))
        if (selected?.unitId === unit.id) setSelected(null)
      } else {
        const next = place(unit)
        setPlaced(next)
        setSelected({ unitId: unit.id, modelId: `${unit.id}-0` })
      }
    },
    placeAll() {
      let next: PlacedModel[] = placed
      for (const unit of roster.units) if (!placedUnits.has(unit.id)) next = place(unit, next)
      setPlaced(next)
    },
    clear() {
      setPlaced([])
      setSelected(null)
    },
    select(unitId: string, modelId?: string) {
      setSelected({ unitId, modelId: modelId ?? placed.find((model) => model.unitId === unitId)?.id ?? `${unitId}-0` })
    },
    deselect() {
      setSelected(null)
    },
    move(ids: Set<string>, delta: Point) {
      if (!geometry) return
      setPlaced((current) =>
        current.map((model) =>
          ids.has(model.id)
            ? {
                ...model,
                position: {
                  x: Math.min(geometry.board.width, Math.max(0, model.position.x + delta.x)),
                  y: Math.min(geometry.board.height, Math.max(0, model.position.y + delta.y)),
                },
              }
            : model,
        ),
      )
    },
  }
}

/** Approximate: the centre and the four extreme points of the base are inside the zone. */
function wholly(model: PlacedModel, base: Base, zone: Point[]) {
  const { width, depth } = baseSize(base)
  const { x, y } = model.position
  return [
    { x, y },
    { x: x - width / 2, y },
    { x: x + width / 2, y },
    { x, y: y - depth / 2 },
    { x, y: y + depth / 2 },
  ].every((point) => pointInZone(point, zone))
}

/* ---------------------------------------------------------------- board layer */

function PlannerLayer({ planner, board }: { planner: Planner; board: { width: number; height: number } }) {
  const maskId = `planner-sight-${useId().replaceAll(':', '')}`
  const layer = useRef<SVGGElement>(null)
  const drag = useRef<{ last: Point; ids: Set<string> } | null>(null)
  const toBoard = (event: { clientX: number; clientY: number }) => {
    const matrix = layer.current?.getScreenCTM()
    if (!matrix) return { x: 0, y: 0 }
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
    return { x: point.x, y: point.y }
  }
  const sideFill = planner.side === 'defender' ? 'fill-side-b/70 stroke-side-b' : 'fill-side-a/70 stroke-side-a'
  return (
    <g ref={layer}>
      {planner.sightPolygons.length ? (
        <>
          <mask id={maskId} maskUnits="userSpaceOnUse" x="0" y="0" width={board.width} height={board.height}>
            <rect width={board.width} height={board.height} fill="white" />
            {planner.sightPolygons.map((polygon, index) => (
              <polygon key={index} points={polygon.map((point) => `${point.x},${point.y}`).join(' ')} fill="black" />
            ))}
          </mask>
          <rect
            width={board.width}
            height={board.height}
            className="pointer-events-none fill-void"
            opacity=".72"
            mask={`url(#${maskId})`}
          />
        </>
      ) : null}
      {planner.placed.map((model) => {
        const unit = planner.unitOf(model.unitId)
        if (!unit) return null
        const { width, depth } = baseSize(unit.base)
        const inUnit = planner.selected?.unitId === model.unitId
        const isSelected = planner.selected?.modelId === model.id
        const shape = cn(sideFill, inUnit && 'stroke-parchment', 'cursor-grab')
        const strokeWidth = isSelected ? 0.28 : inUnit ? 0.16 : 0.08
        return (
          <g
            key={model.id}
            transform={`translate(${model.position.x} ${model.position.y})`}
            style={{ touchAction: 'none' }}
            onPointerDown={(event) => {
              event.stopPropagation()
              event.currentTarget.setPointerCapture(event.pointerId)
              planner.select(model.unitId, model.id)
              const ids = planner.dragOne
                ? new Set([model.id])
                : new Set(planner.placed.filter((other) => other.unitId === model.unitId).map((other) => other.id))
              drag.current = { last: toBoard(event), ids }
              planner.setDragging(true)
            }}
            onPointerMove={(event) => {
              if (!drag.current) return
              const point = toBoard(event)
              planner.move(drag.current.ids, { x: point.x - drag.current.last.x, y: point.y - drag.current.last.y })
              drag.current.last = point
            }}
            onPointerUp={() => {
              drag.current = null
              planner.setDragging(false)
            }}
            onPointerCancel={() => {
              drag.current = null
              planner.setDragging(false)
            }}
          >
            <title>{`${unit.name} · model ${model.index + 1} · ${baseLabel(unit.base)}`}</title>
            {/* A larger invisible target so small bases can be picked up on a phone. */}
            <circle r={Math.max(width, depth) / 2 + 0.6} fill="transparent" />
            {unit.base.shape === 'round' ? (
              <circle r={width / 2} className={shape} strokeWidth={strokeWidth} />
            ) : unit.base.shape === 'oval' ? (
              <ellipse rx={width / 2} ry={depth / 2} className={shape} strokeWidth={strokeWidth} />
            ) : (
              <rect x={-width / 2} y={-depth / 2} width={width} height={depth} rx=".25" className={shape} strokeWidth={strokeWidth} />
            )}
            {unit.baseGuessed ? <circle r=".18" className="fill-discarded" /> : null}
          </g>
        )
      })}
    </g>
  )
}

function PlannerBoard({ planner, className, ...props }: PlannerProps & { planner: Planner; className?: string }) {
  const board = props.layout.geometry?.board ?? { width: 60, height: 44 }
  // A grid row sizes a bare svg shorter than it draws, so the board keeps a wrapper as the dialog's own board does.
  return (
    <div>
      <TerrainBoard
        layout={props.layout}
        deployment={props.deployment}
        templates={props.templates}
        className={cn('mx-auto w-full', className)}
        detailed
        show={props.show}
        ariaLabel={props.ariaLabel}
        overlay={<PlannerLayer planner={planner} board={board} />}
      />
    </div>
  )
}

/* ---------------------------------------------------------------- shared controls */

function RosterSelect({ planner, label = true }: { planner: Planner; label?: boolean }) {
  return (
    <div className="min-w-0 text-xs text-dim">
      {label ? <span>Roster</span> : null}
      <Select
        items={prototypeRosters.map((roster) => ({ value: roster.id, label: roster.name }))}
        value={planner.roster.id}
        onValueChange={(value) => typeof value === 'string' && planner.chooseRoster(value)}
      >
        <SelectTrigger aria-label="Roster" className={cn(selectClass, label && 'mt-1')}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {prototypeRosters.map((roster) => (
            <SelectItem key={roster.id} value={roster.id}>
              {roster.name} · {roster.points} pts
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

function SideToggle({ planner }: { planner: Planner }) {
  if (planner.zones.length < 2) return null
  return (
    <ToggleGroup
      value={[planner.side]}
      onValueChange={(value) => value[0] && planner.chooseSide(value[0])}
      variant="outline"
      size="sm"
      aria-label="Deploy as"
    >
      {planner.zones.map((zone) => (
        <ToggleGroupItem
          key={zone.player}
          value={zone.player}
          className={cn(pressed, zone.player === 'defender' ? 'data-[pressed]:border-side-b' : 'data-[pressed]:border-side-a')}
        >
          {zone.name}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}

function UnitRow({ unit, planner }: { unit: PrototypeUnit; planner: Planner }) {
  const isPlaced = planner.placedUnits.has(unit.id)
  const current = planner.selected?.unitId === unit.id
  return (
    <li className={cn('flex items-center gap-2 border-b border-edge py-2', current && 'bg-raised')}>
      <button
        type="button"
        className="min-w-0 flex-1 px-1 text-left disabled:cursor-default"
        disabled={!isPlaced}
        onClick={() => planner.select(unit.id)}
      >
        <span className={cn('block truncate text-sm', isPlaced ? 'text-bone' : 'text-dim')}>{unit.name}</span>
        <span className="block text-xs text-faint">
          {unit.models} × {baseLabel(unit.base)}
          {unit.baseGuessed ? <span className="text-discarded"> · base not known, drawn as shown</span> : null}
        </span>
      </button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={isPlaced ? `Take ${unit.name} off the board` : `Place ${unit.name}`}
        onClick={() => planner.toggleUnit(unit)}
      >
        {isPlaced ? <Trash2 /> : <Plus />}
      </Button>
    </li>
  )
}

function SightSwitch({ planner }: { planner: Planner }) {
  return (
    <div className="flex items-center gap-2 text-sm text-bone">
      <Switch
        aria-label="Shade what it can't see"
        checked={planner.sight}
        onCheckedChange={planner.setSight}
        disabled={!planner.selectedModel}
      />
      <span aria-hidden>Shade what it can't see</span>
    </div>
  )
}

function DragToggle({ planner }: { planner: Planner }) {
  return (
    <ToggleGroup
      value={[planner.dragOne ? 'model' : 'unit']}
      onValueChange={(value) => value[0] && planner.setDragOne(value[0] === 'model')}
      variant="outline"
      size="sm"
      aria-label="Dragging moves"
    >
      <ToggleGroupItem value="unit" className={pressed}>
        Whole unit
      </ToggleGroupItem>
      <ToggleGroupItem value="model" className={pressed}>
        One model
      </ToggleGroupItem>
    </ToggleGroup>
  )
}

function SelectionFacts({ planner }: { planner: Planner }) {
  const unit = planner.selectedUnit
  if (!unit || !planner.selectedModel)
    return <p className="text-sm text-dim">Place a unit, then tap one of its models to move it or check its sight.</p>
  return (
    <div className="space-y-1">
      <p className="text-sm font-semibold text-bone">{unit.name}</p>
      <p className="text-xs text-dim">
        Model {planner.selectedModel.index + 1} of {unit.models} · {baseLabel(unit.base)}
      </p>
      {planner.outside ? (
        <p className="text-xs text-discarded">
          {planner.outside} {planner.outside === 1 ? 'model is' : 'models are'} not wholly in {planner.zone?.name ?? 'the zone'}
        </p>
      ) : null}
      {planner.sight ? (
        <p className="text-xs text-dim">
          Sees about <span className="figure text-bone">{planner.share === null ? '…' : `${Math.round(planner.share * 100)}%`}</span> of the
          battlefield
        </p>
      ) : null}
    </div>
  )
}

function SightNote() {
  return (
    <p className="flex items-start gap-2 text-xs text-dim">
      <Eye className="mt-0.5 size-3 shrink-0 text-bone" aria-hidden />
      <span>
        Planning aid, not a rules ruling: ruin footprints block sight, which enters a footprint but not through it. Heights, windows and
        model size are not drawn. Shaded ground is out of sight of any part of the chosen model's base.
      </span>
    </p>
  )
}

/* ---------------------------------------------------------------- variant A: side panel */

function VariantA({ planner, ...props }: PlannerProps & { planner: Planner }) {
  return (
    <>
      <DialogHeader>
        <DialogTitle>{props.title}</DialogTitle>
        <DialogDescription>{props.description}</DialogDescription>
      </DialogHeader>
      <DialogBody className="lg:grid-cols-[minmax(0,1fr)_18rem] lg:items-start">
        <div className="grid min-w-0 gap-4">
          {props.measureRow}
          <PlannerBoard {...props} planner={planner} className="lg:max-h-[calc(100dvh-14rem)]" />
          {props.legend}
        </div>
        <aside className="grid gap-4 lg:sticky lg:top-0 lg:border-l lg:border-edge lg:pl-4">
          <section className="space-y-2">
            <h3 className="rubric text-base">Deploy</h3>
            <RosterSelect planner={planner} />
            <SideToggle planner={planner} />
          </section>
          <section className="space-y-2 border-t border-edge pt-3">
            <h3 className="rubric text-base">Selected</h3>
            <SelectionFacts planner={planner} />
            {planner.selectedModel ? (
              <>
                <SightSwitch planner={planner} />
                <DragToggle planner={planner} />
              </>
            ) : null}
          </section>
          <section className="space-y-1 border-t border-edge pt-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="rubric text-base">Units</h3>
              <div className="flex gap-1">
                <Button variant="outline" size="sm" onClick={planner.placeAll}>
                  Place all
                </Button>
                <Button variant="ghost" size="sm" onClick={planner.clear} disabled={!planner.placed.length}>
                  Clear
                </Button>
              </div>
            </div>
            <ul>
              {planner.roster.units.map((unit) => (
                <UnitRow key={unit.id} unit={unit} planner={planner} />
              ))}
            </ul>
          </section>
          <SightNote />
        </aside>
      </DialogBody>
    </>
  )
}

/* ---------------------------------------------------------------- variant B: Measure / Plan tabs */

function VariantB({ planner, ...props }: PlannerProps & { planner: Planner }) {
  const [mode, setMode] = useState<'measure' | 'plan'>('plan')
  return (
    <>
      <DialogHeader className="space-y-3">
        <div>
          <DialogTitle>{props.title}</DialogTitle>
          <DialogDescription>{props.description}</DialogDescription>
        </div>
        <Tabs value={mode} onValueChange={(value) => setMode(value as 'measure' | 'plan')}>
          <TabsList aria-label="Board mode" className="h-11! w-full border border-edge bg-raised p-1 sm:w-auto">
            <TabsTrigger
              value="measure"
              className="flex-1 px-3 text-sm font-semibold data-active:bg-panel data-active:text-primary sm:flex-none"
            >
              Set up terrain
            </TabsTrigger>
            <TabsTrigger
              value="plan"
              className="flex-1 px-3 text-sm font-semibold data-active:bg-panel data-active:text-primary sm:flex-none"
            >
              Plan deployment
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </DialogHeader>
      <DialogBody>
        {mode === 'measure' ? (
          <>
            {props.measureRow}
            <PlannerBoard {...props} planner={planner} className="max-w-5xl" />
            {props.legend}
          </>
        ) : (
          <>
            <div className="flex flex-wrap items-end gap-2">
              <div className="w-full sm:w-64">
                <RosterSelect planner={planner} label={false} />
              </div>
              <SideToggle planner={planner} />
              <Button
                variant="outline"
                size="sm"
                aria-pressed={planner.sight}
                disabled={!planner.selectedModel}
                className={cn(planner.sight && 'border-parchment text-bone')}
                onClick={() => planner.setSight(!planner.sight)}
              >
                {planner.sight ? <Eye /> : <EyeOff />} Sight
              </Button>
              <Button variant="ghost" size="sm" onClick={planner.clear} disabled={!planner.placed.length}>
                Clear
              </Button>
            </div>
            <div className="relative">
              <PlannerBoard {...props} planner={planner} className="max-h-[calc(100dvh-20rem)]" />
              {planner.selectedModel ? (
                <div className="absolute inset-x-2 bottom-2 flex flex-wrap items-start gap-3 rounded-lg border border-edge bg-panel/95 p-3">
                  <div className="min-w-[min(100%,14rem)] flex-1">
                    <SelectionFacts planner={planner} />
                  </div>
                  <DragToggle planner={planner} />
                  <Button variant="ghost" size="icon-sm" aria-label="Deselect" onClick={planner.deselect}>
                    <X />
                  </Button>
                </div>
              ) : null}
            </div>
            <ul className="phone-bleed -mx-1 flex gap-2 overflow-x-auto pb-1" aria-label="Units">
              {planner.roster.units.map((unit) => {
                const isPlaced = planner.placedUnits.has(unit.id)
                return (
                  <li key={unit.id} className="shrink-0">
                    <button
                      type="button"
                      aria-pressed={isPlaced}
                      onClick={() =>
                        isPlaced && planner.selected?.unitId !== unit.id ? planner.select(unit.id) : planner.toggleUnit(unit)
                      }
                      className={cn(
                        'h-full rounded-md border px-2 py-1 text-left text-xs',
                        isPlaced ? 'border-runner bg-raised text-bone' : 'border-edge text-dim',
                        planner.selected?.unitId === unit.id && 'border-parchment',
                      )}
                    >
                      <span className="block font-medium">{unit.name}</span>
                      <span className="block text-faint">
                        {unit.models} × {baseLabel(unit.base)}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
            <p className="text-xs text-faint">Tap a unit to put it in your zone; tap it again while it's selected to take it off.</p>
            <SightNote />
          </>
        )}
      </DialogBody>
    </>
  )
}

/* ---------------------------------------------------------------- variant C: army step, then board */

function VariantC({ planner, ...props }: PlannerProps & { planner: Planner }) {
  const [step, setStep] = useState<'army' | 'board'>('board')
  return (
    <>
      <DialogHeader>
        <DialogTitle>{props.title}</DialogTitle>
        <DialogDescription>{props.description}</DialogDescription>
      </DialogHeader>
      <DialogBody>
        {step === 'army' ? (
          <div className="mx-auto grid w-full max-w-xl gap-4">
            <RosterSelect planner={planner} />
            <div className="space-y-1 text-xs text-dim">
              <span>Deploy as</span>
              <SideToggle planner={planner} />
            </div>
            <ul className="border-t border-edge">
              {planner.roster.units.map((unit) => (
                <UnitRow key={unit.id} unit={unit} planner={planner} />
              ))}
            </ul>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={planner.placeAll}>
                Place all
              </Button>
              <Button variant="ghost" size="sm" onClick={planner.clear} disabled={!planner.placed.length}>
                Clear
              </Button>
            </div>
          </div>
        ) : (
          <>
            {props.measureRow}
            <PlannerBoard {...props} planner={planner} className="max-h-[calc(100dvh-16rem)]" />
            {props.legend}
            <SightNote />
          </>
        )}
      </DialogBody>
      <DialogFooter className="flex-row flex-wrap items-center gap-3 border-t border-edge bg-sunken px-4 py-3">
        {step === 'army' ? (
          <>
            <span className="flex-1 text-sm text-dim">
              {planner.placedUnits.size} of {planner.roster.units.length} units on the board
            </span>
            <Button onClick={() => setStep('board')}>Show the board</Button>
          </>
        ) : (
          <>
            <div className="min-w-0 flex-1">
              {planner.selectedModel ? (
                <SelectionFacts planner={planner} />
              ) : (
                <span className="text-sm text-dim">
                  {planner.roster.name} · {planner.placedUnits.size} of {planner.roster.units.length} units placed
                </span>
              )}
            </div>
            {planner.selectedModel ? (
              <>
                <SightSwitch planner={planner} />
                <DragToggle planner={planner} />
              </>
            ) : null}
            <Button variant="outline" onClick={() => setStep('army')}>
              Choose units
            </Button>
          </>
        )}
      </DialogFooter>
    </>
  )
}

/* ---------------------------------------------------------------- switcher */

function PrototypeSwitcher({ current, onChange }: { current: Variant; onChange: (variant: Variant) => void }) {
  const index = VARIANTS.findIndex(([key]) => key === current)
  const step = (by: number) => onChange(VARIANTS[(index + by + VARIANTS.length) % VARIANTS.length]![0])
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (target?.closest('input, textarea, [contenteditable]')) return
      if (event.key === 'ArrowLeft') step(-1)
      if (event.key === 'ArrowRight') step(1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  return (
    <div className="mx-auto mt-2 flex w-fit shrink-0 items-center gap-1 rounded-full bg-white px-1 py-1 text-sm font-semibold text-black shadow-lg">
      <button type="button" aria-label="Previous variant" className="rounded-full p-1 hover:bg-black/10" onClick={() => step(-1)}>
        <ChevronLeft className="size-4" />
      </button>
      <span className="px-1 whitespace-nowrap">
        Prototype {current} · {VARIANTS[index]![1]}
      </span>
      <button type="button" aria-label="Next variant" className="rounded-full p-1 hover:bg-black/10" onClick={() => step(1)}>
        <ChevronRight className="size-4" />
      </button>
    </div>
  )
}
