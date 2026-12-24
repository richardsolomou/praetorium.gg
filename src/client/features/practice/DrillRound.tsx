import { Link } from '@tanstack/react-router'
import { useEffect, useRef, useState, type ReactNode } from 'react'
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
import { closeGuess, closeRange, type DrillQuestion, guessVerdict } from './drill'
import { DrillScale, GuessMark } from './DrillScale'

const modelsOf = ({ models, companions = [] }: DrillQuestion['attacker']['unit']) =>
  companions.reduce((total, member) => total + member.models, models)

/** One attack to estimate, and once guessed, what the simulator makes of it. */
export function DrillRound({
  question,
  guess,
  last,
  keepFocus,
  onGuess,
  onNext,
}: {
  question: DrillQuestion
  guess: number | undefined
  last: boolean
  /** Whether a press brought this attack up, so the focus that press lost moves to its guess. */
  keepFocus: boolean
  onGuess: (guess: number) => void
  onNext: () => void
}) {
  const { attacker, defender, phase, result } = question
  const [draft, setDraft] = useState(0)
  const slider = useRef<HTMLInputElement>(null)
  const next = useRef<HTMLButtonElement>(null)
  const answered = guess !== undefined
  // Each step removes the button that was pressed, so the keyboard would otherwise start again from the top of the page.
  useEffect(() => {
    if (document.activeElement !== document.body) return
    if (answered) next.current?.focus({ preventScroll: true })
    else if (keepFocus) slider.current?.focus({ preventScroll: true })
  }, [answered, keepFocus])
  return (
    <div className="space-y-5">
      <section aria-label="Attacker">
        <UnitHeading id="drill-attacker" name={attacker.name}>
          <PhaseIcon phase={phase} className="size-4" />
          <span>
            <span className="text-bone">{PHASE_TITLES[phase]}</span> · {countLabel(modelsOf(attacker.unit), 'model')}
          </span>
        </UnitHeading>
        {/* Every weapon attacks in the same phase, so one row of column names serves them all and leaves room for the target. */}
        <div className="phone-bleed border-y border-edge bleed-px-0 [&>*+*_.eyebrow]:sr-only">
          <WeaponProfiles
            weapons={attacker.weapons.map(({ profile, count }) => ({ ...profile, count }))}
            rules={attacker.unit.sheet.keywordRules ?? []}
            embedded
          />
        </div>
      </section>
      <section aria-label="Defender">
        <UnitHeading id="drill-defender" name={defender.name}>
          <span className="shrink-0">{countLabel(modelsOf(defender.unit), 'model')} · from</span>
          <Link to="/rosters/winning/$listId" params={{ listId: defender.list.id }} className="truncate text-info underline">
            {defender.list.event}
          </Link>
        </UnitHeading>
        <CombatDefences unit={defender.unit} />
      </section>
      <section
        aria-label="Your guess"
        className="sticky bottom-16 z-20 rounded-lg border border-edge bg-panel p-3 shadow-lifted min-[860px]:bottom-0 sm:p-4"
      >
        {answered ? (
          <>
            <DrillAnswerPanel question={question} guess={guess} />
            <div className="mt-2 flex items-center justify-between gap-2">
              <details className="group/chances min-w-0 text-xs text-dim open:w-full">
                <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 outline-none hover:text-bone focus-visible:ring-2 focus-visible:ring-primary sm:min-h-9 [&::-webkit-details-marker]:hidden">
                  <DisclosureChevron className="size-3.5" />
                  Chance of each result
                </summary>
                <div className="pt-1">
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
            <p id="drill-question" className="text-sm">
              Wounds lost on average <span className="text-dim">out of {defender.wounds}</span>
            </p>
            <div className="mt-1 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
              <input
                ref={slider}
                type="range"
                min={0}
                max={defender.wounds}
                value={draft}
                aria-labelledby="drill-question"
                aria-describedby="drill-attacker drill-defender"
                className="h-11 w-full min-w-0 cursor-pointer touch-pan-y rounded-md accent-primary outline-none focus-visible:ring-2 focus-visible:ring-primary sm:w-auto sm:flex-1"
                onChange={(event) => setDraft(Number(event.target.value))}
                onKeyDown={(event) => event.key === 'Enter' && onGuess(draft)}
              />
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

/** A unit's name with a line of facts under it, so a long name keeps the row's whole width. */
function UnitHeading({ id, name, children }: { id: string; name: string; children: ReactNode }) {
  return (
    <div id={id} className="mb-2">
      <SectionHeading title={name} className="mb-0 min-h-0 leading-snug" />
      <p className="flex min-w-0 items-center gap-1 text-sm text-dim">{children}</p>
    </div>
  )
}

function DrillAnswerPanel({ question, guess }: { question: DrillQuestion; guess: number }) {
  const { defender, result } = question
  const range = closeRange(result.meanDamage, defender.wounds)
  return (
    <>
      <output className="mb-2 flex flex-wrap items-end gap-x-4 gap-y-2 sm:gap-x-6">
        <span>
          <span className="figure block animate-figure text-3xl leading-none text-bone">{formatCombatValue(result, 'meanDamage')}</span>
          <span className="mt-1 flex items-center gap-1.5 text-xs text-dim">
            <span aria-hidden className="h-3 w-0.5 bg-bone" />
            average
          </span>
        </span>
        <span>
          <span className="figure block text-lg leading-none text-bone">{guess}</span>
          <span className="mt-1 flex items-center gap-1.5 text-xs text-dim">
            <GuessMark />
            your guess
          </span>
        </span>
        <span>
          <span className="figure block text-lg leading-none text-bone">{chanceLabel(result.wipe)}</span>
          <span className="mt-1 block text-xs text-dim">destroyed</span>
        </span>
        <span
          className={`ml-auto text-right text-sm font-semibold whitespace-nowrap ${closeGuess(guess, result.meanDamage) ? 'text-achieved' : 'text-bone'}`}
        >
          {guessVerdict(guess, result.meanDamage)}
        </span>
      </output>
      <DrillScale question={question} guess={guess} />
      <p className="readout mt-2 flex justify-between text-2xs text-dim">
        <span aria-hidden>0</span>
        <span className="flex items-center gap-1.5">
          <span aria-hidden className="h-[3px] w-3 bg-achieved" />
          {range.from} to {range.to} counts as close
        </span>
        <span aria-hidden>{countLabel(defender.wounds, 'wound')}</span>
      </p>
    </>
  )
}
