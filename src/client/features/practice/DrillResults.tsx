import { Link } from '@tanstack/react-router'
import { Button } from '@/components/ui/button'
import { Problem } from '../../components/Problem'
import { SectionHeading } from '../../components/SectionHeading'
import { errorMessage } from '../../queryClient'
import { signedLabel } from '../../text'
import { PHASE_TITLES } from '../simulator/CombatControls'
import { formatCombatValue } from '../simulator/CombatValue'
import { closeGuess, type DrillAnswer } from './drill'

/** Starting another drill with the same roster, which opens it afresh. */
export type DrillAgain = { start: () => void; pending: boolean; error: Error | null }

/** A finished drill: how many guesses were close, and every attack with how far its guess fell. */
export function DrillResults({
  answers,
  close,
  again,
  onLeave,
}: {
  answers: readonly DrillAnswer[]
  close: number
  again: DrillAgain
  onLeave: () => void
}) {
  const miss = answers.reduce((total, { guess, question }) => total + Math.abs(guess - question.result.meanDamage), 0) / answers.length
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex gap-6">
          <p>
            <span className="figure block text-3xl leading-none text-bone">
              {close}
              <span className="text-xl text-faint">/{answers.length}</span>
            </span>
            <span className="mt-1 block text-xs text-dim">close guesses</span>
          </p>
          <p>
            <span className="figure block text-3xl leading-none text-bone">{miss.toFixed(1)}</span>
            <span className="mt-1 block text-xs text-dim">wounds off on average</span>
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={onLeave}>
            Change roster
          </Button>
          <Button disabled={again.pending} onClick={again.start}>
            {again.pending ? 'Opening roster…' : 'Practise again'}
          </Button>
        </div>
      </div>
      {again.error ? <Problem>{errorMessage(again.error)}</Problem> : null}
      <section aria-label="Every attack">
        <SectionHeading title="Every attack" />
        <ul className="divide-y divide-edge border-y border-edge">
          {answers.map(({ question, guess }) => {
            const { attacker, defender, phase, result, simulator } = question
            return (
              <li key={question.id} className="flex items-center gap-3 py-2.5 text-sm">
                <span className="min-w-0 flex-1">
                  <span className="block break-words">
                    {attacker.name} <span className="text-dim">into</span> {defender.name}
                  </span>
                  <span className="block text-xs text-dim">
                    {PHASE_TITLES[phase]}
                    {simulator ? (
                      <>
                        {' · '}
                        <Link to="/simulator" search={{ s: simulator }} className="text-info underline">
                          Open in the simulator
                        </Link>
                      </>
                    ) : null}
                  </span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="readout block">
                    {formatCombatValue(result, 'meanDamage')} <span className="text-xs text-dim">you said {guess}</span>
                  </span>
                  <span className={`readout block text-xs ${closeGuess(guess, result.meanDamage) ? 'text-achieved' : 'text-dim'}`}>
                    {closeGuess(guess, result.meanDamage)
                      ? 'Close'
                      : `${signedLabel(Number((guess - result.meanDamage).toFixed(1)))} wounds`}
                  </span>
                </span>
              </li>
            )
          })}
        </ul>
      </section>
    </div>
  )
}
