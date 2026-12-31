import { Ellipsis, Plus, Trash2, TriangleAlert, X } from 'lucide-react'
import { posthog } from 'posthog-js'
import {
  type Dispatch,
  memo,
  type ReactNode,
  type RefObject,
  type SetStateAction,
  useEffect,
  useEffectEvent,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Switch } from '@/components/ui/switch'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import type { DeploymentPlacements } from '../../../../contracts/deploymentPlans'
import type { Point, TerrainGeometry } from '../../../../contracts/terrain'
import type { SightInput } from '../../../../core/deploymentSight'
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle } from '../../../components/Dialog'
import { FillBar } from '../../../components/FillBar'
import { DisclosureChevron } from '../../../components/DisclosureChevron'
import { usePressTooltip } from '../../../components/HoverTooltip'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../../components/Select'
import { autoPlace, baseOfKey, boardShift, clashes, layoutWalls, type PlannedBase, type Wall, whollyWithin } from './deploymentPlanModel'
import type { SightAnswer, SightRequest } from './sight.worker'
import SightWorker from './sightWorker'
import { undoToast } from '../../rosters/builder/offerUndo'
import { deploymentNeedsFlip, pointInPolygon, svgPoints } from './terrainGeometry'
import { groupComplete as isGroupComplete, type PlannerGroup, plannerGroups } from './deploymentPlans'
import type { PlannerUnit } from './useRosterBases'

type Zone = { player: string; name: string; points: Point[] }
type Placed = DeploymentPlacements['units'][number]
type Selection = { pick: number; model: number }
/** Models a drag moves: which of each pick's models, by their place in it. */
type Moving = readonly { pick: number; models: ReadonlySet<number> }[]
/** One layout's plan: the zone the roster deploys in and where each placed unit's models stand. */
export type DeploymentPlan = DeploymentPlacements & { side: string }

const pressed = 'data-[pressed]:bg-bone/10 data-[pressed]:text-bone'
const sideFill = (player: string) => (player === 'defender' ? 'fill-side-b/70 stroke-side-b' : 'fill-side-a/70 stroke-side-a')
const sideDot = (player: string) => (player === 'defender' ? 'bg-side-b' : 'bg-side-a')
/** The board a layout without its own size is drawn on, in inches. */
const STRIKE_FORCE_BOARD = { width: 60, height: 44 }
const NO_FOOTPRINTS: Point[][] = []
const NO_WALLS: Wall[] = []
const NO_UNITS: readonly PlannerUnit[] = []

export type PlannerHeader = (parts?: { detail: { short: string; full: string }; action: ReactNode }) => ReactNode

