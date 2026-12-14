import { useQuery } from '@tanstack/react-query'
import { Link, useRouterState } from '@tanstack/react-router'
import { Plus, Trash2, X } from 'lucide-react'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { cn } from '@/lib/utils'
import type { DeploymentPlacements } from '../../../../contracts/deploymentPlans'
import type { Point } from '../../../../contracts/terrain'
import { pointsLabel } from '../../../../core/battleFormat'
import { DialogBody } from '../../../components/Dialog'
import { DisclosureChevron } from '../../../components/DisclosureChevron'
import { useListFactions } from '../../../listFactions'
import { factionIndexQuery, meQuery, savedRosterSummariesQuery } from '../../../queries'
import { useMediaQuery } from '../../../useMediaQuery'
import { useRosterPages } from '../../rosters/rosterPages'
import { rosterTitle } from '../../rosters/RosterSummary'
import { autoPlace, baseOfKey, boardShift, type PlannedBase, whollyWithin } from './deploymentPlanner'
import { type PlannerUnit, useRosterBases } from './useRosterBases'

type Zone = { player: string; name: string; points: Point[] }
type Placed = DeploymentPlacements['units'][number]
type Selection = { pick: number; model: number }

const pressed = 'data-[pressed]:bg-bone/10 data-[pressed]:text-bone'
const sideFill = (player: string) => (player === 'defender' ? 'fill-side-b/70 stroke-side-b' : 'fill-side-a/70 stroke-side-a')
const sideDot = (player: string) => (player === 'defender' ? 'bg-side-b' : 'bg-side-a')
/** The board a layout without its own size is drawn on, in inches. */
const STRIKE_FORCE_BOARD = { width: 60, height: 44 }
const NO_FOOTPRINTS: Point[][] = []
const sideBorder = (player: string) => (player === 'defender' ? 'data-[pressed]:border-side-b' : 'data-[pressed]:border-side-a')
/** Tailwind's `lg`, where the planner's controls move into a panel beside the board. */
const WIDE = '(min-width: 64rem)'

/**
 * The layout dialog's planner: the player puts one of their saved rosters' units into a deployment zone, each model on
 * its base to scale, and drags them about. Nothing is saved; closing the dialog clears the board.
 *
 * On a wide screen the controls sit in a panel beside the board. On a phone the roster and side come first, then the
 * board, with the selected unit, a strip of the roster's units and the measurement menu just under it, so the board
 * stays near the top; the key and the full unit list follow.
 */
