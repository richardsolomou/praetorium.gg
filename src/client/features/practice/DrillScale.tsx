import { closeRange, type DrillQuestion } from './drill'

/**
 * How likely the target is to lose each number of wounds, from none to all it has, with the average and the guess on
 * the same scale the guess was made on. `slim` leaves only the marks, for a list of attacks.
 */
export function DrillScale({
  question: { defender, result },
  guess,
  slim = false,
}: {
  question: DrillQuestion
  guess: number
  slim?: boolean
}) {
  const steps = defender.wounds + 1
  const at = (wounds: number) => `${((wounds + 0.5) / steps) * 100}%`
  const likeliest = Math.max(...result.damage)
  const close = closeRange(result.meanDamage, defender.wounds)
  return (
    <div aria-hidden className={`relative border-b border-runner ${slim ? 'h-3' : 'h-12'}`}>
      {slim ? null : (
        <svg viewBox={`0 0 ${steps} 1`} preserveAspectRatio="none" className="absolute inset-0 size-full fill-runner-hi">
          {result.damage.map((chance, wounds) =>
            chance > 0 ? (
              // A result's place in the distribution is what it is.
              // oxlint-disable-next-line react/no-array-index-key
              <rect key={wounds} x={wounds + 0.08} width={0.84} y={1 - chance / likeliest} height={chance / likeliest} />
            ) : null,
          )}
        </svg>
      )}
      <span
        className="absolute -bottom-px h-[3px] bg-achieved"
        style={{ left: `${(close.from / steps) * 100}%`, right: `${100 - ((close.to + 1) / steps) * 100}%` }}
      />
      <span className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-bone" style={{ left: at(result.meanDamage) }} />
      <GuessMark className="absolute -bottom-px -translate-x-1/2 translate-y-1/2 ring-2 ring-panel" style={{ left: at(guess) }} />
    </div>
  )
}

/** The guess on a scale, and beside the words that name it. */
export const GuessMark = ({ className = '', style }: { className?: string; style?: { left: string } }) => (
  <span aria-hidden className={`inline-block size-2.5 rounded-full border-2 border-bone bg-panel ${className}`} style={style} />
)
