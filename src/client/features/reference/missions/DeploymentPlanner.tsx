import { Plus, Trash2, X } from 'lucide-react'
import { posthog } from 'posthog-js'
import { type Dispatch, memo, type ReactNode, type SetStateAction, useEffect, useId, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { cn } from '@/lib/utils'
import type { DeploymentPlacements } from '../../../../contracts/deploymentPlans'
import type { Point, TerrainGeometry } from '../../../../contracts/terrain'
import type { SightInput } from '../../../../core/deploymentSight'
import { DialogBody } from '../../../components/Dialog'
import { DisclosureChevron } from '../../../components/DisclosureChevron'
import { useMediaQuery } from '../../../useMediaQuery'
import { autoPlace, baseOfKey, boardShift, clashes, layoutWalls, type PlannedBase, type Wall, whollyWithin } from './deploymentPlanModel'
import type { SightAnswer, SightRequest } from './sight.worker'
import SightWorker from './sightWorker'
import { pointInPolygon, svgPoints } from './terrainGeometry'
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
/** Tailwind's `lg`, where the planner's controls move into a panel beside the board. */
const WIDE = '(min-width: 64rem)'

/**
 * The roster editor's planner: the player puts the roster's units into a deployment zone of one layout, each model on
 * its base to scale, and drags them about, and can shade the ground a selected model can't see. The plan lives with its
 * parent, which keeps it per layout.
 *
 * On a wide screen the controls sit in a panel beside the board, each scrolling on its own. On a phone the side comes
 * first, then the board, with the selected unit, a strip of the roster's units and the measurement menu just under it,
 * so the board stays near the top; the key and the full unit list follow.
 */
export function DeploymentPlanner({
  zones,
  boardSize = STRIKE_FORCE_BOARD,
  footprints = NO_FOOTPRINTS,
  geometry = null,
  board,
  measureRow,
  measureMenu,
  legend,
  units: roster,
  failed,
  plan,
  onPlan,
  renderSavedPlans,
}: {
  zones: Zone[]
  boardSize?: { width: number; height: number }
  /** Terrain footprints, which auto-placement keeps units off where the zone has room. */
  footprints?: readonly (readonly Point[])[]
  /** The layout's exact terrain, which sight needs; null where only a sketch of it is known. */
  geometry?: TerrainGeometry | null
  board: (overlay: ReactNode) => ReactNode
  measureRow: ReactNode
  measureMenu: ReactNode
  legend: ReactNode
  /** The roster's units, undefined until its price is in. */
  units: readonly PlannerUnit[] | undefined
  failed: boolean
  plan: DeploymentPlan
  onPlan: Dispatch<SetStateAction<DeploymentPlan>>
  /**
   * The roster's saved plans on this layout, where it has any to keep, given the placements the board shows: shown under
   * the selected unit, or under the board on a phone.
   */
  renderSavedPlans?: (placed: readonly Placed[]) => ReactNode
}) {
  const wide = useMediaQuery(WIDE)
  const [selected, setSelected] = useState<Selection | null>(null)
  const [dragOne, setDragOne] = useState(false)
  const [shade, setShade] = useState(false)
  const walls = useMemo(() => (geometry ? layoutWalls(geometry) : NO_WALLS), [geometry])
  const side = zones.some((each) => each.player === plan.side) ? plan.side : zones[0]!.player
  const stored = plan.units
  const setPlaced = (next: (current: Placed[]) => Placed[]) => onPlan((current) => ({ ...current, units: next(current.units) }))
  const zone = zones.find((each) => each.player === side) ?? zones[0]!
  const units = roster ?? NO_UNITS
  const unitOf = (pick: number) => units.find((unit) => unit.pick === pick)
  // An attached unit deploys and moves with the unit it joins, so the planner handles them as one.
  const groups = useMemo(() => plannerGroups(units), [units])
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
  const placed = stored.filter(fits)
  // An edit to the roster reprices it with other bases. A unit whose models no longer match, or that left the roster,
  // leaves the plan, so a placement no one will see again never takes room from auto-placement. Clear clears what's
  // kept unseen too.
  const unseen = stored.some((unit) => !fits(unit) && !pending(unit))
  useEffect(() => {
    if (unseen) setPlaced((current) => current.filter((unit) => fits(unit) || pending(unit)))
  })
  const isPlaced = (pick: number) => placed.some((unit) => unit.pick === pick)
  const groupComplete = (group: PlannerGroup) => isGroupComplete(group, isPlaced)
  const withoutGroup = (current: Placed[], group: PlannerGroup) =>
    current.filter((other) => !group.members.some((member) => member.pick === other.pick))
  // A list names a group; selecting it selects the first of its models on the board.
  const selectGroup = (group: PlannerGroup) =>
    setSelected({ pick: (group.members.find((member) => isPlaced(member.pick)) ?? group).pick, model: 0 })
  const clear = () => {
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
  const outsideNote =
    outside || overlaps ? (
      <>
        {outside ? (
          <p className="text-xs text-discarded">
            {outside} {outside === 1 ? 'model is' : 'models are'} not wholly in {zone.name}
          </p>
        ) : null}
        {overlaps ? (
          <p className="text-xs text-discarded">
            {overlaps} {overlaps === 1 ? 'model stands' : 'models stand'} on another model or a wall
          </p>
        ) : null}
      </>
    ) : null
  const selectedBase = selected ? selectedUnit?.bases?.[selected.model] : undefined
  const selectedAt = selected ? selectedModels?.[selected.model] : undefined
  const viewer: SightInput['viewer'] | null =
    selectedAt && selectedBase
      ? { centre: { x: selectedAt.x, y: selectedAt.y }, radius: { x: selectedBase.width / 2, y: selectedBase.depth / 2 } }
      : null
  // While dragging moves the whole unit, the shade is what no model of the unit sees; while it moves one model, what
  // that model sees.
  const viewers: SightInput['viewer'][] | null =
    viewer && dragOne
      ? [viewer]
      : groupModels.length
        ? groupModels.map(({ model, base }) => ({
            centre: { x: model.x, y: model.y },
            radius: { x: base.width / 2, y: base.depth / 2 },
          }))
        : null
  const selection = selected ? (dragOne ? `${selected.pick}:${selected.model}` : `${selectedGroup?.pick ?? selected.pick}`) : null
  // The shade follows the selection while it is dragged. Picking a model up selects it, so a drag that picks up another
  // unit moves the shade to the unit or model under the pointer: the shade always shows what is being placed.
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
  // Shown while the shade is on, not only once it is worked out: a note that went while another model's shade is worked
  // out would shorten the board's column and scroll a player at its foot up the dialog.
  const sightNote = sightOf ? (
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
  ) : null
  const dragToggle = (
    <ToggleGroup
      value={[dragOne ? 'model' : 'unit']}
      onValueChange={(value) => value[0] && setDragOne(value[0] === 'model')}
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
  const showing = Boolean(selected && selectedUnit?.bases && selectedModels)
  // Pinned at the top of the board's scroll, so a player can flip them while the board is scrolled to where the unit stands.
  // On a wide screen it also names the selection, which has the room; a phone names it in the card under the board.
  // A strip across the top of the board, from edge to edge of the dialog, that sticks where the dialog's padding begins.
  const strip =
    'sticky top-[calc(var(--gutter)*-1)] z-10 -mx-(--gutter) flex min-h-12 min-w-0 items-center justify-between gap-3 border-b border-edge bg-popover/95 px-(--gutter) py-2 backdrop-blur'
  const toolbar =
    showing && selectedUnit && selected ? (
      <div className={strip}>
        {wide ? (
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm">
              <span className="font-semibold text-bone">{(selectedGroup ?? selectedUnit).name}</span>{' '}
              <span className="text-xs text-dim">
                · {modelText(selectedGroup ?? selectedUnit, selectedGroup ? groupIndex : selected.model)}
              </span>
            </p>
            {outsideNote}
          </div>
        ) : null}
        {sightSwitch}
        {dragToggle}
        {wide ? (
          <Button variant="ghost" size="icon-sm" aria-label="Deselect" onClick={() => setSelected(null)}>
            <X />
          </Button>
        ) : null}
      </div>
    ) : wide ? (
      <div className={strip}>
        <p className="text-sm text-dim">Place a unit, then tap one of its models to move it.</p>
      </div>
    ) : null

  const layer = (
    <>
      {/* Mounted only while the shade is on, so turning it off forgets the shade and turning it on never shows an old one. */}
      {sightOf && geometry && selection ? (
        <LiveSight geometry={geometry} board={boardSize} selection={selection} viewers={sightOf} />
      ) : null}
      <PlannerLayer
        placed={placed}
        clashing={clashing}
        unitOf={unitOf}
        side={side}
        selected={selected}
        selectedPicks={selectedGroup ? selectedGroup.members.map((member) => member.pick) : null}
        onPick={(pick, model): Moving => {
          setSelected({ pick, model })
          if (dragOne) return [{ pick, models: new Set([model]) }]
          return (groupOf(pick)?.members ?? []).flatMap((member) => {
            const down = placed.find((each) => each.pick === member.pick)
            return down ? [{ pick: member.pick, models: new Set(down.models.map((_, index) => index)) }] : []
          })
        }}
        onMove={move}
      />
    </>
  )
  const changeSide = (next: string) => {
    onPlan({ side: next, units: [] })
    setSelected(null)
  }
  const sideSelect =
    zones.length > 1 ? (
      <Select
        items={zones.map((each) => ({ value: each.player, label: each.name }))}
        value={side}
        onValueChange={(next) => typeof next === 'string' && changeSide(next)}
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
    ) : null
  const placeAllButton = (
    <Button
      variant="outline"
      size="sm"
      onClick={placeAll}
      // Until every unit's bases are in, Place all would skip the ones still loading.
      disabled={groups.some((group) => group.bases === undefined) || !groups.some((group) => group.bases?.length)}
    >
      Place all
    </Button>
  )
  const clearButton = (
    <Button variant="ghost" size="sm" onClick={clear} disabled={!stored.length}>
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
              placed={groupComplete(unit)}
              current={selectedGroup === unit}
              onSelect={() => selectGroup(unit)}
              onToggle={() => (groupComplete(unit) ? remove(unit) : place(unit))}
            />
          ))}
        </ul>
      ) : (
        <p className="py-1 text-xs text-dim">{empty}</p>
      )}
    </section>
  )
  const unitList = (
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
      {failed && !roster ? (
        <p className="py-2 text-sm text-dim">This roster’s units could not be loaded. Try again shortly.</p>
      ) : !roster ? (
        <p className="py-2 text-sm text-dim">Loading the roster’s units…</p>
      ) : !units.length ? (
        <p className="py-2 text-sm text-dim">This roster has no units to place.</p>
      ) : (
        <>
          {/* Once every unit is down, an empty To place group only pushes the list down. */}
          {toPlace.length || !onBoard.length ? unitGroup('To place', toPlace, 'Every unit is on the board.') : null}
          {unitGroup('On the board', onBoard, 'Nothing placed yet.')}
        </>
      )}
    </section>
  )

  if (wide)
    return (
      // Board and panel each scroll on their own, so a long unit list never scrolls the board away.
      <div className="grid min-h-0 flex-auto grid-cols-[minmax(0,1fr)_18rem] grid-rows-[minmax(0,1fr)]">
        <DialogBody>
          <div className="grid min-w-0 gap-4">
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
          {unitList}
        </DialogBody>
      </div>
    )

  return (
    <DialogBody>
      {/* One grid child: the dialog body shrinks a row whose child clips its overflow, which would squash the board. */}
      <div className="grid min-w-0 gap-4">
        {sideSelect ? (
          <div className="flex min-w-0 items-center gap-2">
            <span className="shrink-0 text-xs text-dim">Deploy in</span>
            <div className="min-w-0 flex-1">{sideSelect}</div>
          </div>
        ) : null}
        <div>
          {toolbar}
          <BoardZoom>{board(layer)}</BoardZoom>
        </div>
        {showing && selectedUnit && selected ? (
          // A grid item sizes to its content by default, and the card's one-line name would widen the whole column.
          <div className="min-w-0 space-y-1">
            <div className="flex min-w-0 items-center gap-2 rounded-lg border border-edge bg-panel py-1 pr-1 pl-3">
              <p className="min-w-0 flex-1 truncate text-sm">
                <span className="font-semibold text-bone">{(selectedGroup ?? selectedUnit).name}</span>{' '}
                <span className="text-xs text-dim">· {baseText(selectedUnit.bases![selected.model]?.key ?? 'stand-in')}</span>
              </p>
              <Button variant="ghost" size="icon-sm" aria-label="Deselect" onClick={() => setSelected(null)}>
                <X />
              </Button>
            </div>
            {outsideNote}
            {sightNote}
          </div>
        ) : null}
        {groups.length ? (
          // Swiped sideways: one press places a unit, or picks out one already down.
          <ul className="no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1" aria-label="Units to place or select">
            {groups.map((unit) => {
              const down = groupComplete(unit)
              return (
                <li key={unit.pick} className="shrink-0">
                  <Button
                    variant="outline"
                    size="sm"
                    aria-pressed={selectedGroup === unit}
                    disabled={!down && !unit.bases?.length}
                    onClick={() => (down ? selectGroup(unit) : place(unit))}
                    className={cn('max-w-44', selectedGroup === unit && 'border-parchment/60 bg-parchment/12 text-parchment')}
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
          <span className="flex-1" />
          {placeAllButton}
          {clearButton}
        </div>
        {renderSavedPlans?.(placed)}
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
    <li className={cn('-mx-2 flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-raised/60', current && 'bg-raised hover:bg-raised')}>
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
  clashing,
  unitOf,
  side,
  selected,
  selectedPicks,
  onPick,
  onMove,
}: {
  placed: Placed[]
  /** The models, `pick-index`, standing on another model's base or a wall. */
  clashing: ReadonlySet<string>
  unitOf: (pick: number) => PlannerUnit | undefined
  side: string
  selected: Selection | null
  /** The picks of the selected unit and those attached to it, drawn as selected together. */
  selectedPicks: readonly number[] | null
  /** Selects the model and says which models a drag from it moves. */
  onPick: (pick: number, model: number) => Moving
  onMove: (moving: Moving, delta: Point) => void
}) {
  const layer = useRef<SVGGElement>(null)
  const drag = useRef<{ moving: Moving; last: Point } | null>(null)
  const toBoard = (event: { clientX: number; clientY: number }) => {
    const matrix = layer.current?.getScreenCTM()
    if (!matrix) return { x: 0, y: 0 }
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
    return { x: point.x, y: point.y }
  }
  const end = () => {
    drag.current = null
  }
  useEffect(() => {
    const element = layer.current
    if (!element) return
    // A phone takes `touch-action` from the board's <svg>, not the bases in it, so a finger dragging a base would scroll
    // the dialog too and cancel the drag. Every shape in this layer is a base, so a touch on it never scrolls; it has to
    // be a non-passive listener.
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
              style={{ touchAction: 'none' }}
              onPointerDown={(event) => {
                // The board's pan and pinch never take a press that lands on a base.
                event.stopPropagation()
                event.currentTarget.setPointerCapture(event.pointerId)
                drag.current = { moving: onPick(unit.pick, index), last: toBoard(event) }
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
    </g>
  )
}

/**
 * Sight workers for one layout and what they have answered so far: each model of the selection has a slot holding its
 * latest sight and the ask it answers.
 */
type SightChannel = {
  workers: Worker[]
  geometry: TerrainGeometry
  /** The selection, board and number of models the slots are for. A change empties them. */
  key: string
  selection: string
  /** The latest ask. */
  ask: number
  /** The first ask for the current key: answers to older asks are for something else. */
  since: number
  slots: ({ ask: number; polygons: Point[][] | null } | undefined)[]
  /** The ask each model was last taken up for. A worker finishes the model it has taken up, so its sight is on the way. */
  begun: number[]
  /** The animation frame that shows the answers in so far, while one is due. */
  frame: number | null
}

/**
 * How many workers share a unit's sight. Each model's sight is worked out on its own, so a large unit splits across
 * them; one core stays free for the page.
 */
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
  // The models whose sight is oldest go first, so a run of moves that cuts each batch short still reaches every model. A
  // model already in a worker's hands counts as fresh, or each move made meanwhile would put it first again.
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
 * The shade of what none of `viewers`, the models `selection` names, can see. One sight run takes far longer than a
 * frame on a phone, so it runs in workers, split between them by model, and a dragged model moves with the pointer
 * while it does. Each model's sight comes back as it is done, so the shade fills in model by model, and a move drops
 * what the workers have left of the last positions once the model in hand is done. Until a model's new sight is in,
 * the shade keeps its last one.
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
        // A worker that can't start, or can't take the layout, never answers. Drop them all, so the next move starts
        // new ones and asks again; the shade stays off meanwhile.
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

/** Darkens the board but for the ground the selection sees: one polygon per point of each base that sight starts from. */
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
