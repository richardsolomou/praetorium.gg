import { type PointerEvent, useEffect, useId, useRef } from 'react'
import type { PlanRange } from '../../../../contracts/deploymentPlans'
import type { Point } from '../../../../contracts/terrain'
import { requestNativeHaptic } from '../../../nativeBridge'
import { type PlacedBase, rangeOutline } from './deploymentPlanModel'
import { svgPoints } from './terrainGeometry'

const LINE = 0.18

/**
 * A phone takes `touch-action` from the board's <svg>, not from what is in it, so only a non-passive listener stops a finger that
 * drags something on the board from scrolling the dialog.
 */
export function holdTouch(element: SVGElement | null) {
  const hold = (event: TouchEvent) => {
    if (event.cancelable) event.preventDefault()
  }
  element?.addEventListener('touchstart', hold, { passive: false })
  return () => element?.removeEventListener('touchstart', hold)
}
/** Room past every board for a range that reaches over its edge. */
const AROUND = { x: -50, y: -50, width: 300, height: 300 }

export type PlannedCircle = Point & { range: PlanRange }

/** Which way the foot of the board as drawn lies, in the board's own inches; `turn` is the one that stands words upright. */
const footward = (turn: number): Point => ({
  x: -Math.round(Math.sin((turn * Math.PI) / 180)),
  y: Math.round(Math.cos((turn * Math.PI) / 180)),
})

/** Where a circle's label stands: at its foot as drawn, or at its top where that is off the board. */
export const circleLabel = ({ x, y, range }: PlannedCircle, turn: number, board: { width: number; height: number }): Point => {
  const foot = footward(turn)
  const at = { x: x + foot.x * range, y: y + foot.y * range }
  const off = at.x < 0 || at.x > board.width || at.y < 0 || at.y > board.height
  return off ? { x: x - foot.x * range, y: y - foot.y * range } : at
}

function RangeLabel({ at, turn, size, range }: { at: Point; turn: number; size: number; range: PlanRange }) {
  return (
    <text
      transform={`translate(${at.x} ${at.y}) rotate(${turn})`}
      fontSize={size}
      textAnchor="middle"
      dominantBaseline="central"
      className="fill-bone stroke-void font-bold select-none"
      strokeWidth={size / 6}
      paintOrder="stroke"
    >
      {range}"
    </text>
  )
}

const reached = ({ at, base }: PlacedBase, index: number, range: number) =>
  base.width === base.depth ? (
    <circle key={index} cx={at.x} cy={at.y} r={base.width / 2 + range} />
  ) : (
    <polygon key={index} points={svgPoints(rangeOutline(base, range))} transform={`translate(${at.x} ${at.y})`} />
  )

/** What stands within a unit's range, as one outline round all of its models. */
export function UnitRange({
  models,
  range,
  turn,
  labelSize,
}: {
  models: readonly PlacedBase[]
  range: PlanRange
  turn: number
  labelSize: number
}) {
  const id = `planner-range-${useId().replaceAll(':', '')}`
  const foot = footward(turn)
  const reachOf = ({ base }: PlacedBase) => (foot.x ? base.width : base.depth) / 2 + range
  const along = (model: PlacedBase) => model.at.x * foot.x + model.at.y * foot.y + reachOf(model)
  const lowest = models.reduce((found, model) => (along(model) > along(found) ? model : found))
  return (
    <g className="pointer-events-none">
      <mask id={id} maskUnits="userSpaceOnUse" {...AROUND}>
        <rect {...AROUND} fill="white" />
        <g fill="black">{models.map((model, index) => reached(model, index, range - LINE))}</g>
      </mask>
      <g className="fill-bone" opacity=".14">
        {models.map((model, index) => reached(model, index, range))}
      </g>
      <g className="fill-bone" mask={`url(#${id})`}>
        {models.map((model, index) => reached(model, index, range))}
      </g>
      <RangeLabel
        at={{ x: lowest.at.x + foot.x * reachOf(lowest), y: lowest.at.y + foot.y * reachOf(lowest) }}
        turn={turn}
        size={labelSize}
        range={range}
      />
    </g>
  )
}

/** A circle measured from its middle, and what holds it. */
export function RangeCircle({ current, ...held }: Parameters<typeof CircleHandle>[0] & { current: boolean }) {
  const { x, y, range } = held.circle
  return (
    <g data-circle>
      <circle
        cx={x}
        cy={y}
        r={range - LINE / 2}
        className="pointer-events-none fill-bone/14 stroke-bone"
        strokeWidth={current ? LINE * 2 : LINE}
      />
      <CircleHandle {...held} />
    </g>
  )
}

/** Holds a circle by its middle or by its label, as a large base can cover the middle. */
export function CircleHandle({
  circle,
  label,
  turn,
  labelSize,
  toBoard,
  onPick,
  onMove,
}: {
  circle: PlannedCircle
  label: Point
  turn: number
  labelSize: number
  toBoard: (event: PointerEvent) => Point
  /** Absent where the board itself takes every press. */
  onPick: (() => void) | undefined
  onMove: (delta: Point) => void
}) {
  const element = useRef<SVGGElement>(null)
  useEffect(() => holdTouch(element.current), [])
  // Only the first finger down drags a circle: a second can land on the other hold of the same one, or pick another mid-drag.
  const drag = useRef<{ pointer: number; last: Point; moved?: boolean } | null>(null)
  const end = (event: PointerEvent) => {
    if (drag.current?.pointer !== event.pointerId) return
    if (drag.current.moved) requestNativeHaptic('selection')
    drag.current = null
  }
  return (
    <g
      ref={element}
      data-hold
      className="cursor-grab"
      style={{ touchAction: 'none' }}
      onPointerDown={(event) => {
        if (!onPick) return
        event.stopPropagation()
        if (!event.isPrimary) return
        event.currentTarget.setPointerCapture(event.pointerId)
        drag.current = { pointer: event.pointerId, last: toBoard(event) }
        onPick()
        requestNativeHaptic('selection')
      }}
      onPointerMove={(event) => {
        if (drag.current?.pointer !== event.pointerId) return
        const point = toBoard(event)
        onMove({ x: point.x - drag.current.last.x, y: point.y - drag.current.last.y })
        drag.current = { ...drag.current, last: point, moved: true }
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
    >
      <title>{`${circle.range}" circle`}</title>
      <circle cx={circle.x} cy={circle.y} r="1.3" fill="transparent" />
      <circle cx={label.x} cy={label.y} r="1.3" fill="transparent" />
      <path d={`M${circle.x - 0.8} ${circle.y}h1.6M${circle.x} ${circle.y - 0.8}v1.6`} className="stroke-bone" strokeWidth=".2" />
      <RangeLabel at={label} turn={turn} size={labelSize} range={circle.range} />
    </g>
  )
}
