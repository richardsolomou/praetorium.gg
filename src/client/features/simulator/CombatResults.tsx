import { type ComponentProps, memo, type ReactNode, useId, useState } from 'react'
import { ChevronUp } from 'lucide-react'
import { PHASE_TITLES, PhaseIcon } from './CombatControls'
import type { CombatBreakdown, CombatPhase, CombatResult } from '../../../core/combat'
import type { CombatMatchupView } from './matchupModifiers'
import type { AttackerShare } from './useFocusFire'
import { cn } from '@/lib/utils'
import { HoverTooltip } from '../../components/HoverTooltip'
import { CombatEstimate } from './CombatEstimate'
import {
  CombatValue,
  DAMAGE_PER_POINTS_EXPLANATION,
  formatCombatValue,
  POINTS_REMOVED_EXPLANATION,
  UNCAPPED_DAMAGE_EXPLANATION,
  UNCAPPED_KILLS_EXPLANATION,
} from './CombatValue'
import { DisclosureChevron } from '../../components/DisclosureChevron'
import type { RetaliationLine } from './retaliationLines'

type WeaponNames = ReturnType<CombatMatchupView['weaponNames']>

export const CombatResults = memo(function CombatResults({
  ranged,
  melee,
  combined,
  without,
  weapons,
  efficiency,
  fightsBack,
  attackers,
  alone,
  refused,
  updating,
  failed,
  inDialog,
  supported,
}: {
  ranged?: CombatResult
  melee?: CombatResult
  combined?: CombatResult
  without?: { ranged?: CombatResult; melee?: CombatResult; combined?: CombatResult }
  /** What each weapon in a phase's breakdown is, by its place in that phase's calculation. */
  weapons?: Record<CombatPhase, WeaponNames>
  efficiency?: { damage?: number; removed?: number }
  fightsBack?: readonly RetaliationLine[]
  attackers?: readonly AttackerShare[]
  /** The first of several attackers, whose phases are its own, with its shooting and melee together. */
  alone?: { name: string; combined?: CombatResult }
  /** Why several attackers could not be calculated together, said here because the page they are set up on is long. */
  refused?: ReactNode
  updating: boolean
  failed: boolean
  inDialog: boolean
  supported: boolean
}) {
  const [open, setOpen] = useState(false)
  const breakdown = useId()
  const muted = updating || failed
  const uncapped = combined?.uncappedKills !== undefined
  // The bar takes one short line from a screen's room to scroll, and the rest waits behind its press. Beside the units all of it shows.
  const behind = '@max-[56rem]/simulator:group-data-[open=false]/results:hidden'
  return (
    <div
      aria-label="Results summary"
      data-onboarding="simulator-results"
      data-results-summary
      data-open={open}
      className={cn(
        'group/results sticky z-40 mt-6 border-edge bg-panel shadow-lifted @min-[56rem]/simulator:z-10 @min-[56rem]/simulator:mt-3 @min-[56rem]/simulator:overflow-y-auto @min-[56rem]/simulator:overscroll-contain @min-[56rem]/simulator:rounded-xl @min-[56rem]/simulator:border @min-[56rem]/simulator:shadow-part',
        inDialog
          ? '-bottom-px -mx-4 border-t @min-[56rem]/simulator:top-0 @min-[56rem]/simulator:mx-0 @min-[56rem]/simulator:mb-4 @min-[56rem]/simulator:max-h-[calc(100dvh-11rem)]'
          : 'bottom-16 rounded-lg border min-[860px]:bottom-0 @min-[56rem]/simulator:top-[calc(var(--app-header)+1rem)] @min-[56rem]/simulator:max-h-[calc(100dvh-var(--app-header)-2rem)]',
      )}
    >
      <section
        aria-label="Combined estimate"
        aria-busy={updating && !failed}
        className="relative px-3 py-2.5 pr-12 sm:px-4 sm:pr-14 @min-[56rem]/simulator:pr-4 @min-[56rem]/simulator:pb-0"
      >
        <h2 className={cn('eyebrow mb-1.5', behind)}>Shooting + melee{attackers ? ` · ${attackers.length} units` : ''}</h2>
        {/* Announced alone: the figures already grey while they are worked out, and a word beside them moved the bar. */}
        {updating && !failed ? <output className="sr-only">Updating…</output> : null}
        <div
          data-result-numbers
          className="grid grid-cols-[auto_auto_auto] items-end justify-between gap-x-2 sm:grid-cols-[1.3fr_1fr_1fr] @min-[56rem]/simulator:grid-cols-[auto_auto_auto]"
        >
          <div>
            <HeadlineValue result={combined} metric="wipe" className={`text-2xl sm:text-3xl ${muted ? 'text-dim' : 'text-primary'}`} />
            <p className="mt-1 text-xs text-dim">{supported ? 'chance to destroy' : alone ? 'Not calculated' : 'See Breakdown'}</p>
          </div>
          <div>
            <HeadlineValue
              result={combined}
              metric={uncapped ? 'uncappedDamage' : 'meanDamage'}
              className={`text-lg sm:text-xl ${muted ? 'text-dim' : 'text-bone'}`}
            />
            {uncapped ? (
              <div className="mt-1 flex">
                <HoverTooltip title="Avg. damage" body={UNCAPPED_DAMAGE_EXPLANATION} className="text-left text-xs text-dim">
                  avg. damage
                </HoverTooltip>
              </div>
            ) : (
              <p className="mt-1 text-xs text-dim">wounds lost</p>
            )}
          </div>
          <div>
            <HeadlineValue
              result={combined}
              metric={uncapped ? 'uncappedKills' : 'meanKills'}
              className={`text-lg sm:text-xl ${muted ? 'text-dim' : 'text-bone'}`}
            />
            {uncapped ? (
              <div className="mt-1 flex">
                <HoverTooltip title="Uncapped kills" body={UNCAPPED_KILLS_EXPLANATION} className="text-left text-xs text-dim">
                  uncapped kills
                </HoverTooltip>
              </div>
            ) : (
              <p className="mt-1 text-xs text-dim">models lost</p>
            )}
          </div>
        </div>
        {efficiency?.damage === undefined && efficiency?.removed === undefined ? null : (
          <div className={cn('mt-2 flex flex-wrap justify-between gap-x-4 gap-y-1', behind)}>
            {efficiency.damage === undefined ? null : (
              <PointsFigure title="Wounds lost per 100 points" body={DAMAGE_PER_POINTS_EXPLANATION} muted={muted}>
                {efficiency.damage.toFixed(2)} {uncapped ? 'wounds ' : ''}per 100 pts
              </PointsFigure>
            )}
            {efficiency.removed === undefined ? null : (
              <PointsFigure title="Enemy points removed" body={POINTS_REMOVED_EXPLANATION} muted={muted}>
                {efficiency.removed.toFixed(1)} pts lost
              </PointsFigure>
            )}
          </div>
        )}
        {refused ? <div className="mt-2 max-h-24 overflow-y-auto">{refused}</div> : null}
        <button
          type="button"
          data-breakdown-toggle
          aria-label="Breakdown"
          aria-expanded={open}
          aria-controls={breakdown}
          onClick={() => setOpen(!open)}
          className="absolute top-1.5 right-1 grid size-11 place-items-center rounded-lg text-dim outline-none hover:text-bone focus-visible:ring-2 focus-visible:ring-primary sm:right-2 @min-[56rem]/simulator:hidden"
        >
          <ChevronUp className={cn('size-5 transition-transform', open && 'rotate-180')} aria-hidden />
        </button>
      </section>
      {without ? (
        <CommandRerollChange
          className={behind}
          rows={[
            [PHASE_TITLES.ranged, ranged, without.ranged],
            [PHASE_TITLES.melee, melee, without.melee],
            ['Shooting + melee', combined, without.combined],
          ]}
          muted={muted}
        />
      ) : null}
      {fightsBack?.length ? (
        <section aria-label="Fights back" className={`px-3 pt-2 text-xs sm:px-4 ${behind} ${muted ? 'text-faint' : 'text-dim'}`}>
          <h3 className="font-semibold text-bone">Fights back if destroyed in melee</h3>
          {fightsBack.map(({ rule, text }) => (
            <p key={rule} className="readout mt-0.5">
              {rule}: {text}
            </p>
          ))}
        </section>
      ) : null}
      <div
        id={breakdown}
        data-breakdown
        className={cn(
          '@container mt-2.5 max-h-[45dvh] overflow-y-auto overscroll-contain border-t border-edge p-3 sm:p-4 @min-[56rem]/simulator:max-h-none @min-[56rem]/simulator:overflow-visible',
          behind,
        )}
      >
        {attackers ? <AttackerShares attackers={attackers} muted={muted} /> : null}
        {alone ? <h3 className="mb-1 text-sm font-semibold text-bone">{alone.name} on its own</h3> : null}
        <div className="space-y-2">
          <div className="grid grid-cols-[4.75rem_minmax(0,1fr)] gap-2 px-1 text-xs text-dim @max-[15.5rem]:grid-cols-1">
            <span className="@max-[15.5rem]:hidden" />
            <div className="grid grid-cols-3 gap-2">
              <span>Wounds</span>
              <span>Models</span>
              <span>Destroyed</span>
            </div>
          </div>
          {(
            [
              [PHASE_TITLES.ranged, ranged, 'ranged'],
              [PHASE_TITLES.melee, melee, 'melee'],
              ['Combined', alone ? alone.combined : combined, null],
            ] as const
          ).map(([title, result, phase]) => (
            <section
              key={title}
              aria-label={title === 'Combined' ? 'Combined distributions' : `${title} estimate`}
              aria-busy={updating && !failed}
              className="grid min-w-0 grid-cols-[4.75rem_minmax(0,1fr)] items-center gap-2 border-t border-edge px-1 py-1 @max-[15.5rem]:grid-cols-1"
            >
              <h3 className="text-xs font-medium">
                <span className="flex items-center gap-1">
                  {phase ? <PhaseIcon phase={phase} className="size-3" /> : null}
                  {title}
                </span>
                <span className="font-normal text-faint">{title === 'Combined' ? 'together' : 'alone'}</span>
              </h3>
              <div data-result-numbers className="grid grid-cols-3 gap-2">
                {(
                  [
                    { label: 'Wounds lost', metric: 'meanDamage', distribution: result?.damage },
                    { label: 'Models lost', metric: 'meanKills', distribution: result?.kills },
                    { label: 'Unit destroyed', metric: 'wipe', distribution: undefined },
                  ] as const
                ).map(({ label, metric, distribution }) => (
                  <div key={label} className="min-w-0">
                    {distribution && result ? (
                      <CombatEstimate
                        label={`${title} · ${label}`}
                        value={formatCombatValue(result, metric)}
                        distribution={distribution}
                        muted={muted}
                      />
                    ) : (
                      <CombatValue
                        result={result}
                        metric={metric}
                        className={`flex min-h-8 items-center text-base ${muted ? 'text-dim' : 'text-primary'}`}
                      />
                    )}
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
        <p className="mt-2 px-1 text-xs text-dim">
          Each phase alone starts at the target’s current health. Together, melee attacks what survives shooting.
        </p>
        {weapons && (hasSteps(ranged) || hasSteps(melee)) ? (
          <>
            <div className="mt-4 grid gap-x-8 gap-y-4 @2xl:grid-cols-2">
              <WeaponSteps phase="ranged" breakdown={ranged?.breakdown} names={weapons.ranged} muted={muted} />
              <WeaponSteps phase="melee" breakdown={melee?.breakdown} names={weapons.melee} muted={muted} />
            </div>
          </>
        ) : null}
      </div>
    </div>
  )
})

const hasSteps = (result: CombatResult | undefined) =>
  Boolean(result?.breakdown && (result.breakdown.weapons.length || result.breakdown.mortalWounds))

const STEPS = [
  ['attacks', 'Attacks'],
  ['hits', 'Hits'],
  ['wounds', 'Wounds'],
  ['unsaved', 'Unsaved'],
] as const

function WeaponSteps({
  phase,
  breakdown,
  names,
  muted,
}: {
  phase: CombatPhase
  breakdown: CombatBreakdown | undefined
  names: WeaponNames
  muted: boolean
}) {
  const rows = (breakdown?.weapons ?? []).flatMap(({ weapon, ...steps }) => {
    const carried = names[weapon]
    return carried ? [{ weapon, name: `${carried.count} × ${carried.name.replace(/^➤\s*/, '')}`, unit: carried.unit, steps }] : []
  })
  const mortals = breakdown?.mortalWounds ?? 0
  if (!rows.length && !mortals) return null
  const title = PHASE_TITLES[phase]
  const top = Math.max(mortals, ...rows.map(({ steps }) => steps.damage))
  const figures = muted ? 'text-dim' : 'text-bone'
  return (
    <section aria-label={`${title} by weapon`}>
      <div className="flex items-baseline justify-between gap-2 pb-1 text-xs text-dim">
        <h3 className="flex items-center gap-1 text-sm font-semibold text-bone">
          <PhaseIcon phase={phase} className="size-3.5" />
          {title} by weapon
        </h3>
        <span>Wounds</span>
      </div>
      {rows.map(({ weapon, name, unit, steps }) => (
        <details key={weapon} className={`border-t border-edge ${steps.attacks < 0.005 ? 'opacity-60' : ''}`}>
          <summary className="cursor-pointer list-none py-1.5 outline-none hover:bg-raised focus-visible:ring-2 focus-visible:ring-primary [&::-webkit-details-marker]:hidden">
            <span className="flex items-start gap-1.5 text-sm">
              <DisclosureChevron className="mt-1 size-3" />
              <span className="min-w-0 flex-1 break-words">
                {name}
                {unit ? <span className="text-faint"> · {unit}</span> : null}
              </span>
              <span className={`readout shrink-0 ${figures}`}>{steps.damage.toFixed(2)}</span>
            </span>
            <DamageBar share={top ? steps.damage / top : 0} />
          </summary>
          <dl className="grid grid-cols-4 gap-1 pb-2 pl-4.5">
            {STEPS.map(([step, label]) => (
              <div key={step}>
                <dt className="text-xs text-dim">{label}</dt>
                <dd className={`readout text-sm ${figures}`}>{steps[step].toFixed(2)}</dd>
              </div>
            ))}
          </dl>
        </details>
      ))}
      {mortals ? (
        <div className="border-t border-edge py-1.5">
          <p className="flex items-start gap-1.5 pl-4.5 text-sm">
            <span className="min-w-0 flex-1">Mortal wounds from abilities</span>
            <span className={`readout shrink-0 ${figures}`}>{mortals.toFixed(2)}</span>
          </p>
          <DamageBar share={top ? mortals / top : 0} />
        </div>
      ) : null}
    </section>
  )
}

/** Drawn from the figure written above it. */
function DamageBar({ share }: { share: number }) {
  return (
    <span aria-hidden className="mt-1 ml-4.5 block h-1 rounded-sm bg-sunken">
      <span className="block h-full rounded-sm bg-runner-hi" style={{ width: `${share * 100}%` }} />
    </span>
  )
}

function AttackerShares({ attackers, muted }: { attackers: readonly AttackerShare[]; muted: boolean }) {
  const total = attackers.reduce((sum, { damage }) => sum + damage, 0)
  return (
    <section aria-label="Damage by attacker" className="mb-5">
      <h3 className="text-sm font-semibold text-bone">Damage by attacker</h3>
      <p className="mt-0.5 mb-1 text-xs text-dim">In the order they attack. Each unit meets what the ones before it leave.</p>
      <table className="w-full text-left">
        <thead className="text-xs text-dim">
          <tr>
            <th scope="col" className="py-1 font-normal">
              Unit
            </th>
            {['Wounds', 'Models', 'Share'].map((label) => (
              <th
                key={label}
                scope="col"
                className={`w-14 py-1 pl-1.5 text-right font-normal sm:w-20 ${label === 'Models' ? '@max-[15.5rem]:hidden' : ''}`}
              >
                {label}
              </th>
            ))}
          </tr>
        </thead>
        {attackers.map(({ name, damage, kills }, at) => (
          // Two attackers can be the same datasheet, so a row is known by its place.
          // oxlint-disable-next-line react/no-array-index-key
          <tbody key={at} className={`border-t border-edge ${muted ? 'text-dim' : 'text-bone'}`}>
            <tr className="readout text-sm">
              <th scope="row" className="pt-1.5 pr-2 font-medium break-words">
                {at + 1}. {name}
              </th>
              <td className="pt-1.5 pl-1.5 text-right align-top">{damage.toFixed(2)}</td>
              <td className="pt-1.5 pl-1.5 text-right align-top @max-[15.5rem]:hidden">{kills.toFixed(2)}</td>
              <td className="pt-1.5 pl-1.5 text-right align-top font-semibold">
                {total ? `${((damage / total) * 100).toFixed(0)}%` : '—'}
              </td>
            </tr>
            <tr aria-hidden>
              {/* oxlint-disable-next-line jsx-a11y/control-has-associated-label -- drawn from the share written in the row above */}
              <td colSpan={4} className="pt-1 pb-2">
                <span className="block h-1.5 overflow-hidden rounded-sm bg-sunken">
                  <span className="block h-full rounded-sm bg-runner-hi" style={{ width: total ? `${(damage / total) * 100}%` : 0 }} />
                </span>
              </td>
            </tr>
          </tbody>
        ))}
      </table>
    </section>
  )
}

function HeadlineValue({ className, ...value }: ComponentProps<typeof CombatValue>) {
  return (
    <CombatValue
      key={formatCombatValue(value.result, value.metric)}
      {...value}
      className={`figure block animate-figure leading-none font-semibold ${className}`}
    />
  )
}

function PointsFigure({ title, body, muted, children }: { title: string; body: string; muted: boolean; children: ReactNode }) {
  return (
    <HoverTooltip title={title} body={body} className={`text-left text-xs ${muted ? 'text-faint' : 'text-dim'}`}>
      {children}
    </HoverTooltip>
  )
}

/** A difference with its sign, rounded first so a negligible change reads as ±0. */
const changeLabel = (value: number, digits: number, unit = '') => {
  const rounded = Number(value.toFixed(digits))
  return `${rounded > 0 ? '+' : rounded < 0 ? '−' : '±'}${Math.abs(rounded).toFixed(digits)}${unit}`
}

function CommandRerollChange({
  rows,
  muted,
  className,
}: {
  rows: readonly (readonly [string, CombatResult | undefined, CombatResult | undefined])[]
  muted: boolean
  className: string
}) {
  const shown = rows.flatMap(([title, result, without]) => (result && without ? [{ title, result, without }] : []))
  if (!shown.length) return null
  return (
    <section aria-label="Command Re-roll change" className={`px-3 pt-2 text-xs sm:px-4 ${className} ${muted ? 'text-faint' : 'text-dim'}`}>
      <h3 className="font-semibold text-bone">Command Re-roll compared with none</h3>
      <ul className="readout mt-0.5 space-y-0.5">
        {shown.map(({ title, result, without }) => (
          <li key={title}>
            {title}: {changeLabel((result.wipe - without.wipe) * 100, 1, '%')} chance to destroy ·{' '}
            {changeLabel(result.meanDamage - without.meanDamage, 2)} wounds · {changeLabel(result.meanKills - without.meanKills, 2)} models
          </li>
        ))}
      </ul>
    </section>
  )
}