/** The plan lives with its parent, which keeps it per layout. */
export function DeploymentPlanner({
  zones,
  boardSize = STRIKE_FORCE_BOARD,
  footprints = NO_FOOTPRINTS,
  geometry = null,
  board,
  measureRow,
  legend,
  header,
  units: roster,
  starts,
  failed,
  plan,
  planId,
  onPlan,
  onReserves,
  planNote,
  onOptionsClosed,
  renderSavedPlans,
}: {
  zones: Zone[]
  boardSize?: { width: number; height: number }
  /** Terrain footprints, which auto-placement keeps units off where the zone has room. */
  footprints?: readonly (readonly Point[])[]
  /** The layout's exact terrain, which sight needs; null where only a sketch of it is known. */
  geometry?: TerrainGeometry | null
  /** `fit` draws it as large as its box allows rather than as wide. */
  board: (overlay: ReactNode, fit?: boolean) => ReactNode
  measureRow: ReactNode
  legend: ReactNode
  /**
   * The dialog's header, given where there is no room for the controls beside the board: the board then fills the dialog, with one row
   * under it and the rest of the controls behind a button.
   */
  header?: PlannerHeader
  /** The roster's units, undefined until its price is in. */
  units: readonly PlannerUnit[] | undefined
  /** Where each unit planned to start off the board does, by pick; an attached unit's members all have one. */
  starts: ReadonlyMap<number, string>
  failed: boolean
  plan: DeploymentPlan
  /** Which plan the board is, as its placements alone don't say when another is opened. */
  planId: string
  onPlan: Dispatch<SetStateAction<DeploymentPlan>>
  /** Opens the plan of what starts off the board, for a player who can change it. */
  onReserves?: () => void
  /** Given the placements the board shows, and what to call once one is opened. */
  /** Says what is wrong with the plan on the board, where the saved plans that would say it are out of sight. */
  planNote?: ReactNode
  /** Called as the options are left, the saved plans among them, before anything pressed there acts. */
  onOptionsClosed?: () => void
  renderSavedPlans?: (placed: readonly Placed[], opened?: () => void) => ReactNode
}) {
  const [selected, setSelected] = useState<Selection | null>(null)
  const [dragOne, setDragOne] = useState(false)
  const [shade, setShade] = useState(false)
  const [options, showOptions] = useState(false)
  const setOptions = (open: boolean) => {
    // Wide screens have no options to leave, though picking a unit in their list ends here too.
    if (!open && options) onOptionsClosed?.()
    showOptions(open)
  }
  const onMap = Boolean(header)
  const leaveMap = useEffectEvent(() => onOptionsClosed?.())
  // Widening the window takes the options away without closing them.
  useEffect(() => (onMap ? () => leaveMap() : undefined), [onMap])
  const [dragged, setDragged] = useState(false)
  const showHeld = useRef(false)
  const layerRef = useRef<SVGGElement>(null)
  const beforeDrag = useRef<{ placed: Placed[]; selected: Selection | null }>({ placed: [], selected: null })
  const walls = useMemo(() => (geometry ? layoutWalls(geometry) : NO_WALLS), [geometry])
  const side = zones.some((each) => each.player === plan.side) ? plan.side : zones[0]!.player
  const stored = plan.units
  const setPlaced = (next: (current: Placed[]) => Placed[]) => onPlan((current) => ({ ...current, units: next(current.units) }))
  const zone = zones.find((each) => each.player === side) ?? zones[0]!
  const units = roster ?? NO_UNITS
  const unitOf = (pick: number) => units.find((unit) => unit.pick === pick)
  // An attached unit deploys and moves with the unit it joins, so the planner handles them as one.
  const allGroups = useMemo(() => plannerGroups(units), [units])
  const groups = allGroups.filter((group) => !starts.has(group.pick))
  // The number that finds a unit's bases on the board from its row, by its place in the roster so placing others never changes it.
  const numberOf = (group: PlannerGroup) => allGroups.findIndex((each) => each.pick === group.pick) + 1
  const undeployed = allGroups.filter((group) => starts.has(group.pick))
  const groupOf = (pick: number) => groups.find((group) => group.members.some((member) => member.pick === pick))
  const fits = (unit: Placed) => {
    const bases = unitOf(unit.pick)?.bases
    return bases?.length === unit.models.length && unit.models.every((model, index) => model.base === bases[index]!.key)
  }
  // A unit whose bases are only reloading keeps its spot unseen until they're in, and still takes its room.
  const reloading = (unit: Placed) => {
    const found = unitOf(unit.pick)
    return !roster || (found !== undefined && found.bases === undefined)
  }
  // One whose read failed keeps its spot for when a read answers, but takes no room: nothing says it still fits there.
  const pending = (unit: Placed) => reloading(unit) || Boolean(unitOf(unit.pick)?.failed)
  const placed = stored.filter((unit) => fits(unit) && !starts.has(unit.pick))
  // An edit to the roster reprices it, so a unit whose models no longer match, or that left it, leaves the plan and never takes
  // room from auto-placement unseen. So does one now planned to start off the board, judged only on a priced roster, as `starts` can
  // still describe the list before the edit until then.
  const leaves = (unit: Placed) => (roster !== undefined && starts.has(unit.pick)) || (!fits(unit) && !pending(unit))
  const unseen = stored.some(leaves)
  useEffect(() => {
    if (unseen) setPlaced((current) => current.filter((unit) => !leaves(unit)))
  })
  const isPlaced = (pick: number) => placed.some((unit) => unit.pick === pick)
  const groupComplete = (group: PlannerGroup) => isGroupComplete(group, isPlaced)
  const withoutGroup = (current: Placed[], group: PlannerGroup) =>
    current.filter((other) => !group.members.some((member) => member.pick === other.pick))
  // A list names a group; selecting it selects the first of its models on the board.
  const selectGroup = (group: PlannerGroup) =>
    setSelected({ pick: (group.members.find((member) => isPlaced(member.pick)) ?? group).pick, model: 0 })
  const undoId = useId()
  const shownPlan = useRef(planId)
  // What was cleared belongs to the plan it was cleared from: put back on another, it could be saved over that one.
  useEffect(() => {
    shownPlan.current = planId
    return () => void toast.dismiss(undoId)
  }, [undoId, planId])
  /** For what throws away places the player chose one by one. */
  const undoable = (message: string) => {
    if (stored.length) undoToast(undoId, message, `Undo: ${message}`, () => shownPlan.current === planId && onPlan(plan))
  }
  const clear = () => {
    undoable('Board cleared')
    setPlaced(() => [])
    setSelected(null)
  }

  const placing = (group: PlannerGroup, before: Placed[]): Placed[] => {
    // Members already down stay where they are; a member's placement that no longer fits is replaced.
    const inGroup = (pick: number) => group.members.some((member) => member.pick === pick)
    const current = before.filter((other) => !inGroup(other.pick) || fits(other) || pending(other))
    const members = group.members.filter((member) => member.bases?.length && !current.some((other) => other.pick === member.pick))
    if (!members.length) return current
    // Each model keeps clear of the base its stored key names, also while its unit's bases reload.
    const down = current
      .filter((other) => fits(other) || reloading(other))
      .flatMap((other) => other.models.map((model) => ({ at: model, base: baseOfKey(model.base) })))
    // The group's models go down together, each pick's models then stored under it.
    const spots = autoPlace(
      members.flatMap((member) => member.bases!),
      zone.points,
      down,
      footprints,
    )
    let next = 0
    return [
      ...current,
      ...members.map((member) => ({ pick: member.pick, models: member.bases!.map((base) => ({ ...spots[next++]!, base: base.key })) })),
    ]
  }
  const place = (group: PlannerGroup) => {
    setPlaced((current) => placing(group, current))
    setSelected({ pick: (group.members.find((member) => member.bases?.length) ?? group).pick, model: 0 })
  }
  const remove = (group: PlannerGroup) => {
    undoable(`${group.name} taken off`)
    setPlaced((current) => withoutGroup(current, group))
    if (selected && groupOf(selected.pick) === group) setSelected(null)
  }
  const placeAll = () =>
    setPlaced((current) =>
      groups.filter((group) => !groupComplete(group) && group.bases?.length).reduce((next, group) => placing(group, next), current),
    )
  const move = (moving: Moving, delta: Point) =>
    setPlaced((current) => {
      const movingOf = (pick: number) => moving.find((each) => each.pick === pick)?.models
      const models = current.flatMap((unit) => unit.models.filter((_, index) => movingOf(unit.pick)?.has(index)))
      if (!models.length) return current
      // One shift for every model, so a group keeps its shape against the board's edge.
      const shift = boardShift(models, delta, boardSize)
      return current.map((unit) => {
        const moved = movingOf(unit.pick)
        if (!moved) return unit
        return {
          ...unit,
          models: unit.models.map((model, index) => (moved.has(index) ? { ...model, x: model.x + shift.x, y: model.y + shift.y } : model)),
        }
      })
    })
  // A model may cross anything on its way, as a model being set up may; only where it ends up is marked.
  const clashing = clashes(
    placed.flatMap((unit) => unit.models.map((model, index) => ({ key: `${unit.pick}-${index}`, at: model, base: baseOfKey(model.base) }))),
    walls,
  )

  const selectedUnit = selected ? unitOf(selected.pick) : undefined
  const selectedGroup = selected ? groupOf(selected.pick) : undefined
  const selectedModels = selected ? placed.find((unit) => unit.pick === selected.pick)?.models : undefined
  // Every model of the selected group on the board, with its base, which the notes and the whole-unit shade count.
  const groupModels = (selectedGroup?.members ?? []).flatMap((member) => {
    const down = placed.find((unit) => unit.pick === member.pick)
    return down && member.bases
      ? down.models.map((model, index) => ({ model, base: member.bases![index]!, key: `${member.pick}-${index}` }))
      : []
  })
  const outside = groupModels.filter(({ model, base }) => !whollyWithin(model, base, zone.points)).length
  const overlaps = groupModels.filter(({ key }) => clashing.has(key)).length
  // The selected model's place among its group's models, which the toolbar counts it by.
  const groupIndex =
    selected && selectedGroup
      ? selectedGroup.members
          .slice(
            0,
            selectedGroup.members.findIndex((member) => member.pick === selected.pick),
          )
          .reduce((count, member) => count + (member.bases?.length ?? 0), selected.model)
      : 0
  const misplaced = <MisplacedIcon outside={outside} overlaps={overlaps} zone={zone.name} />
  const selectedBase = selected ? selectedUnit?.bases?.[selected.model] : undefined
  const selectedAt = selected ? selectedModels?.[selected.model] : undefined
  const viewer = selectedAt && selectedBase ? viewerOf(selectedAt, selectedBase) : null
  // While dragging moves the whole unit, the shade is what no model of the unit sees; while it moves one model, what
  // that model sees.
  const viewers: SightInput['viewer'][] | null =
    viewer && dragOne ? [viewer] : groupModels.length ? groupModels.map(({ model, base }) => viewerOf(model, base)) : null
  const selection = selected ? (dragOne ? `${selected.pick}:${selected.model}` : `${selectedGroup?.pick ?? selected.pick}`) : null
  // Picking a model up selects it, so a drag that picks up another unit moves the shade to what is being placed.
  const sightOf = shade && geometry && viewer ? viewers : null
  const sightSwitch =
    geometry && viewer ? (
      <div className="flex items-center gap-2 text-sm text-bone">
        <Switch
          aria-label="Shade what it can’t see"
          checked={shade}
          onCheckedChange={(on) => {
            if (on)
              posthog.capture('visibility_map_shown', {
                units_placed: placed.length,
                in_terrain: geometry.areas.some((area) => pointInPolygon(viewer.centre, area.points)),
              })
            setShade(on)
          }}
        />
        <span aria-hidden className="whitespace-nowrap">
          Shade what it can’t see
        </span>
      </div>
    ) : null
  // Shown while the shade is on, not once it is worked out: a note that came and went would scroll a player at the board's foot
  // up the dialog.
  const sightNote = sightOf ? <SightNote dragOne={dragOne} /> : null
  const dragToggle = <DragToggle dragOne={dragOne} onDragOne={setDragOne} />
  const showing = Boolean(selected && selectedUnit?.bases && selectedModels)
  // Pinned at the top of the board's scroll, edge to edge of the dialog, sticking where the dialog's padding begins.
  const strip =
    'sticky top-[calc(var(--gutter)*-1)] z-10 -mx-(--gutter) flex min-h-[calc(--spacing(12)+1px)] min-w-0 flex-wrap items-center justify-between gap-3 border-b border-edge bg-popover/95 px-(--gutter) py-2 backdrop-blur'
  const stripHint = <p className="text-sm text-dim">Place a unit, then tap one of its models to move it.</p>
  const deselect = (
    <Button variant="ghost" size="icon-sm" className="shrink-0" aria-label="Deselect" onClick={() => setSelected(null)}>
      <X />
    </Button>
  )
  const toolbar =
    showing && selectedUnit && selected ? (
      <div className={strip}>
        <div className="flex min-w-40 flex-1 items-center gap-1">
          <p className="min-w-0 truncate text-sm">
            <span className="font-semibold text-bone">{(selectedGroup ?? selectedUnit).name}</span>{' '}
            <span className="text-xs text-dim">
              · {modelText(selectedGroup ?? selectedUnit, selectedGroup ? groupIndex : selected.model)}
            </span>
          </p>
          {misplaced}
        </div>
        {sightSwitch}
        {dragToggle}
        {deselect}
      </div>
    ) : (
      <div className={strip}>{stripHint}</div>
    )

  // Drawn on the base nearest the middle of each unit, large enough for a phone, whose board is under half the size.
  const boardNumbers = groups.flatMap((group) => {
    const models = placed.filter((unit) => group.members.some((member) => member.pick === unit.pick)).flatMap((unit) => unit.models)
    if (!models.length) return []
    const middle = {
      x: models.reduce((sum, model) => sum + model.x, 0) / models.length,
      y: models.reduce((sum, model) => sum + model.y, 0) / models.length,
    }
    const away = (model: Point) => Math.hypot(model.x - middle.x, model.y - middle.y)
    const at = models.reduce((nearest, model) => (away(model) < away(nearest) ? model : nearest))
    return [{ pick: group.pick, number: numberOf(group), x: at.x, y: at.y, size: header ? 1.7 : 1.2 }]
  })
  const movingFrom = ({ pick, model }: Selection): Moving =>
    dragOne
      ? [{ pick, models: new Set([model]) }]
      : (groupOf(pick)?.members ?? []).flatMap((member) => {
          const down = placed.find((each) => each.pick === member.pick)
          return down ? [{ pick: member.pick, models: new Set(down.models.map((_, index) => index)) }] : []
        })
  /** The model a finger means: the one under it, or the nearest within reach, as a small base is far narrower than a fingertip. */
  const meant = (at: Press, base: Selection | null) => {
    const scale = layerRef.current?.getScreenCTM()
    if (base || !scale) return base
    const point = boardPoint(layerRef.current, at)
    const [nearest] = placed
      .flatMap((unit) =>
        unit.models.map((model, index) => ({ pick: unit.pick, model: index, away: Math.hypot(model.x - point.x, model.y - point.y) })),
      )
      .sort((a, b) => a.away - b.away)
    return nearest && nearest.away * Math.hypot(scale.a, scale.b) <= FINGER_REACH ? { pick: nearest.pick, model: nearest.model } : null
  }
  const touch: BoardTouch = {
    // A fingertip hides a whole squad, so a selected unit follows a drag from anywhere on the board.
    drag: (from, base) => {
      const target = showing ? selected : meant(from, base)
      if (!target) return null
      const moving = movingFrom(target)
      beforeDrag.current = { placed: placed.filter((unit) => moving.some((each) => each.pick === unit.pick)), selected }
      setSelected(target)
      setDragged(true)
      let last = boardPoint(layerRef.current, from)
      return (event) => {
        const point = boardPoint(layerRef.current, event)
        move(moving, { x: point.x - last.x, y: point.y - last.y })
        last = point
      }
    },
    undo: () => {
      const before = beforeDrag.current
      setPlaced((current) => current.map((unit) => before.placed.find((each) => each.pick === unit.pick) ?? unit))
      setSelected(before.selected)
    },
    tap: (at, base) => setSelected(meant(at, base)),
  }
  const layer = (
    <>
      {/* Mounted only while the shade is on, so turning it off forgets the shade and turning it on never shows an old one. */}
      {sightOf && geometry && selection ? (
        <LiveSight geometry={geometry} board={boardSize} selection={selection} viewers={sightOf} />
      ) : null}
      <PlannerLayer
        placed={placed}
        numbers={boardNumbers}
        // The board is drawn turned a quarter, so its text turns back.
        turn={deploymentNeedsFlip(zones, boardSize) ? -90 : 90}
        clashing={clashing}
        unitOf={unitOf}
        side={side}
        selected={selected}
        selectedPicks={selectedGroup ? selectedGroup.members.map((member) => member.pick) : null}
        layer={layerRef}
        onPick={
          header
            ? undefined
            : (at) => {
                setSelected(at)
                return movingFrom(at)
              }
        }
        onMove={move}
      />
    </>
  )
  const changeSide = (next: string) => {
    undoable('Side changed, board cleared')
    onPlan({ side: next, units: [] })
    setSelected(null)
  }
  const sideSelect = zones.length > 1 ? <SideSelect zones={zones} side={side} onSide={changeSide} /> : null
  // Until every unit's bases are in, Place all would skip the ones still loading.
  const canPlaceAll = groups.every((group) => group.bases !== undefined) && groups.some((group) => group.bases?.length)
  const placeAllButton = (
    <Button variant="outline" size="sm" onClick={placeAll} disabled={!canPlaceAll}>
      Place all
    </Button>
  )
  const clearButton = (
    <Button variant="ghost" size="sm" onClick={clear} disabled={!stored.length}>
      Clear
    </Button>
  )
  const toReserves =
    onReserves &&
    (() => {
      setOptions(false)
      onReserves()
    })
  const toPlace = groups.filter((group) => !groupComplete(group))
  const onBoard = groups.filter(groupComplete)
  const unitGroup = (title: string, listed: PlannerGroup[], empty: string) => (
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
              number={numberOf(unit)}
              placed={groupComplete(unit)}
              current={selectedGroup === unit}
              onSelect={() => {
                selectGroup(unit)
                setOptions(false)
              }}
              onToggle={() => (groupComplete(unit) ? remove(unit) : place(unit))}
            />
          ))}
        </ul>
      ) : (
        <p className="py-1 text-xs text-dim">{empty}</p>
      )}
    </section>
  )
  const unitList = (actions: ReactNode) => (
    <section className="space-y-3 border-t border-edge pt-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="rubric text-base">Units</h3>
        {actions}
      </div>
      {groups.length ? (
        <div className="flex items-center gap-3">
          <FillBar value={onBoard.length} of={groups.length} className="h-1.5 flex-1 rounded-full" />
          <span className="readout text-xs text-dim">
            {onBoard.length}/{groups.length} placed
          </span>
        </div>
      ) : null}
      {failed && !roster ? (
        <p className="py-2 text-sm text-dim">This roster’s units could not be loaded. Try again shortly.</p>
      ) : !roster ? (
        <p className="py-2 text-sm text-dim">Loading the roster’s units…</p>
      ) : !units.length ? (
        <p className="py-2 text-sm text-dim">This roster has no units to place.</p>
      ) : (
        <>
          {/* Once every unit is down, an empty To place group only pushes the list down. */}
          {toPlace.length || !onBoard.length ? unitGroup('To place', toPlace, 'No unit starts on the battlefield.') : null}
          {unitGroup('On the board', onBoard, 'Nothing placed yet.')}
          {undeployed.length ? (
            <section
              ref={(section) => {
                if (!showHeld.current) return
                showHeld.current = false
                section?.scrollIntoView({ block: 'center' })
              }}
              className="ph-no-capture space-y-1"
            >
              <div className="flex min-h-8 items-center justify-between gap-2">
                <h4 className="eyebrow text-dim">Not deployed · {undeployed.length}</h4>
                {toReserves ? (
                  <Button variant="ghost" size="sm" aria-label="Change reserves" onClick={toReserves}>
                    Change
                  </Button>
                ) : null}
              </div>
              <ul>
                {undeployed.map((unit) => (
                  <li key={unit.pick} className="px-1 py-1.5">
                    <span className="block truncate text-sm text-dim" title={unit.name}>
                      {unit.name}
                    </span>
                    <span className="block text-xs text-faint">{starts.get(unit.pick)}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      )}
    </section>
  )

  if (!header)
    return (
      // Board and panel each scroll on their own, so a long unit list never scrolls the board away.
      <div className="grid min-h-0 flex-auto grid-cols-[minmax(0,1fr)_18rem] grid-rows-[minmax(0,1fr)]">
        <DialogBody>
          <div className="grid min-w-0 grid-cols-1 gap-4">
            {measureRow}
            {/* No gap between them, so the strip reads as the board's own top edge. */}
            <div>
              {toolbar}
              <BoardZoom>{board(layer)}</BoardZoom>
            </div>
            {legend}
            {sightNote}
          </div>
        </DialogBody>
        <DialogBody className="overflow-x-hidden border-l border-edge">
          {sideSelect ? (
            <section className="space-y-2">
              <h3 className="rubric text-base">Deploy in</h3>
              {sideSelect}
            </section>
          ) : null}
          {renderSavedPlans?.(placed)}
          {unitList(
            <div className="flex gap-1">
              {placeAllButton}
              {clearButton}
            </div>,
          )}
        </DialogBody>
      </div>
    )

  const note =
    failed && !roster
      ? 'This roster’s units could not be loaded. Try again shortly.'
      : !roster
        ? 'Loading the roster’s units…'
        : !units.length
          ? 'This roster has no units to place.'
          : null
  const hint =
    !showing && !onBoard.length && toPlace.length
      ? 'Tap a unit below to place it'
      : showing && !dragged
        ? 'Drag anywhere on the map to move it'
        : null
  return (
    <>
      {header({
        detail: { short: `${onBoard.length}/${groups.length}`, full: `${onBoard.length} of ${groups.length} units placed` },
        action: (
          <Button variant="ghost" size="icon" className="size-11 shrink-0" aria-label="Deployment options" onClick={() => setOptions(true)}>
            <Ellipsis />
          </Button>
        ),
      })}
      <div className="relative flex min-h-0 flex-1 flex-col">
        <BoardZoom touch={touch}>{board(layer, true)}</BoardZoom>
        {/* Both lie over the map rather than beside it, as neither may move it. */}
        {planNote ? (
          <button
            type="button"
            className="absolute inset-x-2 top-2 flex items-start gap-2 rounded-md border border-edge bg-panel/95 px-3 py-2 text-left text-sm"
            onClick={() => setOptions(true)}
          >
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-discarded" aria-hidden />
            {planNote}
          </button>
        ) : null}
        <output className="pointer-events-none absolute bottom-2 left-2 rounded-md bg-panel/90 px-2.5 py-1.5 text-xs text-bone empty:hidden">
          {hint}
        </output>
      </div>
      <div className="flex h-16 shrink-0 items-center border-t border-edge">
        {note ? (
          <p className="px-3 text-sm text-dim">{note}</p>
        ) : (
          <>
            <ul className="no-scrollbar flex min-w-0 flex-1 items-center gap-2 overflow-x-auto px-3" aria-label="Units to place or select">
              {/* In roster order, so placing one never moves the next from under the finger. */}
              {groups.map((unit) => (
                <UnitChip
                  key={unit.pick}
                  unit={unit}
                  number={numberOf(unit)}
                  dot={groupComplete(unit) ? sideDot(side) : null}
                  picked={showing && selectedGroup === unit}
                  problem={showing && selectedGroup === unit && Boolean(outside || overlaps)}
                  onPress={() => {
                    if (showing && selectedGroup === unit) setSelected(null)
                    else if (groupComplete(unit)) selectGroup(unit)
                    else if (unit.bases?.length) place(unit)
                    else toast(`${unit.name}: ${unplaceable(unit)}`, { id: undoId })
                  }}
                />
              ))}
              {toReserves || undeployed.length ? (
                <li className="ph-no-capture shrink-0">
                  <Button
                    variant="ghost"
                    className="h-11"
                    onClick={
                      toReserves ??
                      (() => {
                        showHeld.current = true
                        setOptions(true)
                      })
                    }
                  >
                    {undeployed.length ? `${undeployed.length} held back` : 'Reserves'}
                  </Button>
                </li>
              ) : null}
            </ul>
            {showing && selectedGroup ? (
              <div className="flex shrink-0 items-center gap-1 border-l border-edge px-2">
                {outside || overlaps ? misplaced : null}
                {groupModels.length > 1 ? (
                  <Button
                    variant="outline"
                    className={cn('h-11 px-2.5 text-xs', dragOne && 'border-parchment/60 bg-parchment/12 text-parchment')}
                    aria-pressed={dragOne}
                    onClick={() => setDragOne(!dragOne)}
                  >
                    One model
                  </Button>
                ) : null}
                <Button
                  variant="outline"
                  size="icon"
                  className="size-11"
                  aria-label={`Take ${selectedGroup.name} off the board`}
                  onClick={() => remove(selectedGroup)}
                >
                  <Trash2 />
                </Button>
              </div>
            ) : null}
          </>
        )}
      </div>
      <Dialog open={options} onOpenChange={setOptions}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Deployment options</DialogTitle>
          </DialogHeader>
          <DialogBody className="[&_[data-slot=button]]:min-h-10 [&_[data-slot=input]]:min-h-10 [&_[data-slot=select-trigger]]:min-h-10 [&_[data-slot=toggle-group-item]]:min-h-10">
            {/* Placing or clearing everything is seen on the board, so either brings it back. */}
            <div className="grid grid-cols-2 gap-2">
              <Button
                variant="outline"
                disabled={!canPlaceAll}
                onClick={() => {
                  placeAll()
                  setOptions(false)
                }}
              >
                Place all
              </Button>
              <Button
                variant="outline"
                disabled={!stored.length}
                onClick={() => {
                  clear()
                  setOptions(false)
                }}
              >
                Clear
              </Button>
            </div>
            {sideSelect ? (
              <section className="space-y-2">
                <h3 className="rubric text-base">Deploy in</h3>
                {sideSelect}
              </section>
            ) : null}
            {renderSavedPlans?.(placed, () => setOptions(false))}
            {geometry ? (
              <section className="space-y-2 border-t border-edge pt-3">
                <h3 className="rubric text-base">Line of sight</h3>
                {sightSwitch ?? <p className="text-sm text-dim">Pick a unit on the board to shade what it can’t see.</p>}
                {sightNote}
              </section>
            ) : null}
            {measureRow}
            {unitList(null)}
            <section className="space-y-2 border-t border-edge pt-3">
              <h3 className="rubric text-base">Key</h3>
              {legend}
            </section>
          </DialogBody>
        </DialogContent>
      </Dialog>
    </>
  )
}

const viewerOf = (at: Point, base: PlannedBase): SightInput['viewer'] => ({
  centre: { x: at.x, y: at.y },
  radius: { x: base.width / 2, y: base.depth / 2 },
})

/** Its room is kept while nothing is wrong, so a unit dragged in and out of a clash never moves what is around it. */
function MisplacedIcon({ outside, overlaps, zone }: { outside: number; overlaps: number; zone: string }) {
  const { open, onOpenChange, show } = usePressTooltip()
  const problems = [
    outside ? `${outside} ${outside === 1 ? 'model is' : 'models are'} not wholly in ${zone}` : null,
    overlaps ? `${overlaps} ${overlaps === 1 ? 'model stands' : 'models stand'} on another model or a wall` : null,
  ].filter((problem) => problem !== null)
  if (!problems.length) return <span className="size-8 shrink-0" aria-hidden />
  return (
    <Tooltip open={open} onOpenChange={onOpenChange}>
      <TooltipTrigger
        closeOnClick={false}
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            className="size-8 shrink-0 text-discarded hover:text-discarded"
            aria-label={problems.join('. ')}
            onClick={(event) => show(event.detail > 0)}
          />
        }
      >
        <TriangleAlert aria-hidden />
      </TooltipTrigger>
      <TooltipContent role="tooltip" side="bottom" className="block">
        {problems.map((problem) => (
          <span key={problem} className="block">
            {problem}
          </span>
        ))}
      </TooltipContent>
    </Tooltip>
  )
}

function SightNote({ dragOne }: { dragOne: boolean }) {
  return (
    <Collapsible className="text-xs text-dim">
      <CollapsibleTrigger className="flex items-start gap-1 text-left hover:text-bone">
        <DisclosureChevron className="mt-px size-3.5" />
        {dragOne ? 'Shaded: out of sight of every part of this model’s base.' : 'Shaded: out of sight of every model in this unit.'} A
        planning aid, not a ruling.
      </CollapsibleTrigger>
      <CollapsibleContent className="pt-1 pl-4.5">
        Terrain footprints block sight, which enters a footprint but not through it unless the base stands on it. Dense walls block it from
        any side. Heights, windows and the models’ own size are not drawn.
      </CollapsibleContent>
    </Collapsible>
  )
}

function DragToggle({ dragOne, onDragOne }: { dragOne: boolean; onDragOne: (dragOne: boolean) => void }) {
  return (
    <ToggleGroup
      value={[dragOne ? 'model' : 'unit']}
      onValueChange={(value) => value[0] && onDragOne(value[0] === 'model')}
      variant="outline"
      size="sm"
      aria-label="Dragging moves"
    >
      {/* A phone's row has room for the short words only; the group's label says what they choose. */}
      <ToggleGroupItem value="unit" className={pressed}>
        <span className="sm:hidden">Unit</span>
        <span className="hidden sm:inline">Whole unit</span>
      </ToggleGroupItem>
      <ToggleGroupItem value="model" className={pressed}>
        <span className="sm:hidden">Model</span>
        <span className="hidden sm:inline">One model</span>
      </ToggleGroupItem>
    </ToggleGroup>
  )
}

function SideSelect({ zones, side, onSide }: { zones: Zone[]; side: string; onSide: (side: string) => void }) {
  return (
    <Select
      items={zones.map((each) => ({ value: each.player, label: each.name }))}
      value={side}
      onValueChange={(next) => typeof next === 'string' && onSide(next)}
    >
      <SelectTrigger aria-label="Deploy in" className="w-full min-w-0">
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

/** Why a unit without bases can't be placed. */
const unplaceable = (unit: PlannerUnit) =>
  unit.failed
    ? 'Its bases couldn’t be loaded. Try again shortly.'
    : unit.bases === undefined
      ? 'Loading bases…'
      : 'Its model count isn’t known, so it can’t be placed'

function UnitRow({
  unit,
  number,
  placed,
  current,
  onSelect,
  onToggle,
}: {
  unit: PlannerUnit
  /** As the board numbers it. */
  number: number
  placed: boolean
  current: boolean
  onSelect: () => void
  onToggle: () => void
}) {
  const standIn = unit.bases?.some((base) => base.standIn)
  return (
    <li className={cn('-mx-2 flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-raised/60', current && 'bg-raised hover:bg-raised')}>
      <span className="readout w-5 shrink-0 text-right text-xs text-dim" aria-hidden>
        {number}
      </span>
      <button type="button" className="min-w-0 flex-1 px-1 text-left disabled:cursor-default" disabled={!placed} onClick={onSelect}>
        <span className={cn('block truncate text-sm', placed ? 'text-bone' : 'text-dim')} title={unit.name}>
          {unit.name}
        </span>
        <span className="block text-xs text-faint">
          {unit.bases?.length ? basesText(unit.bases) : unplaceable(unit)}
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

/** A unit in the row under a phone's map: one press places it, picks it, or lets it go. */
function UnitChip({
  unit,
  number,
  dot,
  picked,
  problem,
  onPress,
}: {
  unit: PlannerUnit
  number: number
  /** The side's colour once it is on the board. */
  dot: string | null
  picked: boolean
  /** Whether a model of it can't stand where it is. */
  problem: boolean
  onPress: () => void
}) {
  const chip = useRef<HTMLLIElement>(null)
  const blocked = !dot && !unit.bases?.length
  // A unit picked on the map can be out of sight in the row.
  useEffect(() => {
    if (picked) chip.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [picked])
  return (
    <li ref={chip} className="shrink-0 scroll-mx-3">
      <Button
        variant="outline"
        aria-pressed={picked}
        // Pressed, it says why it can't be placed, which a disabled button could not.
        aria-disabled={blocked}
        onClick={onPress}
        className={cn(
          'h-11 max-w-44',
          blocked && 'opacity-50',
          picked && 'border-parchment/60 bg-parchment/12 text-parchment',
          problem && 'border-discarded bg-discarded/12 text-discarded',
        )}
      >
        {dot ? <span className={cn('size-1.5 shrink-0 rounded-full', dot)} aria-label="On the board" /> : null}
        <span className="readout text-xs text-dim">{number}</span>
        <span className="truncate">{unit.name}</span>
      </Button>
    </li>
  )
}

/** "Model 3 of 10 · 32mm" for the selected model of a unit. */
function modelText(unit: PlannerUnit, model: number) {
  const base = unit.bases?.[model]
  return `Model ${model + 1} of ${unit.bases?.length ?? 0}${base ? ` · ${baseText(base.key)}` : ''}`
}

/** Where on the board, in its inches, a press on the screen lands. */
function boardPoint(layer: SVGGElement | null, event: { clientX: number; clientY: number }): Point {
  const matrix = layer?.getScreenCTM()
  if (!matrix) return { x: 0, y: 0 }
  const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
  return { x: point.x, y: point.y }
}

/** Drawn to scale in board inches. */
function PlannerLayer({
  placed,
  numbers,
  turn,
  clashing,
  unitOf,
  side,
  selected,
  selectedPicks,
  layer,
  onPick,
  onMove,
}: {
  placed: Placed[]
  /** Each unit's number and where it is drawn. */
  numbers: readonly { pick: number; number: number; x: number; y: number; size: number }[]
  /** The turn, in degrees, that stands a number upright. */
  turn: number
  /** The models, `pick-index`, standing on another model's base or a wall. */
  clashing: ReadonlySet<string>
  unitOf: (pick: number) => PlannerUnit | undefined
  side: string
  selected: Selection | null
  /** The picks of the selected unit and those attached to it, drawn as selected together. */
  selectedPicks: readonly number[] | null
  layer: RefObject<SVGGElement | null>
  /** Selects the model and says which models a drag from it moves; absent where the board itself takes every press (`BoardTouch`). */
  onPick: ((at: Selection) => Moving) | undefined
  onMove: (moving: Moving, delta: Point) => void
}) {
  const drag = useRef<{ moving: Moving; last: Point } | null>(null)
  const toBoard = (event: { clientX: number; clientY: number }) => boardPoint(layer.current, event)
  const end = () => {
    drag.current = null
  }
  useEffect(() => {
    const element = layer.current
    if (!element) return
    // A phone takes `touch-action` from the board's <svg>, not the bases in it, so only a non-passive listener stops a finger
    // dragging a base from scrolling the dialog.
    const hold = (event: TouchEvent) => {
      if (event.cancelable) event.preventDefault()
    }
    element.addEventListener('touchstart', hold, { passive: false })
    return () => element.removeEventListener('touchstart', hold)
  })
  return (
    <g ref={layer}>
      {placed.flatMap((unit) =>
        unit.models.map((model, index) => {
          const base = unitOf(unit.pick)?.bases?.[index]
          if (!base) return null
          const inUnit = Boolean(selectedPicks?.includes(unit.pick))
          const clash = clashing.has(`${unit.pick}-${index}`)
          const strokeWidth = selected?.pick === unit.pick && selected.model === index ? 0.28 : inUnit ? 0.16 : 0.08
          return (
            <g
              // oxlint-disable-next-line react/no-array-index-key -- A unit's models never reorder: a model is its position in the unit.
              key={`${unit.pick}-${index}`}
              transform={`translate(${model.x} ${model.y})`}
              className="cursor-grab"
              data-base={`${unit.pick}-${index}`}
              style={{ touchAction: 'none' }}
              onPointerDown={(event) => {
                if (!onPick) return
                // The board's pan and pinch never take a press that lands on a base.
                event.stopPropagation()
                event.currentTarget.setPointerCapture(event.pointerId)
                drag.current = { moving: onPick({ pick: unit.pick, model: index }), last: toBoard(event) }
              }}
              onPointerMove={(event) => {
                if (!drag.current) return
                const point = toBoard(event)
                onMove(drag.current.moving, { x: point.x - drag.current.last.x, y: point.y - drag.current.last.y })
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
              {/* Outside the base, so a selected model that can't stand here still shows it is selected. */}
              {clash ? (
                <ellipse
                  rx={base.width / 2 + 0.25}
                  ry={base.depth / 2 + 0.25}
                  fill="none"
                  className="stroke-discarded"
                  strokeWidth=".12"
                  strokeDasharray=".3 .2"
                />
              ) : null}
              {base.standIn ? <circle r=".18" className="fill-discarded" /> : null}
            </g>
          )
        }),
      )}
      {numbers.map(({ pick, number, x, y, size }) => (
        <text
          key={pick}
          transform={`translate(${x} ${y}) rotate(${turn})`}
          fontSize={size}
          textAnchor="middle"
          dominantBaseline="central"
          className="pointer-events-none fill-bone stroke-void font-bold select-none"
          strokeWidth={size / 6}
          paintOrder="stroke"
          aria-hidden
        >
          {number}
        </text>
      ))}
    </g>
  )
}

/** Each model of the selection has a slot holding its latest sight and the ask it answers. */
type SightChannel = {
  workers: Worker[]
  geometry: TerrainGeometry
  /** The selection, board and number of models the slots are for; a change empties them. */
  key: string
  selection: string
  ask: number
  /** The first ask for the current key: answers to older asks are for something else. */
  since: number
  slots: ({ ask: number; polygons: Point[][] | null } | undefined)[]
  /** The ask each model was last taken up for: a worker finishes that model, so its sight is on the way. */
  begun: number[]
  /** The animation frame that shows the answers in so far, while one is due. */
  frame: number | null
}

/** Each model's sight is worked out on its own, so a large unit splits across workers; one core stays free for the page. */
const SIGHT_WORKERS = Math.max(1, Math.min(4, (globalThis.navigator?.hardwareConcurrency ?? 2) - 1))

function askSight(channel: SightChannel, selection: string, board: SightInput['board'], viewers: SightInput['viewer'][]) {
  const key = JSON.stringify([selection, board, viewers.length])
  channel.ask += 1
  if (key !== channel.key) {
    channel.key = key
    channel.selection = selection
    channel.since = channel.ask
    channel.slots = viewers.map(() => undefined)
    channel.begun = []
  }
  // The models whose sight is oldest go first, and one already in a worker's hands counts as fresh, so a run of moves that cuts
  // each batch short still reaches every model.
  const age = (slot: number) => Math.max(channel.slots[slot]?.ask ?? -1, channel.begun[slot] ?? -1)
  const order = viewers.map((viewer, slot) => ({ slot, viewer })).sort((a, b) => age(a.slot) - age(b.slot))
  // Every worker hears of the ask, even one with no models in it, so it drops what is left of its last one.
  channel.workers.forEach((worker, index) =>
    worker.postMessage({
      ask: channel.ask,
      board,
      viewers: order.filter((_, at) => at % channel.workers.length === index),
    } satisfies SightRequest),
  )
}

function closeSight(channel: SightChannel | null) {
  if (!channel) return
  for (const worker of channel.workers) worker.terminate()
  if (channel.frame !== null) cancelAnimationFrame(channel.frame)
  channel.frame = null
}

/**
 * One sight run takes far longer than a frame on a phone, so workers share it by model, and the shade keeps a model's last
 * sight until its new one is in.
 */
function LiveSight({
  geometry,
  board,
  selection,
  viewers,
}: {
  geometry: TerrainGeometry
  board: SightInput['board']
  selection: string
  viewers: SightInput['viewer'][]
}) {
  const [sight, setSight] = useState<{ selection: string; polygons: Point[][] } | null>(null)
  const channel = useRef<SightChannel | null>(null)
  // The effect keys on the numbers, not the viewers, which are new objects on every render.
  const placement = JSON.stringify(viewers)
  useEffect(() => {
    if (channel.current?.geometry !== geometry) {
      closeSight(channel.current)
      const current: SightChannel = {
        workers: Array.from({ length: SIGHT_WORKERS }, () => new SightWorker()),
        geometry,
        key: '',
        selection: '',
        ask: 0,
        since: 0,
        slots: [],
        begun: [],
        frame: null,
      }
      // Answers come in a model at a time; the shade redraws at most once a frame with all of them so far.
      const show = () => {
        current.frame = null
        setSight(
          current.slots.some((slot) => slot?.polygons === null)
            ? null
            : { selection: current.selection, polygons: current.slots.flatMap((slot) => slot?.polygons ?? []) },
        )
      }
      for (const worker of current.workers) {
        worker.onmessage = ({ data }: MessageEvent<SightAnswer>) => {
          if (data.ask < current.since) return
          if (!('polygons' in data)) {
            current.begun[data.slot] = Math.max(current.begun[data.slot] ?? -1, data.ask)
            return
          }
          // A worker can finish a model for an older ask after a newer one is in for the same model.
          if ((current.slots[data.slot]?.ask ?? -1) > data.ask) return
          current.slots[data.slot] = { ask: data.ask, polygons: data.polygons }
          current.frame ??= requestAnimationFrame(show)
        }
        // A worker that can't start, or can't take the layout, never answers, so drop them all and let the next move start new
        // ones.
        worker.onerror = () => {
          closeSight(current)
          if (channel.current === current) channel.current = null
        }
        worker.postMessage({ geometry } satisfies SightRequest)
      }
      channel.current = current
    }
    askSight(channel.current, selection, board, JSON.parse(placement) as SightInput['viewer'][])
  }, [geometry, board, selection, placement])
  useEffect(
    () => () => {
      closeSight(channel.current)
      channel.current = null
    },
    [],
  )
  return sight?.selection === selection ? <SightShade sight={sight.polygons} board={board} /> : null
}

// Memoized: the board redraws on every pointer move of a drag, and the shade's hundreds of points only change when a
// new sight comes in.
const SightShade = memo(function SightShade({ sight, board }: { sight: Point[][]; board: { width: number; height: number } }) {
  const id = `planner-sight-${useId().replaceAll(':', '')}`
  return (
    <>
      <mask id={id} maskUnits="userSpaceOnUse" x="0" y="0" width={board.width} height={board.height}>
        <rect width={board.width} height={board.height} fill="white" />
        {sight.map((polygon, index) => (
          // oxlint-disable-next-line react/no-array-index-key -- Polygons have no identity of their own; one redraws in place.
          <polygon key={index} points={svgPoints(polygon)} fill="black" />
        ))}
      </mask>
      <rect width={board.width} height={board.height} className="pointer-events-none fill-void" opacity=".72" mask={`url(#${id})`} />
    </>
  )
})

const MAX_ZOOM = 6
type View = { scale: number; x: number; y: number }

type Press = { clientX: number; clientY: number }
/** What one finger does on a board that takes every press; two always pinch and pan it. */
type BoardTouch = {
  /** What a drag from there moves, or null to pan the board; `base` is the model pressed. */
  drag: (from: Press, base: Selection | null) => ((event: Press) => void) | null
  /** Puts back what a drag has moved, once a second finger shows it was the start of a pinch. */
  undo: () => void
  tap: (at: Press, base: Selection | null) => void
}
/** How far a finger may slip, in pixels, and still tap. */
const TAP_SLIP = 6
/** How far from a base's middle, in pixels, a finger still means it: half of a 44px target. */
const FINGER_REACH = 22

function pressedBase(target: EventTarget): Selection | null {
  const [pick, model] = (target as Element).closest<SVGElement>('[data-base]')?.dataset.base?.split('-').map(Number) ?? []
  return pick === undefined || model === undefined ? null : { pick, model }
}

/** Without `touch`, one finger at full size still scrolls the dialog the board is in, so it never traps the page. */
function BoardZoom({ touch, children }: { touch?: BoardTouch; children: ReactNode }) {
  const frame = useRef<HTMLDivElement>(null)
  const [view, setView] = useState<View>({ scale: 1, x: 0, y: 0 })
  const pointers = useRef(new Map<number, Point>())
  const gesture = useRef<{ view: View; centre: Point; spread: number } | null>(null)
  const press = useRef<{ from: Press; base: Selection | null; slipped: boolean; move: ((event: Press) => void) | null } | null>(null)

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
      // Dragging a unit down the board must not swipe the sheet it is in away.
      data-base-ui-swipe-ignore
      className={touch ? 'relative min-h-0 flex-1 overflow-hidden bg-sunken' : 'relative overflow-hidden rounded-lg'}
      style={{ touchAction: touch || view.scale > 1 ? 'none' : 'pan-x pan-y' }}
      onPointerDown={(event) => {
        if (!touch && event.pointerType === 'mouse' && view.scale === 1) return
        if (touch && !pointers.current.size)
          press.current = {
            from: { clientX: event.clientX, clientY: event.clientY },
            base: pressedBase(event.target),
            slipped: false,
            move: null,
          }
        else {
          if (press.current?.move) touch?.undo()
          press.current = null
        }
        event.currentTarget.setPointerCapture(event.pointerId)
        pointers.current.set(event.pointerId, local(event))
        startGesture(view)
      }}
      onPointerMove={(event) => {
        if (!pointers.current.has(event.pointerId) || !gesture.current) return
        pointers.current.set(event.pointerId, local(event))
        const held = press.current
        if (held && !held.slipped) {
          if (Math.hypot(event.clientX - held.from.clientX, event.clientY - held.from.clientY) < TAP_SLIP) return
          held.slipped = true
          held.move = touch?.drag(held.from, held.base) ?? null
        }
        if (held?.move) {
          held.move(event)
          return
        }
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
        if (press.current && !press.current.slipped) touch?.tap(press.current.from, press.current.base)
        press.current = null
        startGesture(view)
      }}
      onPointerCancel={(event) => {
        pointers.current.delete(event.pointerId)
        press.current = null
        startGesture(view)
      }}
    >
      <div
        className={touch && 'size-full'}
        style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`, transformOrigin: '0 0' }}
      >
        {children}
      </div>
      {touch && view.scale > 1 ? (
        <Button
          variant="outline"
          className="absolute right-2 bottom-2 bg-panel"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={() => setView({ scale: 1, x: 0, y: 0 })}
        >
          Whole map
        </Button>
      ) : null}
    </div>
  )
}
