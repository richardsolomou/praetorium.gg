import type { Point } from '../../../../contracts/terrain'
import type { Measure } from './deploymentPlanModel'

const INK = 'var(--color-measure-edges)'

/** A measured line with a tick at each inch, and its length written beside it. */
export function PlannerRuler({ measure: { from, to, length }, turn, labelSize }: { measure: Measure; turn: number; labelSize: number }) {
  const drawn = Math.hypot(to.x - from.x, to.y - from.y)
  const along = drawn ? { x: (to.x - from.x) / drawn, y: (to.y - from.y) / drawn } : { x: 1, y: 0 }
  const tick = (at: Point, half: number) =>
    `M${at.x - along.y * half} ${at.y + along.x * half}L${at.x + along.y * half} ${at.y - along.x * half}`
  const inches = Array.from({ length: Math.ceil(length) - 1 }, (_, index) =>
    tick({ x: from.x + along.x * (index + 1), y: from.y + along.y * (index + 1) }, 0.22),
  )
  const line = [`M${from.x} ${from.y}L${to.x} ${to.y}`, tick(from, 0.6), tick(to, 0.6), ...inches].join('')
  return (
    <g data-ruler className="pointer-events-none" strokeLinecap="round">
      <path d={line} className="stroke-void" strokeWidth=".42" />
      <path d={line} stroke={INK} strokeWidth=".16" />
      <text
        transform={`translate(${(from.x + to.x) / 2 - along.y * labelSize} ${(from.y + to.y) / 2 + along.x * labelSize}) rotate(${turn})`}
        fontSize={labelSize}
        textAnchor="middle"
        dominantBaseline="central"
        fill={INK}
        className="stroke-void font-bold select-none"
        strokeWidth={labelSize / 5}
        paintOrder="stroke"
      >
        {inchesText(length)}
      </text>
    </g>
  )
}

/** Rounded up, so a length never reads as within a distance it passes by more than a hundred-thousandth of an inch. */
export const inchesText = (length: number) => `${(Math.max(0, Math.ceil(length * 10 - 1e-4)) / 10).toFixed(1)}"`
