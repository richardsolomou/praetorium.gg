import { useQuery } from '@tanstack/react-query'
import { Link, useRouterState } from '@tanstack/react-router'
import { Plus, Trash2, X } from 'lucide-react'
import { posthog } from 'posthog-js'
import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { cn } from '@/lib/utils'
import type { DeploymentPlacements } from '../../../../contracts/deploymentPlans'
import type { Point, TerrainGeometry } from '../../../../contracts/terrain'
import { pointsLabel } from '../../../../core/battleFormat'
import { deploymentSight, type SightInput } from '../../../../core/deploymentSight'
import { DialogBody } from '../../../components/Dialog'
import { meQuery, savedRosterSummariesQuery } from '../../../queries'
import { useRosterPages } from '../../rosters/rosterPages'
import { rosterTitle } from '../../rosters/RosterSummary'
import { autoPlace, boardShift, type PlannedBase, sightAreas, whollyWithin } from './deploymentPlanner'
import { pointInPolygon, svgPoints } from './terrainGeometry'
import { type PlannerUnit, useRosterBases } from './useRosterBases'

type Zone = { player: string; name: string; points: Point[] }
type Placed = DeploymentPlacements['units'][number]
type Selection = { pick: number; model: number }

const pressed = 'data-[pressed]:bg-bone/10 data-[pressed]:text-bone'
const sideFill = (player: string) => (player === 'defender' ? 'fill-side-b/70 stroke-side-b' : 'fill-side-a/70 stroke-side-a')
/** The board a layout without its own size is drawn on, in inches. */
const STRIKE_FORCE_BOARD = { width: 60, height: 44 }
const sideBorder = (player: string) => (player === 'defender' ? 'data-[pressed]:border-side-b' : 'data-[pressed]:border-side-a')

/**
 * The layout dialog's planner: the player puts one of their saved rosters' units into a deployment zone, each model on
 * its base to scale, and drags them about, and can shade the ground a selected model can't see. Nothing is saved;
 * closing the dialog clears the board.
 */