export function DeploymentPlanner({
  zones,
  boardSize = STRIKE_FORCE_BOARD,
  footprints = NO_FOOTPRINTS,
  board,
  measureRow,
  measureMenu,
  legend,
}: {
  zones: Zone[]
  boardSize?: { width: number; height: number }
  /** Terrain footprints, which auto-placement keeps units off where the zone has room. */
  footprints?: readonly (readonly Point[])[]
  board: (overlay: ReactNode) => ReactNode
  measureRow: ReactNode
  measureMenu: ReactNode
  legend: ReactNode
}) {
  const wide = useMediaQuery(WIDE)
  const [rosterId, setRosterId] = useState<string | null>(null)
  const [side, setSide] = useState(zones[0]!.player)
  const [stored, setPlaced] = useState<Placed[]>([])
  const [selected, setSelected] = useState<Selection | null>(null)
  const [dragOne, setDragOne] = useState(false)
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
    // Each model keeps clear of the base its stored key names, also while its unit's bases reload.
    const down = current.flatMap((other) => other.models.map((model) => ({ at: model, base: baseOfKey(model.base) })))
    const spots = autoPlace(unit.bases, zone.points, down, footprints)
    return [...current, { pick: unit.pick, models: spots.map((at, index) => ({ ...at, base: unit.bases![index]!.key })) }]
  }
  const place = (unit: PlannerUnit) => {
    setPlaced((current) =>
      placing(
        unit,
        current.filter((other) => other.pick !== unit.pick),
      ),
    )
    setSelected({ pick: unit.pick, model: 0 })
  }
  const remove = (unit: PlannerUnit) => {
    setPlaced((current) => current.filter((other) => other.pick !== unit.pick))
    if (selected?.pick === unit.pick) setSelected(null)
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
  const outsideNote = outside ? (
    <p className="text-xs text-discarded">
      {outside} {outside === 1 ? 'model is' : 'models are'} not wholly in {zone.name}
    </p>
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
  const showing = Boolean(selected && selectedUnit?.bases && selectedModels)

  const layer = (
    <PlannerLayer
      placed={placed}
      unitOf={unitOf}
      side={side}
      selected={selected}
      onPick={(pick, model) => {
        setSelected({ pick, model })
        const unit = placed.find((each) => each.pick === pick)
        return dragOne ? new Set([model]) : new Set(unit?.models.map((_, index) => index))
      }}
      onMove={move}
    />
  )
  const rosterSelect = (
    <RosterSelect
      value={rosterId}
      onChange={(id) => {
        setRosterId(id)
        clear()
      }}
    />
  )
  const changeSide = (next: string) => {
    setSide(next)
    clear()
  }
  const placeAllButton = (
    <Button
      variant="outline"
      size="sm"
      onClick={placeAll}
      // Until every unit's bases are in, Place all would skip the ones still loading.
      disabled={units.some((unit) => unit.bases === undefined) || !units.some((unit) => unit.bases?.length)}
    >
      Place all
    </Button>
  )
  const clearButton = (
    <Button variant="ghost" size="sm" onClick={clear} disabled={!placed.length}>
      Clear
    </Button>
  )
  const toPlace = units.filter((unit) => !isPlaced(unit.pick))
  const onBoard = units.filter((unit) => isPlaced(unit.pick))
  const unitGroup = (title: string, listed: PlannerUnit[], empty: string) => (
    <section className="space-y-1">
      <h4 className="eyebrow text-dim">
        {title} · {listed.length}
      </h4>
      {listed.length ? (
        <ul>
          {listed.map((unit) => (
            <UnitRow
              key={unit.pick}
              unit={unit}
              placed={isPlaced(unit.pick)}
              current={selected?.pick === unit.pick}
              onSelect={() => setSelected({ pick: unit.pick, model: 0 })}
              onToggle={() => (isPlaced(unit.pick) ? remove(unit) : place(unit))}
            />
          ))}
        </ul>
      ) : (
        <p className="py-1 text-xs text-dim">{empty}</p>
      )}
    </section>
  )
  const unitList = rosterId ? (
    <section className="space-y-3 border-t border-edge pt-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="rubric text-base">Units</h3>
        {wide ? (
          <div className="flex gap-1">
            {placeAllButton}
            {clearButton}
          </div>
        ) : null}
      </div>
      {roster.loading ? (
        <p className="py-2 text-sm text-dim">Loading the roster’s units…</p>
      ) : roster.failed ? (
        <p className="py-2 text-sm text-dim">This roster’s units could not be loaded. Try again shortly.</p>
      ) : !units.length ? (
        <p className="py-2 text-sm text-dim">This roster has no units to place.</p>
      ) : (
        <>
          {unitGroup('To place', toPlace, 'Every unit is on the board.')}
          {unitGroup('On the board', onBoard, 'Nothing placed yet.')}
        </>
      )}
    </section>
  ) : null

  if (wide)
    return (
      <DialogBody className="grid-cols-[minmax(0,1fr)_18rem] items-start">
        <div className="grid min-w-0 gap-4">
          {measureRow}
          <BoardZoom>{board(layer)}</BoardZoom>
          {legend}
        </div>
        {/* The panel scrolls on its own, so a long unit list never scrolls the board away. */}
        <aside className="sticky top-0 grid max-h-[calc(100dvh-13rem)] min-w-0 grid-cols-1 content-start gap-4 overflow-y-auto overscroll-contain border-l border-edge pl-4">
          <section className="space-y-2">
            <h3 className="rubric text-base">Deploy</h3>
            {rosterSelect}
            {zones.length > 1 ? (
              <ToggleGroup
                value={[side]}
                onValueChange={(value) => value[0] && changeSide(value[0])}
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
          <section className="space-y-2 border-t border-edge pt-3">
            <h3 className="rubric text-base">Selected</h3>
            {showing && selectedUnit && selected ? (
              <>
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-bone">{selectedUnit.name}</p>
                  <p className="text-xs text-dim">{modelText(selectedUnit, selected.model)}</p>
                  {outsideNote}
                </div>
                {dragToggle}
              </>
            ) : (
              <p className="text-sm text-dim">Place a unit, then tap one of its models to move it.</p>
            )}
          </section>
          {unitList}
        </aside>
      </DialogBody>
    )

  return (
    <DialogBody>
      {/* One grid child: the dialog body shrinks a row whose child clips its overflow, which would squash the board. */}
      <div className="grid min-w-0 gap-4">
        <div className="flex min-w-0 items-center gap-2">
          <div className="min-w-0 flex-1">{rosterSelect}</div>
          {rosterId && zones.length > 1 ? (
            <Select
              // The closed picker names only the side, which leaves the roster's name the room.
              items={zones.map((each) => ({ value: each.player, label: each.player.charAt(0).toUpperCase() + each.player.slice(1) }))}
              value={side}
              onValueChange={(next) => typeof next === 'string' && changeSide(next)}
            >
              <SelectTrigger aria-label="Deploy in" className="shrink-0">
                <span className={cn('size-2 shrink-0 rounded-full', sideDot(side))} aria-hidden />
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {zones.map((each) => (
                  <SelectItem key={each.player} value={each.player}>
                    {each.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}
        </div>
        <BoardZoom>{board(layer)}</BoardZoom>
        {showing && selectedUnit && selected ? (
          <div className="space-y-1">
            <div className="flex min-w-0 items-center gap-2 rounded-lg border border-edge bg-panel py-1 pr-1 pl-3">
              <p className="min-w-0 flex-1 truncate text-sm">
                <span className="font-semibold text-bone">{selectedUnit.name}</span>{' '}
                <span className="text-xs text-dim">· {baseText(selectedUnit.bases![selected.model]?.key ?? 'stand-in')}</span>
              </p>
              {dragToggle}
              <Button variant="ghost" size="icon-sm" aria-label="Deselect" onClick={() => setSelected(null)}>
                <X />
              </Button>
            </div>
            {outsideNote}
          </div>
        ) : null}
        {rosterId && units.length ? (
          // Swiped sideways: one press places a unit, or picks out one already down.
          <ul className="no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1" aria-label="Units to place or select">
            {units.map((unit) => {
              const down = isPlaced(unit.pick)
              return (
                <li key={unit.pick} className="shrink-0">
                  <Button
                    variant="outline"
                    size="sm"
                    aria-pressed={selected?.pick === unit.pick}
                    disabled={!down && !unit.bases?.length}
                    onClick={() => (down ? setSelected({ pick: unit.pick, model: 0 }) : place(unit))}
                    className={cn('max-w-44', selected?.pick === unit.pick && 'border-parchment/60 bg-parchment/12 text-parchment')}
                  >
                    {down ? <span className={cn('size-1.5 shrink-0 rounded-full', sideDot(side))} aria-label="On the board" /> : null}
                    <span className="truncate">{unit.name}</span>
                  </Button>
                </li>
              )
            })}
          </ul>
        ) : null}
        <div className="flex items-center gap-1">
          {measureMenu}
          {rosterId ? (
            <>
              <span className="flex-1" />
              {placeAllButton}
              {clearButton}
            </>
          ) : null}
        </div>
        <Collapsible className="border-t border-edge">
          <CollapsibleTrigger className="group flex w-full items-center gap-1 py-2 text-left text-sm text-dim hover:text-bone">
            <DisclosureChevron />
            Key
          </CollapsibleTrigger>
          <CollapsibleContent>
            <div className="grid gap-2 pb-2">{legend}</div>
          </CollapsibleContent>
        </Collapsible>
        {unitList}
      </div>
    </DialogBody>
  )
}

/** The player's saved rosters, newest first, each with its faction and points once the list is opened. */
function RosterSelect({ value, onChange }: { value: string | null; onChange: (id: string) => void }) {
  const me = useQuery(meQuery())
  const here = useRouterState({ select: (state) => state.location.href })
  const saved = useQuery({ ...savedRosterSummariesQuery(), enabled: Boolean(me.data) })
  // Pricing every saved list for its points, and naming its faction, waits until the player opens the list.
  const [opened, setOpened] = useState(false)
  const rosters = (saved.data ?? []).filter((roster) => !roster.archived).toSorted((one, two) => two.updatedAt - one.updatedAt)
  const pages = useRosterPages(
    rosters.map((roster) => roster.id),
    opened && rosters.length > 0,
  )
  const index = useQuery({ ...factionIndexQuery(), enabled: opened })
  const factions = useListFactions(
    index.data,
    rosters.map((roster) => roster.catalogueId),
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
  const title = (roster: (typeof rosters)[number]) =>
    rosterTitle(roster, factions.factionOf(roster.catalogueId), pages.byId.get(roster.id)?.label)
  const facts = (roster: (typeof rosters)[number]) => {
    const points = pages.byId.get(roster.id)?.points
    return [factions.factionOf(roster.catalogueId)?.displayName, typeof points === 'number' ? pointsLabel(points) : null]
      .filter(Boolean)
      .join(' · ')
  }
  return (
    <Select
      items={rosters.map((roster) => ({ value: roster.id, label: title(roster) }))}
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
            {/* The name gets the whole first line, so a long one isn't cut short by its faction and points. */}
            <span className="grid min-w-0">
              <span className="whitespace-normal">{title(roster)}</span>
              <span className="text-xs text-dim">{facts(roster) || '\u00a0'}</span>
            </span>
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

/** "Model 3 of 10 · 32mm" for the selected model of a unit. */
function modelText(unit: PlannerUnit, model: number) {
  const base = unit.bases?.[model]
  return `Model ${model + 1} of ${unit.bases?.length ?? 0}${base ? ` · ${baseText(base.key)}` : ''}`
}

/** The placed bases, drawn to scale in board inches; a press picks a model up and a drag moves it or its whole unit. */
function PlannerLayer({
  placed,
  unitOf,
  side,
  selected,
  onPick,
  onMove,
}: {
  placed: Placed[]
  unitOf: (pick: number) => PlannerUnit | undefined
  side: string
  selected: Selection | null
  /** Selects the model and says which of its unit's models a drag from it moves. */
  onPick: (pick: number, model: number) => Set<number>
  onMove: (pick: number, models: Set<number>, delta: Point) => void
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

const MAX_ZOOM = 6
type View = { scale: number; x: number; y: number }

/**
 * Pinch-zoom and pan for the planner's board: two fingers zoom about their midpoint and, once zoomed, one finger pans.
 * At full size one finger still scrolls the dialog, so the board never traps a phone's page. A trackpad pinch zooms too.
 */
function BoardZoom({ children }: { children: ReactNode }) {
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
    </div>
  )
}
