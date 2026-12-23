import { Link } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { WeaponProfiles } from '../../components/DatasheetProfiles'
import { DisclosureChevron } from '../../components/DisclosureChevron'
import { SectionHeading } from '../../components/SectionHeading'
import { Stepper } from '../../components/Stepper'
import { countLabel } from '../../text'
import { CombatDefences } from '../simulator/CombatDefences'
import { CombatHistogram } from '../simulator/CombatHistogram'
import { chanceLabel, formatCombatValue } from '../simulator/CombatValue'
import { PHASE_TITLES, PhaseIcon } from '../simulator/CombatControls'
import { closeGuess, type DrillQuestion } from './drill'

const modelsOf = ({ models, companions = [] }: DrillQuestion['attacker']['unit']) =>
  companions.reduce((total, member) => total + member.models, models)

/** One attack to estimate, and once guessed, what the simulator makes of it. */
export function DrillRound({
  question,
  guess,
  last,
  onGuess,
  onNext,
}: {
  question: DrillQuestion
  guess: number | undefined
  last: boolean
  onGuess: (guess: number) => void
  onNext: () => void
}) {
  const { attacker, defender, phase, result } = question
  const [draft, setDraft] = useState(0)
  const next = useRef<HTMLButtonElement>(null)
  const answered = guess !== undefined
  useEffect(() => {
    if (answered) next.current?.focus({ preventScroll: true })
  }, [answered])
  return (
    <div className="space-y-5">
      <section aria-label="Attacker">
        <SectionHeading
          title={attacker.name}
          className="mb-1"
          detail={
            <span className="flex items-center gap-1.5 text-sm font-normal whitespace-nowrap text-dim">
              <PhaseIcon phase={phase} className="size-4" />
              {PHASE_TITLES[phase]} · {countLabel(modelsOf(attacker.unit), 'model')}
            </span>
          }
        />
        <div className="phone-bleed border-y border-edge bleed-px-0">
          <WeaponProfiles
            weapons={attacker.weapons.map(({ profile, count }) => ({ ...profile, count }))}
            rules={attacker.unit.sheet.keywordRules ?? []}
            embedded
          />
        </div>
      </section>
      <section aria-label="Defender">
        <SectionHeading
          title={defender.name}
          className="mb-1"
          detail={<span className="text-sm font-normal whitespace-nowrap text-dim">{countLabel(modelsOf(defender.unit), 'model')}</span>}
        />
        <p className="mb-2 text-xs text-dim">
          From{' '}
          <Link to="/rosters/winning/$listId" params={{ listId: defender.list.id }} className="text-info underline">
            {defender.list.name}
          </Link>
          , {defender.list.event}
        </p>
        <CombatDefences unit={defender.unit} />
      </section>
      <section
        aria-label="Your guess"
        className="sticky bottom-16 z-20 rounded-lg border border-edge bg-panel p-3 shadow-lifted min-[860px]:bottom-0 sm:p-4"
      >
        {answered ? (
          <>
            <DrillAnswerPanel question={question} guess={guess} />
            <div className="mt-3 flex items-center justify-between gap-2">
              <details className="group/chances min-w-0 text-xs text-dim open:w-full">
                <summary className="flex min-h-8 cursor-pointer list-none items-center gap-1.5 outline-none hover:text-bone focus-visible:ring-2 focus-visible:ring-primary [&::-webkit-details-marker]:hidden">
                  <DisclosureChevron className="size-3.5" />
                  Chance of each result
                </summary>
                <div className="pt-2">
                  <CombatHistogram distribution={result.damage} />
                </div>
              </details>
              <Button ref={next} className="h-11 shrink-0 self-end sm:h-9" onClick={onNext}>
                {last ? 'See results' : 'Next attack'}
              </Button>
            </div>
          </>
        ) : (
          <>
            <p className="text-sm">
              Average wounds lost <span className="text-dim">out of {defender.wounds}</span>
            </p>
            <div className="mt-2 flex items-center justify-between gap-3">
              <Stepper
                touch
                label="wounds"
                count={draft}
                countLabel="Wounds guessed"
                choices={Array.from({ length: defender.wounds + 1 }, (_, wounds) => wounds)}
                onChoose={setDraft}
                onRemove={draft > 0 ? () => setDraft((wounds) => Math.max(0, wounds - 1)) : undefined}
                onAdd={draft < defender.wounds ? () => setDraft((wounds) => Math.min(defender.wounds, wounds + 1)) : undefined}
              />
              <Button className="h-11 px-6" onClick={() => onGuess(draft)}>
                Check
              </Button>
            </div>
          </>
        )}
      </section>
    </div>
  )
}

function DrillAnswerPanel({ question: { result }, guess }: { question: DrillQuestion; guess: number }) {
  const close = closeGuess(guess, result.meanDamage)
  return (
    <output className="flex items-end gap-x-4 sm:gap-x-5">
      <span>
        <span className="figure block text-3xl leading-none text-bone">{formatCombatValue(result, 'meanDamage')}</span>
        <span className="mt-1 block text-xs text-dim">average</span>
      </span>
      <span>
        <span className="figure block text-lg leading-none text-bone">{guess}</span>
        <span className="mt-1 block text-xs text-dim">your guess</span>
      </span>
      <span>
        <span className="figure block text-lg leading-none text-bone">{chanceLabel(result.wipe)}</span>
        <span className="mt-1 block text-xs text-dim">destroyed</span>
      </span>
      <span className={`ml-auto text-sm font-semibold whitespace-nowrap ${close ? 'text-achieved' : 'text-dim'}`}>
        {close ? 'Close' : guess > result.meanDamage ? 'Too high' : 'Too low'}
      </span>
    </output>
  )
}
