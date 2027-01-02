import { Maximize2, Minimize2, Plus, Ruler, Trash2, TriangleAlert, X } from 'lucide-react'
import { posthog } from 'posthog-js'
import {
  type ComponentProps,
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
import {
  type DeploymentPlacements,
  nothingPlaced,
  PLAN_ADDED_MAX,
  PLAN_ADDED_MODELS_MAX,
  PLAN_CIRCLES_MAX,
  PLAN_RANGES,
  type PlanRange,
} from '../../../../contracts/deploymentPlans'
import { ROSTER_PICKS_MAX } from '../../../../core/roster'
import type { Point, TerrainGeometry } from '../../../../contracts/terrain'
import type { SightInput } from '../../../../core/deploymentSight'
import { DialogBody } from '../../../components/Dialog'
import { requestNativeHaptic } from '../../../nativeBridge'
import { prefersReducedMotion } from '../../../useMediaQuery'
import { useScrollEdges } from '../../../scrollEdges'
import { FillBar } from '../../../components/FillBar'
import { DisclosureChevron } from '../../../components/DisclosureChevron'
import { Stepper } from '../../../components/Stepper'
import { usePressTooltip } from '../../../components/HoverTooltip'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../../components/Select'
import {
  autoPlace,
  baseOfKey,
  besideUnit,
  boardShift,
  clashes,
  layoutWalls,
  measure,
  outOfCoherency,
  type PlannedBase,
  type Wall,
  whollyWithin,
} from './deploymentPlanModel'
import { inchesText, PlannerRuler } from './PlannerRuler'
import { CircleHandle, circleLabel, holdTouch, type PlannedCircle, RangeCircle, UnitRange } from './PlannerRanges'
import { BoardZoom, type BoardTouch, type BoardView, type Box, type Press, TAP_SLIP } from './BoardZoom'
import type { SightAnswer, SightRequest } from './sight.worker'
import SightWorker from './sightWorker'
import { undoToast } from '../../rosters/builder/offerUndo'
import { boardFacing, pointInPolygon, svgPoints } from './terrainGeometry'
import { groupComplete as isGroupComplete, type PlannerGroup, plannerGroups } from './deploymentPlans'
import type { PlannerUnit } from './useRosterBases'

type Zone = { player: string; name: string; points: Point[] }
type Placed = DeploymentPlacements['units'][number]
/** `onBoard` when it was picked there, so the list has to be brought to it. */
type Selection = { pick: number; model: number; onBoard?: boolean }
/** Models a drag moves: which of each pick's models, by their place in it. */
type Moving = readonly { pick: number; models: ReadonlySet<number> }[]
/** One layout's plan: the zone the roster deploys in, where each placed unit's models stand, and what is measured there. */
export type DeploymentPlan = DeploymentPlacements & { side: string }

/** How far from a base's middle, in pixels, a finger still means it: half of a 44px target. */
const FINGER_REACH = 22
/** How near a base, in inches, the ruler takes its edge: a phone draws one far smaller than a fingertip. */
const RULER_REACH = { mouse: 0.3, finger: 0.8 }
/** The height, in pixels, of the strip over the top of a board that scrolls. */
const STRIP = 50

const pressed = 'data-[pressed]:bg-bone/10 data-[pressed]:text-bone'
const sideFill = (player: string) => (player === 'defender' ? 'fill-side-b/70 stroke-side-b' : 'fill-side-a/70 stroke-side-a')
const sideDot = (player: string) => (player === 'defender' ? 'bg-side-b' : 'bg-side-a')
/** The board a layout without its own size is drawn on, in inches. */
const STRIKE_FORCE_BOARD = { width: 60, height: 44 }
const NO_FOOTPRINTS: Point[][] = []
const NO_WALLS: Wall[] = []
const NO_UNITS: readonly PlannerUnit[] = []
/** Where the picks of units outside the roster start, past any the roster can hold: each by its place in the plan's `added`. */
const ADDED_PICK = ROSTER_PICKS_MAX
/** The plan's own units after the roster's, so the planner handles them all alike. */
const everyUnit = ({ units, added = [] }: DeploymentPlacements): Placed[] => [
  ...units,
  ...added.map(({ models, range }, at) => ({ pick: ADDED_PICK + at, models, ...(range && { range }) })),
]
const withUnits = <T extends DeploymentPlacements>(plan: T, units: readonly Placed[]): T => {
  const added = plan.added?.flatMap(({ name }, at) => {
    const unit = units.find((each) => each.pick === ADDED_PICK + at)
    return unit ? [{ name, models: unit.models, ...(unit.range && { range: unit.range }) }] : []
  })
  return { ...plan, units: units.filter((unit) => unit.pick < ADDED_PICK), ...(added && { added }) }
}
const NO_CIRCLES: readonly PlannedCircle[] = []

export type PlannerHeader = (parts?: { detail: { short: string; full: string } }) => ReactNode

/** The plan lives with its parent, which keeps it per layout. */
export function DeploymentPlanner({
  zones,
  boardSize = STRIKE_FORCE_BOARD,
  footprints = NO_FOOTPRINTS,
  geometry = null,
  board,
  measureRow,
  legend,
  keyLine,
  header,
  fullHeader,
  units: roster,
  starts,
  failed,
  plan,
  onPlan,
  addUnit,
  onReserves,
  shade,
  onShade,
  planNote,
  planStatus,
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
  /** The key in one line, which stays in sight under a `header`'s board. */
  keyLine?: ReactNode
  /**
   * The dialog's header, given where there is no room for the controls beside the board: they then scroll under it, while the board and
   * its key stay in sight. It offers neither a side, as layouts are mirrored, nor measurements, which are too small to read there.
   */
  header?: PlannerHeader
  /**
   * The dialog's header where the planner has the whole of a wide screen: the board then lies on its side and shows all of itself, and
   * the measurements stand beside the title to leave it the height.
   */
  fullHeader?: (measureRow: ReactNode) => ReactNode
  /** The roster's units, undefined until its price is in. */
  units: readonly PlannerUnit[] | undefined
  /** Where each unit planned to start off the board does, by pick; an attached unit's members all have one. */
  starts: ReadonlyMap<number, string>
  failed: boolean
  plan: DeploymentPlan
  /** `tidied` where the planner itself drops what no longer belongs on the board. */
  onPlan: (next: SetStateAction<DeploymentPlan>, tidied?: boolean) => void
  /** Finds a unit outside the roster and gives it to `onAdd`. */
  addUnit?: (onAdd: (unit: { name: string; bases: PlannedBase[] }) => void) => ReactNode
  /** Opens the plan of what starts off the board, for a player who can change it. */
  onReserves?: () => void
  /** Whether what the picked unit can't see is shaded, where the exact terrain is known. */
  shade: boolean
  onShade: (shade: boolean) => void
  /** Says what the player has to know about the plan on the board. */
  planNote?: ReactNode
  /** Whether the plan is saved. */
  planStatus?: ReactNode
}) {
  const [selected, setSelected] = useState<Selection | null>(null)
  // By its place in the plan; a unit and a circle are never both picked.
  const [circleAt, setCircleAt] = useState<number | null>(null)
  const select = (next: Selection | null) => {
    setSelected(next)
    setCircleAt(null)
  }
  const selectCircle = (at: number) => {
    setSelected(null)
    setCircleAt(at)
  }
  // What the ruler lies between, null while nothing is measured, and undefined while it is put away.
  const [ruler, setRuler] = useState<{ from: Point; to: Point } | null>()
  const ruling = ruler !== undefined
  const rulerBefore = useRef(ruler)
  const boardView = useRef<BoardView>(null)
  const pressedAt = useRef<Press | null>(null)
  const [dragOne, setDragOne] = useState(false)
  // The list gives its room to the board, for placing small bases.
  const [enlarged, setEnlarged] = useState(false)
  const [dragged, setDragged] = useState(false)
  const layerRef = useRef<SVGGElement>(null)
  const boardRef = useRef<HTMLDivElement>(null)
  const beforeDrag = useRef<{ placed: Placed[]; circles: readonly PlannedCircle[]; selected: Selection | null; circleAt: number | null }>({
    placed: [],
    circles: NO_CIRCLES,
    selected: null,
    circleAt: null,
  })
  const walls = useMemo(() => (geometry ? layoutWalls(geometry) : NO_WALLS), [geometry])
  const side = zones.some((each) => each.player === plan.side) ? plan.side : zones[0]!.player
  const stored = everyUnit(plan)
  const setPlaced = (next: (current: Placed[]) => Placed[], tidied = false) =>
    onPlan((current) => withUnits(current, next(everyUnit(current))), tidied)
  const circles: readonly PlannedCircle[] = plan.circles ?? NO_CIRCLES
  const circle = circleAt === null ? undefined : circles[circleAt]
  const setCircles = (next: (current: readonly PlannedCircle[]) => readonly PlannedCircle[]) =>
    onPlan((current) => ({ ...current, circles: [...next(current.circles ?? NO_CIRCLES)] }))
  const zone = zones.find((each) => each.player === side) ?? zones[0]!
  const added = plan.added
  const units = useMemo(
    (): PlannerUnit[] => [
      ...(roster ?? NO_UNITS),
      ...(added ?? []).map(({ name, models }, at) => ({
        pick: ADDED_PICK + at,
        name,
        bases: models.map((model) => baseOfKey(model.base)),
      })),
    ],
    [roster, added],
  )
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
    if (unseen) setPlaced((current) => current.filter((unit) => !leaves(unit)), true)
  })
  const isPlaced = (pick: number) => placed.some((unit) => unit.pick === pick)
  const groupComplete = (group: PlannerGroup) => isGroupComplete(group, isPlaced)
  const withoutGroup = (current: Placed[], group: PlannerGroup) =>
    current.filter((other) => !group.members.some((member) => member.pick === other.pick))
  // A list names a group; selecting it selects the first of its models on the board.
  const selectGroup = (group: PlannerGroup) =>
    select({ pick: (group.members.find((member) => isPlaced(member.pick)) ?? group).pick, model: 0 })
  const undoId = useId()
  useEffect(() => () => void toast.dismiss(undoId), [undoId])
  /** For what throws away places the player chose one by one. */
  const undoable = (message: string) => {
    if (nothingPlaced(plan)) return
    undoToast(undoId, message, `Undo: ${message}`, () => {
      onPlan(plan)
      // A pick names its unit by its place in this plan.
      select(selected)
    })
  }
  const clear = () => {
    undoable('Board cleared')
    onPlan({ side: plan.side, units: [] })
    select(null)
  }

  const rangeOf = (group: PlannerGroup, from: readonly Placed[]) =>
    from.find((unit) => unit.range && group.members.some((member) => member.pick === unit.pick))?.range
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
    const range = rangeOf(group, before)
    return [
      ...current,
      ...members.map((member) => ({
        pick: member.pick,
        models: member.bases!.map((base) => ({ ...spots[next++]!, base: base.key })),
        ...(range && { range }),
      })),
    ]
  }
  const place = (group: PlannerGroup) => {
    setPlaced((current) => placing(group, current))
    select({ pick: (group.members.find((member) => member.bases?.length) ?? group).pick, model: 0 })
  }
  const remove = (group: PlannerGroup) => {
    undoable(`${group.name} taken off`)
    setPlaced((current) => withoutGroup(current, group))
    if (selected && groupOf(selected.pick) === group) select(null)
    // The added units after it each move up one.
    else if (selected && group.pick >= ADDED_PICK && selected.pick > group.pick) setSelected({ ...selected, pick: selected.pick - 1 })
  }
  const basesOf = (current: readonly Placed[]) =>
    current.flatMap((unit) => unit.models.map((model) => ({ at: model, base: baseOfKey(model.base) })))
  const addToPlan = ({ name, bases }: { name: string; bases: PlannedBase[] }) => {
    const fielded = bases.slice(0, PLAN_ADDED_MODELS_MAX)
    onPlan((current) => {
      const spots = autoPlace(fielded, zone.points, basesOf(everyUnit(current)), footprints)
      const models = fielded.map((base, index) => ({ ...spots[index]!, base: base.key }))
      return { ...current, added: [...(current.added ?? []), { name, models }] }
    })
    select({ pick: ADDED_PICK + (added?.length ?? 0), model: 0 })
  }
  /** The models already down stay where they are, and one that joins takes the base of the last. */
  const resize = (pick: number, count: number) => {
    setPlaced((current) =>
      current.map((unit) => {
        if (unit.pick !== pick) return unit
        const models = unit.models.slice(0, count)
        while (models.length < count) {
          const own = basesOf([{ ...unit, models }])
          const { key } = own.at(-1)!.base
          const others = basesOf(current.filter((other) => other.pick !== pick))
          models.push({ ...besideUnit(own, baseOfKey(key), [...others, ...own], boardSize), base: key })
        }
        return { ...unit, models }
      }),
    )
    if (selected?.pick === pick && selected.model >= count) select({ pick, model: count - 1 })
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

  const groupsDown = groups.flatMap((group) => {
    const models = placed
      .filter((unit) => group.members.some((member) => member.pick === unit.pick))
      .flatMap((unit) => unit.models.map((model, index) => ({ key: `${unit.pick}-${index}`, at: model, base: baseOfKey(model.base) })))
    return models.length ? [{ group, models, range: rangeOf(group, placed) }] : []
  })
  const scattered = new Set(groupsDown.flatMap(({ models }) => outOfCoherency(models)))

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
  const apart = groupModels.filter(({ key }) => scattered.has(key)).length
  const misplaced = <MisplacedIcon outside={outside} overlaps={overlaps} apart={apart} zone={zone.name} />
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
    geometry && (viewer || header) ? (
      <div className="flex items-center gap-2 text-sm text-bone">
        <Switch
          aria-label="Shade what it can’t see"
          checked={shade}
          onCheckedChange={(on) => {
            if (on && viewer)
              posthog.capture('visibility_map_shown', {
                units_placed: placed.length,
                in_terrain: geometry.areas.some((area) => pointInPolygon(viewer.centre, area.points)),
              })
            onShade(on)
          }}
        />
        <span aria-hidden className="whitespace-nowrap">
          {header ? 'Shade unseen' : 'Shade what it can’t see'}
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
    <Button variant="ghost" size="icon-sm" className="shrink-0" aria-label="Deselect" onClick={() => select(null)}>
      <X />
    </Button>
  )
  const range = circle?.range ?? (showing && selectedGroup ? rangeOf(selectedGroup, placed) : undefined)
  const removeCircle = () => {
    setCircles((current) => current.filter((_, at) => at !== circleAt))
    setCircleAt(null)
  }
  /** Sizes what is picked, or takes the range off it where it has that one; with nothing picked, puts a circle on the board. */
  const pressRange = (next: PlanRange) => {
    setRuler(undefined)
    if (circle) {
      if (next === circle.range) removeCircle()
      else setCircles((current) => current.map((each, at) => (at === circleAt ? { ...each, range: next } : each)))
    } else if (showing && selectedGroup)
      setPlaced((current) =>
        current.map((unit) => {
          if (!selectedGroup.members.some((member) => member.pick === unit.pick)) return unit
          const { range: _range, ...rest } = unit
          return next === range ? rest : { ...rest, range: next }
        }),
      )
    else {
      const at = freeSpot(seenMiddle(boardRef.current, layerRef.current, boardSize), circles, boardSize)
      setCircles((current) => [...current, { ...at, range: next }])
      selectCircle(circles.length)
    }
  }
  const moveCircle = (index: number, delta: Point) =>
    setCircles((current) =>
      current.map((each, at) => {
        if (at !== index) return each
        const shift = boardShift([each], delta, boardSize)
        return { ...each, x: each.x + shift.x, y: each.y + shift.y }
      }),
    )
  const rangeButtons = (
    <fieldset aria-label="Measure" className="pointer-events-auto flex flex-col gap-1.5">
      <Button
        variant="outline"
        size="icon"
        className={cn('size-11 bg-panel', ruling && 'border-parchment/60 bg-raised text-parchment')}
        aria-label="Ruler"
        aria-pressed={ruling}
        onClick={() => setRuler(ruling ? undefined : null)}
      >
        <Ruler />
      </Button>
      {PLAN_RANGES.map((each) => (
        <Button
          key={each}
          variant="outline"
          size="icon"
          className={cn('readout size-11 bg-panel text-sm', range === each && 'border-parchment/60 bg-raised text-parchment')}
          aria-label={`${each}" ${showing ? 'range' : 'circle'}`}
          aria-pressed={range === each}
          disabled={!circle && !showing && circles.length >= PLAN_CIRCLES_MAX}
          onClick={() => pressRange(each)}
        >
          {each}"
        </Button>
      ))}
    </fieldset>
  )
  const measured = ruler
    ? measure(
        ruler.from,
        ruler.to,
        placed.flatMap((unit) => unit.models.map((model) => ({ at: model, base: baseOfKey(model.base) }))),
        header ? RULER_REACH.finger : RULER_REACH.mouse,
      )
    : null
  const rulerText = measured ? (
    <>
      Ruler · <span className="readout">{inchesText(measured.length)}</span>
    </>
  ) : (
    'Drag on the map to measure'
  )
  const putRulerAway = (
    <Button
      variant={header ? 'outline' : 'ghost'}
      size={header ? 'icon' : 'icon-sm'}
      className={header ? 'size-11' : 'shrink-0'}
      aria-label="Put the ruler away"
      onClick={() => setRuler(undefined)}
    >
      <X />
    </Button>
  )
  const toolbar = ruling ? (
    <div className={strip}>
      <p className="min-w-40 flex-1 text-sm font-semibold text-bone">{rulerText}</p>
      {putRulerAway}
    </div>
  ) : circle ? (
    <div className={strip}>
      <p className="min-w-40 flex-1 text-sm font-semibold text-bone">{circle.range}" circle</p>
      <Button variant="outline" size="sm" onClick={removeCircle}>
        <Trash2 /> Remove
      </Button>
      {deselect}
    </div>
  ) : showing && selectedUnit && selected ? (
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

  // The board is drawn turned, so its text turns back.
  const turn = boardFacing(zones, boardSize, Boolean(fullHeader)).words
  const labelSize = header ? (enlarged ? 1.7 : 2.3) : 1.2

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
    return [{ pick: group.pick, number: numberOf(group), x: at.x, y: at.y, size: labelSize }]
  })
  const movingFrom = ({ pick, model }: Selection): Moving =>
    dragOne
      ? [{ pick, models: new Set([model]) }]
      : (groupOf(pick)?.members ?? []).flatMap((member) => {
          const down = placed.find((each) => each.pick === member.pick)
          return down ? [{ pick: member.pick, models: new Set(down.models.map((_, index) => index)) }] : []
        })
  /** The circle a finger means by its middle or its label, where no model is nearer. The picked one comes before a model it lies over. */
  const meantCircle = (at: Press, base: Selection | null) => {
    const scale = layerRef.current?.getScreenCTM()
    if (!scale) return null
    const point = boardPoint(layerRef.current, at)
    const [nearest] = circles
      .flatMap((each, index) =>
        [each, circleLabel(each, turn, boardSize)].map((spot) => ({ index, away: Math.hypot(spot.x - point.x, spot.y - point.y) })),
      )
      .filter(({ index, away }) => away * Math.hypot(scale.a, scale.b) <= FINGER_REACH && (!base || index === circleAt))
      .sort((a, b) => Number(b.index === circleAt) - Number(a.index === circleAt) || a.away - b.away)
    if (!nearest || nearest.index === circleAt) return nearest?.index ?? null
    const nearer = placed.some((unit) => unit.models.some((model) => Math.hypot(model.x - point.x, model.y - point.y) < nearest.away))
    return nearer ? null : nearest.index
  }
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
    drag: (from, base) => {
      const held = meantCircle(from, base)
      const target = held === null ? meant(from, base) : null
      if (held === null && !target) return null
      const moving = target ? movingFrom(target) : []
      beforeDrag.current = { placed: placed.filter((unit) => moving.some((each) => each.pick === unit.pick)), circles, selected, circleAt }
      if (target) {
        select({ ...target, onBoard: true })
        setDragged(true)
      } else if (held !== null) selectCircle(held)
      let last = boardPoint(layerRef.current, from)
      return (event) => {
        const point = boardPoint(layerRef.current, event)
        const delta = { x: point.x - last.x, y: point.y - last.y }
        if (held === null) move(moving, delta)
        else moveCircle(held, delta)
        last = point
      }
    },
    undo: () => {
      const before = beforeDrag.current
      if (before.placed.length) setPlaced((current) => current.map((unit) => before.placed.find((each) => each.pick === unit.pick) ?? unit))
      else setCircles(() => before.circles)
      // As if picked on the board, so the start of a pinch never moves the map to it.
      setSelected(before.selected && { ...before.selected, onBoard: true })
      setCircleAt(before.circleAt)
    },
    tap: (at, base) => {
      const held = meantCircle(at, base)
      const target = held === null ? meant(at, base) : null
      if (held !== null || target) requestNativeHaptic('selection')
      if (held !== null) return selectCircle(held)
      select(target && { ...target, onBoard: true })
    },
  }
  const rule: BoardTouch = {
    drag: (from) => {
      rulerBefore.current = ruler
      const start = boardPoint(layerRef.current, from)
      return (event) => setRuler({ from: start, to: boardPoint(layerRef.current, event) })
    },
    undo: () => setRuler(rulerBefore.current),
    tap: () => {
      if (ruler) requestNativeHaptic('selection')
      setRuler(null)
    },
  }
  const reveal = useEffectEvent((picked: Selection | null) => {
    if (!picked || picked.onBoard) return
    const bases = (groupOf(picked.pick)?.members ?? [picked]).flatMap(({ pick }) => [
      ...(layerRef.current?.querySelectorAll(`[data-base^="${pick}-"]`) ?? []),
    ])
    if (!bases.length) return
    const boxes = bases.map((base) => base.getBoundingClientRect())
    const unit: Box = {
      left: Math.min(...boxes.map((box) => box.left)),
      right: Math.max(...boxes.map((box) => box.right)),
      top: Math.min(...boxes.map((box) => box.top)),
      bottom: Math.max(...boxes.map((box) => box.bottom)),
    }
    const scroller = boardRef.current?.closest('[data-slot="dialog-body"]')
    const seen = scroller?.getBoundingClientRect()
    const room = seen && { top: seen.top + STRIP, bottom: seen.bottom }
    const shown = boardView.current?.bring(unit, room && room.bottom - room.top) ?? unit
    if (!scroller || !room) return
    // A unit spread wider than what shows has only ground in its middle, so one of its models stands for it.
    const whole = shown.bottom - shown.top <= room.bottom - room.top
    const size = (shown.bottom - shown.top) / (unit.bottom - unit.top || 1)
    const standsAt = (y: number) => shown.top + (y - unit.top) * size
    const { top, bottom } = whole ? shown : { top: standsAt(boxes[0]!.top), bottom: standsAt(boxes[0]!.bottom) }
    if (top >= room.top && bottom <= room.bottom) return
    scroller.scrollBy({ top: (top + bottom - room.top - room.bottom) / 2, behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
  })
  // One picked in the list can be out of sight on the board.
  useEffect(() => reveal(selected), [selected])
  const marked = new Set([...clashing, ...scattered])
  // Where the board has its room to itself, it takes every press (`BoardTouch`).
  const boardTakesPresses = Boolean(header ?? fullHeader) || ruling
  const handleOf = (each: PlannedCircle, at: number) => ({
    circle: each,
    label: circleLabel(each, turn, boardSize),
    turn,
    labelSize,
    toBoard: (event: { clientX: number; clientY: number }) => boardPoint(layerRef.current, event),
    onPick: boardTakesPresses ? undefined : () => selectCircle(at),
    onMove: (delta: Point) => moveCircle(at, delta),
  })
  const layer = (
    <>
      {/* Mounted only while the shade is on, so turning it off forgets the shade and turning it on never shows an old one. */}
      {sightOf && geometry && selection ? (
        <LiveSight geometry={geometry} board={boardSize} selection={selection} viewers={sightOf} />
      ) : null}
      {groupsDown.map(({ group, models, range: reach }) =>
        reach ? <UnitRange key={group.pick} models={models} range={reach} turn={turn} labelSize={labelSize} /> : null,
      )}
      {circles.map((each, at) => (
        // oxlint-disable-next-line react/no-array-index-key -- A circle has no identity but its place in the plan.
        <RangeCircle key={at} current={at === circleAt} {...handleOf(each, at)} />
      ))}
      <PlannerLayer
        placed={placed}
        numbers={boardNumbers}
        turn={turn}
        marked={marked}
        unitOf={unitOf}
        side={side}
        one={dragOne ? selected : null}
        selectedPicks={selectedGroup ? selectedGroup.members.map((member) => member.pick) : null}
        layer={layerRef}
        onPick={
          boardTakesPresses
            ? undefined
            : (at) => {
                select({ ...at, onBoard: true })
                return movingFrom(at)
              }
        }
        onMove={move}
      />
      {/* A second hold on the picked one, over the models, so it can be dragged off one it was centred on. The first stays, as it may
          be what a drag holds. */}
      {circle && circleAt !== null ? <CircleHandle key={circleAt} {...handleOf(circle, circleAt)} /> : null}
      {measured ? <PlannerRuler measure={measured} turn={turn} labelSize={labelSize} /> : null}
    </>
  )
  const changeSide = (next: string) => {
    undoable('Side changed, board cleared')
    onPlan({ side: next, units: [] })
    select(null)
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
    <Button variant="ghost" size="sm" onClick={clear} disabled={nothingPlaced(plan)}>
      Clear
    </Button>
  )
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
              touch={Boolean(header)}
              onResize={unit.pick >= ADDED_PICK ? (count) => resize(unit.pick, count) : undefined}
              number={numberOf(unit)}
              placed={groupComplete(unit)}
              current={selectedGroup === unit}
              reveal={selectedGroup === unit && Boolean(selected?.onBoard)}
              onPress={groupComplete(unit) ? () => selectGroup(unit) : header && unit.bases?.length ? () => place(unit) : undefined}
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
    <section className={cn('space-y-3', !header && 'border-t border-edge pt-3')}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-baseline gap-2">
          <h3 className="rubric text-base">Units</h3>
          {planStatus}
        </div>
        {actions}
      </div>
      {/* A `header` counts them already. */}
      {groups.length && !header ? (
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
          {(added?.length ?? 0) < PLAN_ADDED_MAX ? addUnit?.(addToPlan) : null}
          {/* With no tabs over the board, this is also the way to the reserves. */}
          {undeployed.length || ((header || fullHeader) && onReserves) ? (
            <section className="ph-no-capture space-y-1">
              <div className="flex min-h-8 items-center justify-between gap-2">
                <h4 className="eyebrow text-dim">Not deployed · {undeployed.length}</h4>
                {onReserves ? (
                  <Button variant="ghost" size="sm" aria-label="Change reserves" onClick={onReserves}>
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

  const panel = (
    <>
      {sideSelect ? (
        <section className="space-y-2">
          <h3 className="rubric text-base">Deploy in</h3>
          {sideSelect}
        </section>
      ) : null}
      {planNote ? <div className="border-t border-edge pt-3 text-sm">{planNote}</div> : null}
      {unitList(
        <div className="flex gap-1">
          {placeAllButton}
          {clearButton}
        </div>,
      )}
    </>
  )

  if (!header)
    return (
      <>
        {fullHeader?.(measureRow)}
        {/* Board and panel each scroll on their own, so a long unit list never scrolls the board away. */}
        <div className="grid min-h-0 flex-auto grid-cols-[minmax(0,1fr)_18rem] grid-rows-[minmax(0,1fr)]">
          {fullHeader ? (
            <div className="flex min-h-0 min-w-0 flex-col [--gutter:--spacing(4)]">
              <div className="shrink-0 px-(--gutter)">{toolbar}</div>
              {/* The buttons stand beside the board, which would else lose its edge under them. */}
              <div className="flex min-h-0 flex-1 bg-sunken">
                <div
                  ref={boardRef}
                  className={cn('flex min-h-0 min-w-0 flex-1 flex-col', ruling && 'cursor-crosshair [&_.cursor-grab]:cursor-crosshair')}
                >
                  <BoardZoom touch={ruling ? rule : touch} handle={boardView} zoomButtons>
                    {board(layer, true)}
                  </BoardZoom>
                </div>
                <div className="shrink-0 p-3">{rangeButtons}</div>
              </div>
            </div>
          ) : (
            <DialogBody>
              <div className="grid min-w-0 grid-cols-1 gap-4">
                {measureRow}
                {/* No gap between them, so the strip reads as the board's own top edge. */}
                <div>
                  {toolbar}
                  {/* Kept in reach of a board taller than the window, under the strip. */}
                  <div className="pointer-events-none sticky top-12 z-10 flex h-0 justify-end pr-3">
                    <div className="pt-3">{rangeButtons}</div>
                  </div>
                  {/* A keyboard has Deselect for this. */}
                  {/* oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions */}
                  <div
                    ref={boardRef}
                    className={ruling ? 'cursor-crosshair [&_.cursor-grab]:cursor-crosshair' : undefined}
                    onPointerDownCapture={(event) => {
                      pressedAt.current = { clientX: event.clientX, clientY: event.clientY }
                    }}
                    onPointerMoveCapture={(event) => {
                      const from = pressedAt.current
                      // A drag that moves a zoomed board ends in a click too, wherever it is let go.
                      if (from && Math.hypot(event.clientX - from.clientX, event.clientY - from.clientY) >= TAP_SLIP)
                        pressedAt.current = null
                    }}
                    onClick={(event) => {
                      if (!pressedAt.current) return
                      pressedAt.current = null
                      if (!ruling && !(event.target as Element).closest('[data-base], [data-hold], button, a')) select(null)
                    }}
                  >
                    <BoardZoom touch={ruling ? rule : undefined} inPage handle={boardView}>
                      {board(layer)}
                    </BoardZoom>
                  </div>
                </div>
                {legend}
                {sightNote}
              </div>
            </DialogBody>
          )}
          {/* The same one in and out of the full screen, or a unit still being added would be dropped. */}
          <DialogBody className="overflow-x-hidden border-l border-edge">
            {panel}
            {fullHeader ? (
              <section className="space-y-2 border-t border-edge pt-3">
                <h3 className="rubric text-base">Key</h3>
                {legend}
                {sightNote}
              </section>
            ) : null}
          </DialogBody>
        </div>
      </>
    )

  const pickedBar = cn(
    'flex h-12 shrink-0 items-center gap-1 border-edge pr-1 pl-3',
    enlarged
      ? 'absolute right-2 bottom-[calc(100%+--spacing(2))] left-15 rounded-md border bg-panel sideways:static sideways:rounded-none sideways:border-0 sideways:border-t'
      : 'border-t',
  )
  const placeable = toPlace.some((group) => group.bases?.length)
  const hint = onBoard.length ? 'Drag a unit to move it' : placeable && !enlarged ? 'Tap a unit in the list to place it' : null

  return (
    <>
      {header({ detail: { short: `${onBoard.length}/${groups.length}`, full: `${onBoard.length} of ${groups.length} units placed` } })}
      {/* A phone on its side has no height for a list under the map, so it stands beside it. */}
      <div className="flex min-h-0 flex-1 flex-col sideways:flex-row">
        <div
          ref={boardRef}
          className={cn(
            'relative flex min-h-[45%] flex-[5_1_0%] flex-col',
            enlarged && (showing || circle || ruling) && '[--board-foot:--spacing(14)] sideways:[--board-foot:0px]',
          )}
        >
          <BoardZoom touch={ruling ? rule : touch} handle={boardView}>
            {board(layer, true)}
          </BoardZoom>
          <div className="absolute top-2 right-2">{rangeButtons}</div>
          {/* All lie over the map rather than beside it, as none may move it. The note is in the list, unless that is put away. */}
          {planNote && enlarged ? (
            <div className="absolute top-2 right-15 left-2 rounded-md border border-edge bg-panel/95 px-3 py-2 text-sm sideways:hidden">
              {planNote}
            </div>
          ) : null}
          <Button
            variant="outline"
            size="icon"
            className="absolute bottom-2 left-2 size-11 bg-panel sideways:hidden"
            aria-label={enlarged ? 'Show the unit list' : 'Enlarge the map'}
            onClick={() => setEnlarged(!enlarged)}
          >
            {enlarged ? <Minimize2 /> : <Maximize2 />}
          </Button>
          <output className="pointer-events-none absolute inset-x-16 bottom-[calc(var(--board-foot,0px)+--spacing(2))] mx-auto w-fit rounded-md bg-panel/90 px-2.5 py-1.5 text-center text-xs text-bone empty:hidden">
            {dragged || ruling ? null : hint}
          </output>
        </div>
        <div
          className={cn(
            'relative flex min-h-0 flex-col sideways:w-1/2 sideways:flex-none sideways:border-l sideways:border-edge',
            enlarged ? 'flex-none' : 'flex-[3_1_6.25rem]',
          )}
        >
          <div className="flex h-11 shrink-0 items-center gap-3 border-b border-edge pr-3">
            <div className="min-w-0 flex-1">{keyLine}</div>
            {sightSwitch}
          </div>
          <FadedBody
            className={cn(
              'min-h-0 flex-1 auto-rows-max gap-3 pt-2 [&_[data-slot=button]]:min-h-10 [&_[data-slot=button]]:min-w-10 [&_[data-slot=input]]:min-h-10 [&_[data-slot=toggle-group-item]]:min-h-10',
              enlarged && 'hidden sideways:grid',
            )}
          >
            {planNote ? <div className="rounded-md border border-edge px-3 py-2 text-sm">{planNote}</div> : null}
            {unitList(
              <div className="flex gap-1">
                {placeAllButton}
                {clearButton}
              </div>,
            )}
            <section className="space-y-2 border-t border-edge pt-3">
              <h3 className="rubric text-base">Key</h3>
              {legend}
              {sightNote}
            </section>
          </FadedBody>
          {/* Under the list, so picking a unit moves nothing in it; over an enlarged map, which it would otherwise shrink. */}
          {ruling ? (
            <div className={pickedBar}>
              <p className="min-w-0 flex-1 text-sm font-semibold text-bone">{rulerText}</p>
              {putRulerAway}
            </div>
          ) : circle ? (
            <div className={pickedBar}>
              <p className="min-w-0 flex-1 text-sm font-semibold text-bone">{circle.range}" circle</p>
              <Button
                variant="outline"
                size="icon"
                className="size-11"
                aria-label={`Remove ${circle.range}" circle`}
                onClick={removeCircle}
              >
                <Trash2 />
              </Button>
            </div>
          ) : showing && selectedUnit && selected && selectedGroup ? (
            <div className={pickedBar}>
              <p className="line-clamp-2 min-w-0 flex-1 text-sm leading-tight font-semibold text-bone">
                {numberOf(selectedGroup)} · {selectedGroup.name}
              </p>
              {misplaced}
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
                className="ml-1 size-11"
                aria-label={`Take ${selectedGroup.name} off the board`}
                onClick={() => remove(selectedGroup)}
              >
                <Trash2 />
              </Button>
            </div>
          ) : null}
        </div>
      </div>
    </>
  )
}

/** Mounted with what it scrolls, as the planner outlives a switch between its layouts. */
function FadedBody(props: ComponentProps<typeof DialogBody>) {
  return <DialogBody {...props} {...useScrollEdges<HTMLDivElement>('y', '2rem')} />
}

const viewerOf = (at: Point, base: PlannedBase): SightInput['viewer'] => ({
  centre: { x: at.x, y: at.y },
  radius: { x: base.width / 2, y: base.depth / 2 },
})

/** Its room is kept while nothing is wrong, so a unit dragged in and out of a clash never moves what is around it. */
function MisplacedIcon({ outside, overlaps, apart, zone }: { outside: number; overlaps: number; apart: number; zone: string }) {
  const { open, onOpenChange, show } = usePressTooltip()
  const problems = [
    outside ? `${outside} ${outside === 1 ? 'model is' : 'models are'} not wholly in ${zone}` : null,
    overlaps ? `${overlaps} ${overlaps === 1 ? 'model stands' : 'models stand'} on another model or a wall` : null,
    apart ? `${apart} ${apart === 1 ? 'model is' : 'models are'} over 2" from the nearest of the unit or over 9" from another` : null,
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
  reveal,
  onPress,
  onToggle,
  onResize,
  touch,
}: {
  unit: PlannerUnit
  /** As the board numbers it. */
  number: number
  placed: boolean
  current: boolean
  /** Brings it into view: one picked on the board can be out of sight, while one pressed here must not move the list. */
  reveal: boolean
  /** Picks it on the board, or places it; absent where it can do neither. */
  onPress: (() => void) | undefined
  onToggle: () => void
  /** Given for a unit the roster doesn't hold, whose models the plan counts. */
  onResize: ((count: number) => void) | undefined
  touch: boolean
}) {
  const count = unit.bases?.length ?? 0
  const standIn = unit.bases?.some((base) => base.standIn)
  const row = useRef<HTMLLIElement>(null)
  useEffect(() => {
    if (reveal) row.current?.scrollIntoView({ block: 'nearest' })
  }, [reveal])
  return (
    <li
      ref={row}
      className={cn('-mx-2 flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-raised/60', current && 'bg-raised hover:bg-raised')}
    >
      <span className="readout w-5 shrink-0 text-right text-xs text-dim" aria-hidden>
        {number}
      </span>
      <button type="button" className="min-w-0 flex-1 px-1 text-left disabled:cursor-default" disabled={!onPress} onClick={onPress}>
        <span className={cn('block truncate text-sm', placed ? 'text-bone' : 'text-dim')} title={unit.name}>
          {unit.name}
        </span>
        <span className="block text-xs text-faint">
          {onResize ? <span className="block text-info">Not in your list</span> : null}
          {unit.bases?.length ? basesText(unit.bases) : unplaceable(unit)}
          {standIn ? <span className="text-discarded"> · base size not known, drawn on a stand-in</span> : null}
        </span>
      </button>
      {onResize ? (
        <Stepper
          label={`models in ${unit.name}`}
          countLabel={`${unit.name} models`}
          count={count}
          touch={touch}
          onRemove={count > 1 ? () => onResize(count - 1) : undefined}
          onAdd={count < PLAN_ADDED_MODELS_MAX ? () => onResize(count + 1) : undefined}
        />
      ) : null}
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

/** Where on the board, in its inches, a press on the screen lands. */
function boardPoint(layer: SVGGElement | null, event: { clientX: number; clientY: number }): Point {
  const matrix = layer?.getScreenCTM()
  if (!matrix) return { x: 0, y: 0 }
  const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
  return { x: point.x, y: point.y }
}

/** The middle of what shows of the board, in its inches, which can be zoomed or taller than the window. */
function seenMiddle(frame: HTMLElement | null, layer: SVGGElement | null, board: { width: number; height: number }): Point {
  if (!frame || !layer) return { x: board.width / 2, y: board.height / 2 }
  const box = frame.getBoundingClientRect()
  const view = frame.closest('[data-slot="dialog-body"]')?.getBoundingClientRect() ?? box
  const middle = boardPoint(layer, {
    clientX: (box.left + box.right) / 2,
    clientY: (Math.max(box.top, view.top) + Math.min(box.bottom, view.bottom)) / 2,
  })
  return { x: Math.min(board.width, Math.max(0, middle.x)), y: Math.min(board.height, Math.max(0, middle.y)) }
}

/** Beside any circle already there, as one drawn exactly over another can't be seen. */
function freeSpot(at: Point, circles: readonly PlannedCircle[], board: { width: number; height: number }): Point {
  const taken = circles.some((each) => Math.hypot(each.x - at.x, each.y - at.y) < 1)
  const next = { x: at.x + 2, y: at.y + 2 }
  return taken && next.x <= board.width && next.y <= board.height ? freeSpot(next, circles, board) : at
}

/** Drawn to scale in board inches. */
function PlannerLayer({
  placed,
  numbers,
  turn,
  marked,
  unitOf,
  side,
  one,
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
  /** The models, `pick-index`, that can't stand where they do. */
  marked: ReadonlySet<string>
  unitOf: (pick: number) => PlannerUnit | undefined
  side: string
  /** The model a drag moves, where it moves only one. */
  one: Selection | null
  /** The picks of the selected unit and those attached to it, drawn as selected together. */
  selectedPicks: readonly number[] | null
  layer: RefObject<SVGGElement | null>
  /** Selects the model and says which models a drag from it moves; absent where the board itself takes every press (`BoardTouch`). */
  onPick: ((at: Selection) => Moving) | undefined
  onMove: (moving: Moving, delta: Point) => void
}) {
  const drag = useRef<{ moving: Moving; last: Point; moved?: boolean } | null>(null)
  const oneAt = one && placed.find((unit) => unit.pick === one.pick)?.models[one.model]
  const oneBase = one && unitOf(one.pick)?.bases?.[one.model]
  const toBoard = (event: { clientX: number; clientY: number }) => boardPoint(layer.current, event)
  const end = () => {
    if (drag.current?.moved) requestNativeHaptic('selection')
    drag.current = null
  }
  useEffect(() => {
    return holdTouch(layer.current)
  })
  return (
    <g ref={layer}>
      {placed.flatMap((unit) =>
        unit.models.map((model, index) => {
          const base = unitOf(unit.pick)?.bases?.[index]
          if (!base) return null
          const inUnit = Boolean(selectedPicks?.includes(unit.pick))
          const misplaced = marked.has(`${unit.pick}-${index}`)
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
                requestNativeHaptic('selection')
              }}
              onPointerMove={(event) => {
                if (!drag.current) return
                const point = toBoard(event)
                onMove(drag.current.moving, { x: point.x - drag.current.last.x, y: point.y - drag.current.last.y })
                drag.current = { ...drag.current, last: point, moved: true }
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
                className={cn(sideFill(side), inUnit && 'fill-parchment stroke-bone')}
                strokeWidth={inUnit ? 0.16 : 0.08}
              />
              {/* Outside the base, so a selected model that can't stand here still shows it is selected. */}
              {misplaced ? (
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
      {/* Over its neighbours, which stand close enough to cover it, and outside the ring of one that can't stand there. */}
      {oneAt && oneBase ? (
        <g className="pointer-events-none" fill="none" transform={`translate(${oneAt.x} ${oneAt.y})`} data-one>
          <ellipse rx={oneBase.width / 2 + 0.62} ry={oneBase.depth / 2 + 0.62} className="stroke-void" strokeWidth=".5" />
          <ellipse rx={oneBase.width / 2 + 0.62} ry={oneBase.depth / 2 + 0.62} className="stroke-bone" strokeWidth=".26" />
        </g>
      ) : null}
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
