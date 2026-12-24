import { Link } from '@tanstack/react-router'
import { useEffect, useRef } from 'react'
import { Button } from '@/components/ui/button'
import { buttonClass } from '../../components/buttonClass'
import { Problem } from '../../components/Problem'
import { SectionHeading } from '../../components/SectionHeading'
import { errorMessage } from '../../queryClient'
import { PHASE_TITLES, PhaseIcon } from '../simulator/CombatControls'
import { formatCombatValue } from '../simulator/CombatValue'
import { closeGuess, type DrillAnswer, guessVerdict } from './drill'
import { DrillScale, GuessMark } from './DrillScale'

/** Starting another drill with the same roster, which opens it afresh. */
type DrillAgain = { start: () => void; pending: boolean; error: Error | null }

/** A finished drill: how many guesses were close, which way the others fell, and every attack on its own scale. */
export function DrillResults({ answers, again }: { answers: readonly DrillAnswer[]; again: DrillAgain }) {
  const summary = useRef<HTMLElement>(null)
  useEffect(() => {
    if (document.activeElement === document.body) summary.current?.focus({ preventScroll: true })
  }, [])
  const verdicts = answers.map(({ guess, question }) => guessVerdict(guess, question.result.meanDamage))
  const count = (verdict: (typeof verdicts)[number]) => verdicts.filter((given) => given === verdict).length
  const miss = answers.reduce((total, { guess, question }) => total + Math.abs(guess - question.result.meanDamage), 0) / answers.length
  return (
    <div className="space-y-5">
      <section ref={summary} tabIndex={-1} aria-label="Results" className="flex flex-wrap items-end justify-between gap-4 outline-none">
        <div className="flex gap-4 sm:gap-6">
          <p>
            <span className="figure block text-3xl leading-none text-bone">
              {count('Close')}
              <span className="text-xl text-faint">/{answers.length}</span>
            </span>
            <span className="mt-1 block text-xs whitespace-nowrap text-dim">close guesses</span>
          </p>
          {(['Too high', 'Too low'] as const).map((verdict) => (
            <p key={verdict} className="self-end">
              <span className="figure block text-lg leading-none text-bone">{count(verdict)}</span>
              <span className="mt-1 block text-xs whitespace-nowrap text-dim">{verdict.toLowerCase()}</span>
            </p>
          ))}
          <p className="self-end">
            <span className="figure block text-lg leading-none text-bone">{miss.toFixed(1)}</span>
            <span className="mt-1 block text-xs text-dim">wounds off on average</span>
          </p>
        </div>
        <div className="flex gap-2 max-sm:w-full max-sm:*:h-11 max-sm:*:flex-1">
          <Link to="/simulator/practice" search={{}} className={buttonClass({ variant: 'outline' })}>
            Change roster
          </Link>
          <Button disabled={again.pending} onClick={again.start}>
            {again.pending ? 'Opening roster…' : 'Practise again'}
          </Button>
        </div>
      </section>
      {again.error ? <Problem>{errorMessage(again.error)}</Problem> : null}
      <section aria-label="Every attack">
        <SectionHeading
          title="Every attack"
          className="mb-1"
          detail={
            <span className="flex items-center gap-3 text-xs font-normal text-dim">
              <span className="flex items-center gap-1.5">
                <span aria-hidden className="h-3 w-0.5 bg-bone" />
                average
              </span>
              <span className="flex items-center gap-1.5">
                <GuessMark /> your guess
              </span>
            </span>
          }
        />
        <ul className="divide-y divide-edge border-y border-edge">
          {answers.map(({ question, guess }) => {
            const { attacker, defender, phase, result, simulator } = question
            const close = closeGuess(guess, result.meanDamage)
            return (
              <li key={question.id} className="py-3 text-sm">
                <div className="flex items-start gap-3">
                  <span className="min-w-0 flex-1 break-words">
                    <PhaseIcon phase={phase} className="mr-1.5 inline size-3.5 align-[-0.125em]" />
                    <span className="sr-only">{PHASE_TITLES[phase]}: </span>
                    {attacker.name} <span className="text-dim">into</span> {defender.name}
                  </span>
                  <span className={`shrink-0 font-semibold ${close ? 'text-achieved' : 'text-bone'}`}>
                    {guessVerdict(guess, result.meanDamage)}
                  </span>
                </div>
                <DrillScale question={question} guess={guess} slim />
                <p className="readout mt-2 flex flex-wrap justify-between gap-x-3 text-xs text-dim">
                  <span>
                    <span className="text-bone">{formatCombatValue(result, 'meanDamage')}</span> of {defender.wounds} wounds, you said{' '}
                    <span className="text-bone">{guess}</span>
                  </span>
                  {simulator ? (
                    <Link
                      to="/simulator"
                      search={{ s: simulator }}
                      aria-label={`Open ${attacker.name} into ${defender.name} in the simulator`}
                      className="relative text-info underline after:absolute after:-inset-3"
                    >
                      Open in the simulator
                    </Link>
                  ) : null}
                </p>
              </li>
            )
          })}
        </ul>
      </section>
    </div>
  )
}