export function DeploymentPlanner({
  zones,
  geometry,
  board,
  measureRow,
  legend,
}: {
  zones: Zone[]
  /** The layout's exact terrain, which sight needs; null where only a sketch of it is known. */
  geometry: TerrainGeometry | null
  board: (overlay: ReactNode) => ReactNode
  measureRow: ReactNode
  legend: ReactNode
}) {
  const boardSize = geometry?.board ?? STRIKE_FORCE_BOARD
  const [rosterId, setRosterId] = useState<string | null>(null)
  const [side, setSide] = useState(zones[0]!.player)
  const [stored, setPlaced] = useState<Placed[]>([])
  const [selected, setSelected] = useState<Selection | null>(null)
  const [dragOne, setDragOne] = useState(false)
  const [shade, setShade] = useState(false)
  // A drag keeps the shade where it was when the drag began (its viewer, or none when the drag picked another model);
  // it is worked out again once the drag ends.
  const [dragFrom, setDragFrom] = useState<{ viewer: SightInput['viewer'] | null } | null>(null)
  const [sight, setSight] = useState<{ selection: string; polygons: Point[][] } | null>(null)
  const areasFor = useMemo(() => (geometry ? sightAreas(geometry) : null), [geometry])
  const roster = useRosterBases(rosterId)
  const zone = zones.find((each) => each.player === side) ?? zones[0]!
  const units = roster.units ?? []
  const unitOf = (pick: number) => units.find((unit) => unit.pick === pick)
  // A roster edited elsewhere refetches with other bases; a unit whose models no longer match is hidden until placed again.
  // Edits write to `stored`, never this view, so a unit whose bases are only reloading keeps its spot.
  const placed = stored.filter((unit) => {
    const bases = unitOf(unit.pick)?.bases
    return bases?.length === unit.models.length && unit.models.every((model, index) => model.base === bases[index]!.key)
  })
  const isPlaced = (pick: number) => placed.some((unit) => unit.pick === pick)
  const clear = () => {
    setPlaced([])
    setSelected(null)
  }

  const placing = (unit: PlannerUnit, current: Placed[]): Placed[] => {
    if (!unit.bases?.length) return current
    const down = current.flatMap((other) =>
      other.models.map((model, index) => ({ at: model, base: unitOf(other.pick)?.bases?.[index] ?? unit.bases![0]! })),
    )
    const spots = autoPlace(unit.bases, zone.points, down)
    return [...current, { pick: unit.pick, models: spots.map((at, index) => ({ ...at, base: unit.bases![index]!.key })) }]
  }
  const toggle = (unit: PlannerUnit) => {
    if (isPlaced(unit.pick)) {
      setPlaced((current) => current.filter((other) => other.pick !== unit.pick))
      if (selected?.pick === unit.pick) setSelected(null)
    } else {
      setPlaced((current) =>
        placing(
          unit,
          current.filter((other) => other.pick !== unit.pick),
        ),
      )
      setSelected({ pick: unit.pick, model: 0 })
    }
  }
  const placeAll = () =>
    setPlaced((current) =>
      units
        .filter((unit) => !isPlaced(unit.pick) && unit.bases?.length)
        .reduce(
          (next, unit) =>
            placing(
              unit,
              next.filter((other) => other.pick !== unit.pick),
            ),
          current,
        ),
    )
  const move = (pick: number, models: Set<number>, delta: Point) =>
    setPlaced((current) =>
      current.map((unit) => {
        if (unit.pick !== pick) return unit
        const shift = boardShift(
          unit.models.filter((_, index) => models.has(index)),
          delta,
          boardSize,
        )
        return {
          ...unit,
          models: unit.models.map((model, index) => (models.has(index) ? { ...model, x: model.x + shift.x, y: model.y + shift.y } : model)),
        }
      }),
    )

  const selectedUnit = selected ? unitOf(selected.pick) : undefined
  const selectedModels = selected ? placed.find((unit) => unit.pick === selected.pick)?.models : undefined
  const outside =
    selectedUnit?.bases && selectedModels
      ? selectedModels.filter((model, index) => !whollyWithin(model, selectedUnit.bases![index]!, zone.points)).length
      : 0
  const selectedBase = selected ? selectedUnit?.bases?.[selected.model] : undefined
  const selectedAt = selected ? selectedModels?.[selected.model] : undefined
  const viewer: SightInput['viewer'] | null =
    selectedAt && selectedBase
      ? { centre: { x: selectedAt.x, y: selectedAt.y }, radius: { x: selectedBase.width / 2, y: selectedBase.depth / 2 } }
      : null
  const selection = selected ? `${selected.pick}:${selected.model}` : null
  const sightOf = shade ? (dragFrom ? dragFrom.viewer : viewer) : null
  // The effect keys on the numbers, not the viewer, which is a new object on every render.
  const [x, y] = [sightOf?.centre.x, sightOf?.centre.y]
  const [across, down] = [sightOf?.radius.x, sightOf?.radius.y]
  useEffect(() => {
    if (!areasFor || !selection || x === undefined || y === undefined || across === undefined || down === undefined) return
    const from = { centre: { x, y }, radius: { x: across, y: down } }
    // After the paint, so a drag's release draws before the sight it ends with is worked out, and outside render,
    // where a pointer move that comes first would throw the half-worked sight away and start it again.
    const timer = setTimeout(
      () => setSight({ selection, polygons: deploymentSight({ board: boardSize, areas: areasFor(from.centre), viewer: from }) }),
      0,
    )
    return () => clearTimeout(timer)
  }, [areasFor, selection, boardSize, x, y, across, down])
  // The selected model's last shade stays up while the next one is worked out.
  const shown = sightOf && sight?.selection === selection ? sight.polygons : null
  const sightSwitch =
    areasFor && viewer ? (
      <div className="flex items-center gap-2 text-sm text-bone">
        <Switch
          aria-label="Shade what it can’t see"
          checked={shade}
          onCheckedChange={(on) => {
            if (on)
              posthog.capture('visibility_map_shown', {
                units_placed: placed.length,
                in_terrain: geometry!.areas.some((area) => pointInPolygon(viewer.centre, area.points)),
              })
            // Off forgets the shade, so turning it on after a move never shows the old one.
            else setSight(null)
            setShade(on)
          }}
        />
        <span aria-hidden>Shade what it can’t see</span>
      </div>
    ) : null
  const facts =
    selected && selectedUnit?.bases && selectedModels ? (
      <SelectionFacts unit={selectedUnit} model={selected.model} outside={outside} zone={zone.name} />
    ) : null
  const dragToggle = (
    <ToggleGroup
      value={[dragOne ? 'model' : 'unit']}
      onValueChange={(value) => value[0] && setDragOne(value[0] === 'model')}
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

  const layer = (
    <>
      {shown ? <SightShade sight={shown} board={boardSize} /> : null}
      <PlannerLayer
        placed={placed}
        unitOf={unitOf}
        side={side}
        selected={selected}
        onPick={(pick, model) => {
          setSelected({ pick, model })
          setDragFrom({ viewer: selected?.pick === pick && selected.model === model ? viewer : null })
          const unit = placed.find((each) => each.pick === pick)
          return dragOne ? new Set([model]) : new Set(unit?.models.map((_, index) => index))
        }}
        onMove={move}
        onDrop={() => setDragFrom(null)}
      />
    </>
  )

  return (
    <DialogBody className="lg:grid-cols-[minmax(0,1fr)_18rem] lg:items-start">
      <div className="grid min-w-0 gap-4">
        {measureRow}
        <BoardZoom
          over={
            facts ? (
              <div className="absolute inset-x-2 bottom-2 flex flex-wrap items-start gap-3 rounded-lg border border-edge bg-panel/95 p-3 lg:hidden">
                <div className="min-w-[min(100%,14rem)] flex-1">{facts}</div>
                {sightSwitch}
                {dragToggle}
                <Button variant="ghost" size="icon-sm" aria-label="Deselect" onClick={() => setSelected(null)}>
                  <X />
                </Button>
              </div>
            ) : null
          }
        >
          {board(layer)}
        </BoardZoom>
        {legend}
        {shown ? (
          <p className="text-xs text-dim">
            Shaded ground is out of sight of every part of the selected model’s base. This is a planning aid, not a ruling: terrain
            footprints block sight, which enters a footprint but not through it, and heights, windows and the models’ own size are not
            drawn.
          </p>
        ) : null}
      </div>
      {/* On desktop the panel scrolls on its own, so a long unit list never scrolls the board away. */}
      <aside className="grid min-w-0 grid-cols-1 content-start gap-4 lg:sticky lg:top-0 lg:max-h-[calc(100dvh-13rem)] lg:overflow-y-auto lg:overscroll-contain lg:border-l lg:border-edge lg:pl-4">
        <section className="space-y-2">
          <h3 className="rubric text-base">Deploy</h3>
          <RosterSelect
            value={rosterId}
            onChange={(id) => {
              setRosterId(id)
              clear()
            }}
          />
          {zones.length > 1 ? (
            <ToggleGroup
              value={[side]}
              onValueChange={(value) => {
                if (!value[0]) return
                setSide(value[0])
                clear()
              }}
              variant="outline"
              size="sm"
              aria-label="Deploy in"
            >
              {zones.map((each) => (
                <ToggleGroupItem key={each.player} value={each.player} className={cn(pressed, sideBorder(each.player))}>
                  {each.name}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          ) : null}
        </section>
        <section className="hidden space-y-2 border-t border-edge pt-3 lg:block">
          <h3 className="rubric text-base">Selected</h3>
          {facts ?? <p className="text-sm text-dim">Place a unit, then tap one of its models to move it.</p>}
          {facts ? (
            <>
              {sightSwitch}
              {dragToggle}
            </>
          ) : null}
        </section>
        {rosterId ? (
          <section className="space-y-1 border-t border-edge pt-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="rubric text-base">Units</h3>
              <div className="flex gap-1">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={placeAll}
                  // Until every unit's bases are in, Place all would skip the ones still loading.
                  disabled={units.some((unit) => unit.bases === undefined) || !units.some((unit) => unit.bases?.length)}
                >
                  Place all
                </Button>
                <Button variant="ghost" size="sm" onClick={clear} disabled={!placed.length}>
                  Clear
                </Button>
              </div>
            </div>
            {roster.loading ? (
              <p className="py-2 text-sm text-dim">Loading the roster’s units…</p>
            ) : roster.failed ? (
              <p className="py-2 text-sm text-dim">This roster’s units could not be loaded. Try again shortly.</p>
            ) : !units.length ? (
              <p className="py-2 text-sm text-dim">This roster has no units to place.</p>
            ) : (
              <ul>
                {units.map((unit) => (
                  <UnitRow
                    key={unit.pick}
                    unit={unit}
                    placed={isPlaced(unit.pick)}
                    current={selected?.pick === unit.pick}
                    onSelect={() => setSelected({ pick: unit.pick, model: 0 })}
                    onToggle={() => toggle(unit)}
                  />
                ))}
              </ul>
            )}
          </section>
        ) : null}
      </aside>
    </DialogBody>
  )
}

/** The player's saved rosters, newest first, each with its points once priced. */
function RosterSelect({ value, onChange }: { value: string | null; onChange: (id: string) => void }) {
  const me = useQuery(meQuery())
  const here = useRouterState({ select: (state) => state.location.href })
  const saved = useQuery({ ...savedRosterSummariesQuery(), enabled: Boolean(me.data) })
  // Pricing every saved list for its points waits until the player opens the list.
  const [opened, setOpened] = useState(false)
  const rosters = (saved.data ?? []).filter((roster) => !roster.archived).toSorted((one, two) => two.updatedAt - one.updatedAt)
  const pages = useRosterPages(
    rosters.map((roster) => roster.id),
    opened && rosters.length > 0,
  )
  if (!me.isPending && !me.data)
    return (
      <p className="text-sm text-dim">
        <Link to="/sign-in" search={{ next: here }} className="text-info underline">
          Sign in
        </Link>{' '}
        to place one of your saved rosters.
      </p>
    )
  if (saved.isError && !saved.data)
    return (
      <p className="text-sm text-dim">
        Your saved rosters couldn’t be loaded.{' '}
        <button type="button" className="text-info underline" onClick={() => void saved.refetch()}>
          Try again
        </button>
      </p>
    )
  if (saved.data && !rosters.length)
    return (
      <p className="text-sm text-dim">
        No saved rosters yet.{' '}
        <Link to="/rosters" className="text-info underline">
          Build one
        </Link>{' '}
        to place it here.
      </p>
    )
  const label = (roster: (typeof rosters)[number]) => {
    const page = pages.byId.get(roster.id)
    const title = rosterTitle(roster, undefined, page?.label)
    return typeof page?.points === 'number' ? `${title} · ${pointsLabel(page.points)}` : title
  }
  return (
    <Select
      items={rosters.map((roster) => ({ value: roster.id, label: label(roster) }))}
      value={value}
      onValueChange={(next) => typeof next === 'string' && onChange(next)}
      onOpenChange={(open) => open && setOpened(true)}
    >
      <SelectTrigger aria-label="Roster" className="w-full min-w-0" disabled={!saved.data}>
        <SelectValue placeholder={saved.data ? 'Choose a roster' : 'Loading your rosters…'} />
      </SelectTrigger>
      <SelectContent>
        {rosters.map((roster) => (
          <SelectItem key={roster.id} value={roster.id}>
            {label(roster)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/** A base as a unit's row names it: "32mm", "60×35.5mm oval" or "32mm stand-in". */
function baseText(key: string) {
  if (key === 'stand-in') return '32mm stand-in'
  if (key.startsWith('o')) return `${key.slice(1).replace('x', '×')}mm oval`
  return `${key.slice(1)}mm`
}

/** "10 × 32mm", or "4 × 25mm · 1 × 60×35.5mm oval" for models on different bases. */
function basesText(bases: readonly PlannedBase[]) {
  const runs: { key: string; count: number }[] = []
  for (const base of bases) {
    const last = runs.at(-1)
    if (last?.key === base.key) last.count++
    else runs.push({ key: base.key, count: 1 })
  }
  return runs.map((run) => `${run.count} × ${baseText(run.key)}`).join(' · ')
}

function UnitRow({
  unit,
  placed,
  current,
  onSelect,
  onToggle,
}: {
  unit: PlannerUnit
  placed: boolean
  current: boolean
  onSelect: () => void
  onToggle: () => void
}) {
  const standIn = unit.bases?.some((base) => base.standIn)
  return (
    <li className={cn('flex items-center gap-2 border-b border-edge py-2', current && 'bg-raised')}>
      <button type="button" className="min-w-0 flex-1 px-1 text-left disabled:cursor-default" disabled={!placed} onClick={onSelect}>
        <span className={cn('block truncate text-sm', placed ? 'text-bone' : 'text-dim')} title={unit.name}>
          {unit.name}
        </span>
        <span className="block text-xs text-faint">
          {unit.failed
            ? 'Its bases couldn’t be loaded. Try again shortly.'
            : unit.bases === undefined
              ? 'Loading bases…'
              : unit.bases?.length
                ? basesText(unit.bases)
                : 'Its model count isn’t known, so it can’t be placed'}
          {standIn ? <span className="text-discarded"> · base size not known, drawn on a stand-in</span> : null}
        </span>
      </button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={placed ? `Take ${unit.name} off the board` : `Place ${unit.name}`}
        disabled={!placed && !unit.bases?.length}
        onClick={onToggle}
      >
        {placed ? <Trash2 /> : <Plus />}
      </Button>
    </li>
  )
}

function SelectionFacts({ unit, model, outside, zone }: { unit: PlannerUnit; model: number; outside: number; zone: string }) {
  const base = unit.bases![model]
  return (
    <div className="space-y-1">
      <p className="text-sm font-semibold text-bone">{unit.name}</p>
      <p className="text-xs text-dim">
        Model {model + 1} of {unit.bases!.length}
        {base ? ` · ${baseText(base.key)}` : ''}
      </p>
      {outside ? (
        <p className="text-xs text-discarded">
          {outside} {outside === 1 ? 'model is' : 'models are'} not wholly in {zone}
        </p>
      ) : null}
    </div>
  )
}

/** The placed bases, drawn to scale in board inches; a press picks a model up and a drag moves it or its whole unit. */
function PlannerLayer({
  placed,
  unitOf,
  side,
  selected,
  onPick,
  onMove,
  onDrop,
}: {
  placed: Placed[]
  unitOf: (pick: number) => PlannerUnit | undefined
  side: string
  selected: Selection | null
  /** Selects the model and says which of its unit's models a drag from it moves. */
  onPick: (pick: number, model: number) => Set<number>
  onMove: (pick: number, models: Set<number>, delta: Point) => void
  /** The drag that `onPick` began has ended. */
  onDrop: () => void
}) {
  const layer = useRef<SVGGElement>(null)
  const drag = useRef<{ pick: number; models: Set<number>; last: Point } | null>(null)
  const toBoard = (event: { clientX: number; clientY: number }) => {
    const matrix = layer.current?.getScreenCTM()
    if (!matrix) return { x: 0, y: 0 }
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
    return { x: point.x, y: point.y }
  }
  const end = () => {
    drag.current = null
    onDrop()
  }
  return (
    <g ref={layer}>
      {placed.flatMap((unit) =>
        unit.models.map((model, index) => {
          const base = unitOf(unit.pick)?.bases?.[index]
          if (!base) return null
          const inUnit = selected?.pick === unit.pick
          const strokeWidth = inUnit && selected.model === index ? 0.28 : inUnit ? 0.16 : 0.08
          return (
            <g
              // oxlint-disable-next-line react/no-array-index-key -- A unit's models never reorder: a model is its position in the unit.
              key={`${unit.pick}-${index}`}
              transform={`translate(${model.x} ${model.y})`}
              className="cursor-grab"
              style={{ touchAction: 'none' }}
              onPointerDown={(event) => {
                // The board's pan and pinch never take a press that lands on a base.
                event.stopPropagation()
                event.currentTarget.setPointerCapture(event.pointerId)
                drag.current = { pick: unit.pick, models: onPick(unit.pick, index), last: toBoard(event) }
              }}
              onPointerMove={(event) => {
                if (!drag.current) return
                const point = toBoard(event)
                onMove(drag.current.pick, drag.current.models, { x: point.x - drag.current.last.x, y: point.y - drag.current.last.y })
                drag.current.last = point
              }}
              onPointerUp={end}
              onPointerCancel={end}
            >
              <title>{`${unitOf(unit.pick)?.name} · model ${index + 1} · ${baseText(base.key)}`}</title>
              {/* A larger invisible target, so a small base can be picked up on a phone. */}
              <circle r={Math.max(base.width, base.depth) / 2 + 0.6} fill="transparent" />
              <ellipse
                rx={base.width / 2}
                ry={base.depth / 2}
                className={cn(sideFill(side), inUnit && 'stroke-parchment')}
                strokeWidth={strokeWidth}
              />
              {base.standIn ? <circle r=".18" className="fill-discarded" /> : null}
            </g>
          )
        }),
      )}
    </g>
  )
}

/** Darkens the board but for the ground the selected model sees: one polygon per point of its base that sight starts from. */
function SightShade({ sight, board }: { sight: Point[][]; board: { width: number; height: number } }) {
  const id = `planner-sight-${useId().replaceAll(':', '')}`
  return (
    <>
      <mask id={id} maskUnits="userSpaceOnUse" x="0" y="0" width={board.width} height={board.height}>
        <rect width={board.width} height={board.height} fill="white" />
        {sight.map((polygon, index) => (
          // oxlint-disable-next-line react/no-array-index-key -- Each polygon is one fixed point of the base, in order.
          <polygon key={index} points={svgPoints(polygon)} fill="black" />
        ))}
      </mask>
      <rect width={board.width} height={board.height} className="pointer-events-none fill-void" opacity=".72" mask={`url(#${id})`} />
    </>
  )
}

const MAX_ZOOM = 6
type View = { scale: number; x: number; y: number }

/**
 * Pinch-zoom and pan for the planner's board: two fingers zoom about their midpoint and, once zoomed, one finger pans.
 * At full size one finger still scrolls the dialog, so the board never traps a phone's page. A trackpad pinch zooms too.
 */
function BoardZoom({ children, over }: { children: ReactNode; /** Drawn over the board's foot, unzoomed. */ over: ReactNode }) {
  const frame = useRef<HTMLDivElement>(null)
  const [view, setView] = useState<View>({ scale: 1, x: 0, y: 0 })
  const pointers = useRef(new Map<number, Point>())
  const gesture = useRef<{ view: View; centre: Point; spread: number } | null>(null)

  const fit = (next: View): View => {
    const box = frame.current?.getBoundingClientRect()
    const scale = Math.min(MAX_ZOOM, Math.max(1, next.scale))
    if (!box || scale === 1) return { scale: 1, x: 0, y: 0 }
    const clamp = (offset: number, size: number) => Math.min(0, Math.max(size - size * scale, offset))
    return { scale, x: clamp(next.x, box.width), y: clamp(next.y, box.height) }
  }
  /** `from` zoomed by `ratio` about `anchor`, then moved by `shift`, all in the frame's pixels. */
  const zoomed = (from: View, ratio: number, anchor: Point, shift: Point = { x: 0, y: 0 }) => {
    const scale = Math.min(MAX_ZOOM, Math.max(1, from.scale * ratio))
    const applied = scale / from.scale
    return fit({ scale, x: anchor.x - (anchor.x - from.x) * applied + shift.x, y: anchor.y - (anchor.y - from.y) * applied + shift.y })
  }
  const local = (event: { clientX: number; clientY: number }) => {
    const box = frame.current!.getBoundingClientRect()
    return { x: event.clientX - box.left, y: event.clientY - box.top }
  }
  const startGesture = (current: View) => {
    const [one, two] = [...pointers.current.values()]
    gesture.current = one
      ? {
          view: current,
          centre: two ? { x: (one.x + two.x) / 2, y: (one.y + two.y) / 2 } : one,
          spread: two ? Math.hypot(one.x - two.x, one.y - two.y) : 0,
        }
      : null
  }

  useEffect(() => {
    const element = frame.current
    if (!element) return
    // A trackpad pinch arrives as a wheel with Ctrl held; it has to be a non-passive listener to keep the page still.
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return
      event.preventDefault()
      setView((current) => zoomed(current, Math.exp(-event.deltaY / 100), local(event)))
    }
    element.addEventListener('wheel', onWheel, { passive: false })
    return () => element.removeEventListener('wheel', onWheel)
  })

  return (
    <div
      ref={frame}
      className="relative overflow-hidden rounded-lg"
      style={{ touchAction: view.scale > 1 ? 'none' : 'pan-x pan-y' }}
      onPointerDown={(event) => {
        if (event.pointerType === 'mouse' && view.scale === 1) return
        event.currentTarget.setPointerCapture(event.pointerId)
        pointers.current.set(event.pointerId, local(event))
        startGesture(view)
      }}
      onPointerMove={(event) => {
        if (!pointers.current.has(event.pointerId) || !gesture.current) return
        pointers.current.set(event.pointerId, local(event))
        const [one, two] = [...pointers.current.values()]
        const start = gesture.current
        if (two) {
          const centre = { x: (one!.x + two.x) / 2, y: (one!.y + two.y) / 2 }
          const shift = { x: centre.x - start.centre.x, y: centre.y - start.centre.y }
          setView(zoomed(start.view, Math.hypot(one!.x - two.x, one!.y - two.y) / start.spread, start.centre, shift))
        } else if (start.view.scale > 1)
          setView(fit({ ...start.view, x: start.view.x + one!.x - start.centre.x, y: start.view.y + one!.y - start.centre.y }))
      }}
      onPointerUp={(event) => {
        pointers.current.delete(event.pointerId)
        startGesture(view)
      }}
      onPointerCancel={(event) => {
        pointers.current.delete(event.pointerId)
        startGesture(view)
      }}
    >
      <div style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`, transformOrigin: '0 0' }}>{children}</div>
      {/* Its controls take their own presses, never the board's pan. */}
      {over ? <div onPointerDown={(event) => event.stopPropagation()}>{over}</div> : null}
    </div>
  )
}
