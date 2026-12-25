import { type ComponentProps, memo, type ReactNode, useEffect, useRef, useState } from 'react'
import { PHASE_TITLES, PhaseIcon } from './CombatControls'
import type { CombatBreakdown, CombatPhase, CombatResult } from '../../../core/combat'
import type { CombatMatchupView } from './matchupModifiers'
import type { AttackerShare } from './useFocusFire'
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
  selected,
  supported,
}: {
  ranged?: CombatResult
  melee?: CombatResult
  combined?: CombatResult
  /** The same matchup without its Command Re-roll, to show what spending it changes. */
  without?: { ranged?: CombatResult; melee?: CombatResult; combined?: CombatResult }
  /** What each weapon in a phase's breakdown is, by its place in that phase's calculation. */
  weapons?: Record<CombatPhase, WeaponNames>
  /** What the attacks do for their points; a figure is absent where its side has none. */
  efficiency?: { damage?: number; removed?: number }
  /** What the defender's destroyed models do to the attacker, one line for each rule that lets them. */
  fightsBack?: readonly RetaliationLine[]
  /** What each unit adds when several attack in turn, which `combined` and `without` are then the whole of. */
  attackers?: readonly AttackerShare[]
  /** The first of several attackers, whose phases are its own, with its shooting and melee together. */
  alone?: { name: string; combined?: CombatResult }
  /** Why several attackers could not be calculated together, said here because the page they are set up on is long. */
  refused?: ReactNode
  updating: boolean
  failed: boolean
  inDialog: boolean
  selected: boolean
  supported: boolean
}) {
  const summary = useRef<HTMLDivElement>(null)
  const [height, setHeight] = useState(inDialog ? 112 : 0)
  useEffect(() => {
    const element = summary.current
    if (!element || !inDialog) return
    const measure = () => setHeight(element.getBoundingClientRect().height)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [inDialog])
  const muted = updating || failed
  const uncapped = combined?.uncappedKills !== undefined
  return (
    <>
      {inDialog ? <div data-results-space style={{ height }} aria-hidden /> : null}
      {/* Pinned only once both units give it figures: an empty summary would sit over the pickers that fill it. */}
      <div
        ref={summary}
        aria-label="Results summary"
        data-onboarding="simulator-results"
        data-results-summary
        className={`right-0 left-0 z-40 mx-auto rounded-lg border border-edge bg-panel shadow-lifted ${inDialog ? 'absolute bottom-0' : selected ? 'sticky bottom-16 w-full min-[860px]:bottom-0' : 'relative w-full'}`}
      >
        <section aria-label="Combined estimate" aria-busy={updating && !failed} className="px-3 pt-2.5 sm:px-4">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="eyebrow">Shooting + melee{attackers ? ` · ${attackers.length} units` : ''}</h2>
            {/* Announced alone: the figures already grey while they are worked out, and a word beside them moved the bar. */}
            {selected && updating && !failed ? <output className="sr-only">Updating…</output> : null}
          </div>
          <div
            data-result-numbers
            className="mt-1.5 grid grid-cols-[auto_auto_auto] items-start justify-between gap-x-2.5 sm:grid-cols-[1.3fr_1fr_1fr]"
          >
            <div>
              <HeadlineValue result={combined} metric="wipe" className={`text-3xl ${muted ? 'text-dim' : 'text-primary'}`} />
              <p className="mt-1 text-xs text-dim">
                {!selected ? 'Select two units' : !supported ? (alone ? 'Not calculated' : 'See Breakdown') : 'chance to destroy'}
              </p>
            </div>
            <div>
              <HeadlineValue
                result={combined}
                metric={uncapped ? 'uncappedDamage' : 'meanDamage'}
                className={`text-lg sm:text-2xl ${muted ? 'text-dim' : 'text-bone'}`}
              />
              {uncapped ? (
                <div className="mt-1 flex">
                  <HoverTooltip title="Avg. damage" body={UNCAPPED_DAMAGE_EXPLANATION} className="text-left text-xs text-dim">
                    avg. damage
                  </HoverTooltip>
                </div>
              ) : (
                <p className="mt-1 text-xs text-dim">avg. wounds lost</p>
              )}
              {efficiency?.damage === undefined ? null : (
                <PointsFigure title="Wounds lost per 100 points" body={DAMAGE_PER_POINTS_EXPLANATION} muted={muted}>
                  {/* Beside damage that doesn't stop at the target's wounds, the figure says which of the two it counts. */}
                  {efficiency.damage.toFixed(2)} {uncapped ? 'wounds ' : ''}per 100 pts
                </PointsFigure>
              )}
            </div>
            <div>
              <HeadlineValue
                result={combined}
                metric={uncapped ? 'uncappedKills' : 'meanKills'}
                className={`text-lg sm:text-2xl ${muted ? 'text-dim' : 'text-bone'}`}
              />
              {uncapped ? (
                <div className="mt-1 flex">
                  <HoverTooltip title="Uncapped kills" body={UNCAPPED_KILLS_EXPLANATION} className="text-left text-xs text-dim">
                    uncapped kills
                  </HoverTooltip>
                </div>
              ) : (
                <p className="mt-1 text-xs text-dim">avg. models lost</p>
              )}
              {efficiency?.removed === undefined ? null : (
                <PointsFigure title="Enemy points removed" body={POINTS_REMOVED_EXPLANATION} muted={muted}>
                  {efficiency.removed.toFixed(1)} pts lost
                </PointsFigure>
              )}
            </div>
          </div>
          {refused ? <div className="mt-2 max-h-24 overflow-y-auto">{refused}</div> : null}
        </section>
        {without ? (
          <CommandRerollChange
            rows={[
              [PHASE_TITLES.ranged, ranged, without.ranged],
              [PHASE_TITLES.melee, melee, without.melee],
              ['Shooting + melee', combined, without.combined],
            ]}
            muted={muted}
          />
        ) : null}
        {fightsBack?.length ? (
          <section aria-label="Fights back" className={`px-3 pt-2 text-xs sm:px-4 ${muted ? 'text-faint' : 'text-dim'}`}>
            <h3 className="font-semibold text-bone">Fights back if destroyed in melee</h3>
            {fightsBack.map(({ rule, text }) => (
              <p key={rule} className="readout mt-0.5">
                {rule}: {text}
              </p>
            ))}
          </section>
        ) : null}
        <details className="group/breakdown">
          <summary className="flex cursor-pointer list-none items-center gap-1.5 px-3 text-xs text-dim outline-none min-h-11 sm:min-h-9 hover:text-bone focus-visible:ring-2 focus-visible:ring-primary sm:px-4 [&::-webkit-details-marker]:hidden">
            <DisclosureChevron className="size-3.5" />
            Breakdown
          </summary>
          <div className="@container max-h-[45dvh] overflow-y-auto overscroll-contain border-t border-edge p-3 sm:p-4">
            {attackers ? <AttackerShares attackers={attackers} muted={muted} /> : null}
            {alone ? <h3 className="mb-1 text-sm font-semibold text-bone">{alone.name} on its own</h3> : null}
            <p className="mb-3 text-xs text-dim">
              Each phase alone starts at the target’s current health. Together, melee attacks what survives shooting.
            </p>
            <div className="space-y-2">
              <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-2 px-2 text-xs text-dim @max-[17rem]:grid-cols-1">
                <span className="@max-[17rem]:hidden" />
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
                  className="grid min-w-0 grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-2 border-t border-edge px-2 py-1.5 @max-[17rem]:grid-cols-1"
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
                            className={`flex min-h-8 items-center text-sm sm:mt-1 sm:min-h-0 sm:text-xl ${muted ? 'text-dim' : 'text-primary'}`}
                          />
                        )}
                      </div>
                    ))}
                  </div>
                </section>
              ))}
            </div>
            {weapons && (hasSteps(ranged) || hasSteps(melee)) ? (
              <>
                <p className="mt-4 text-xs text-dim">
                  Averages for each phase alone, in the order the weapons attack. The steps show how many attacks are left after each roll;
                  damage is the wounds the target loses.
                </p>
                <div className="mt-3 grid gap-x-8 gap-y-4 @2xl:grid-cols-2">
                  <WeaponSteps phase="ranged" breakdown={ranged?.breakdown} names={weapons.ranged} muted={muted} />
                  <WeaponSteps phase="melee" breakdown={melee?.breakdown} names={weapons.melee} muted={muted} />
                </div>
              </>
            ) : null}
          </div>
        </details>
      </div>
    </>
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

/**
 * Where each weapon's attacks stop in a phase on its own, on average: each step stands as high as the attacks still
 * going, so the drop between two is what that roll lost, and the wounds the target loses stand apart in their own unit.
 */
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
  const damageCell = `figure pl-3 text-right align-middle text-lg leading-none ${muted ? 'text-dim' : 'text-bone'}`
  return (
    <section aria-label={`${title} by weapon`}>
      <h3 className="flex items-center gap-1 text-sm font-semibold text-bone">
        <PhaseIcon phase={phase} className="size-3.5" />
        {title} by weapon
      </h3>
      <table className="mt-1 w-full table-fixed text-left">
        <thead className="text-xs text-dim">
          <tr>
            {STEPS.map(([step, label]) => (
              <th key={step} scope="col" className="px-1.5 py-1 font-normal">
                {label}
              </th>
            ))}
            <th scope="col" className="py-1 text-right font-normal">
              Damage
            </th>
          </tr>
        </thead>
        {rows.map(({ weapon, name, unit, steps }) => {
          // Sustained Hits can score more hits than there were attacks.
          const most = Math.max(...STEPS.map(([step]) => steps[step]))
          return (
            <tbody key={weapon} className={`border-t border-edge ${steps.attacks < 0.005 ? 'opacity-60' : ''}`}>
              <tr>
                <th scope="rowgroup" colSpan={STEPS.length} className="px-1.5 pt-1.5 text-xs font-medium break-words text-bone">
                  {name}
                  {unit ? <span className="font-normal text-faint"> · {unit}</span> : null}
                </th>
                <td rowSpan={2} className={damageCell}>
                  {steps.damage.toFixed(2)}
                </td>
              </tr>
              <tr className={`readout text-sm ${muted ? 'text-dim' : 'text-bone'}`}>
                {STEPS.map(([step]) => (
                  <td key={step} className="p-0">
                    <span className="px-1.5">{steps[step].toFixed(2)}</span>
                    <span aria-hidden className="flex h-4 items-end">
                      <span className="w-full bg-runner-hi" style={{ height: most ? `${(steps[step] / most) * 100}%` : 0 }} />
                    </span>
                  </td>
                ))}
              </tr>
            </tbody>
          )
        })}
        {mortals ? (
          <tbody className="border-t border-edge">
            <tr>
              <th scope="row" colSpan={STEPS.length} className="px-1.5 py-1.5 text-xs font-medium text-bone">
                Mortal wounds from abilities
              </th>
              <td className={damageCell}>{mortals.toFixed(2)}</td>
            </tr>
          </tbody>
        ) : null}
      </table>
    </section>
  )
}

/** What each unit adds, in the order they attack, with its part of the whole as a bar. */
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
                className={`w-14 py-1 pl-1.5 text-right font-normal sm:w-20 ${label === 'Models' ? '@max-[17rem]:hidden' : ''}`}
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
              <td className="pt-1.5 pl-1.5 text-right align-top @max-[17rem]:hidden">{kills.toFixed(2)}</td>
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

/** A headline figure, which rises into place as it changes. */
function HeadlineValue({ className, ...value }: ComponentProps<typeof CombatValue>) {
  return (
    <CombatValue
      key={formatCombatValue(value.result, value.metric)}
      {...value}
      className={`figure block animate-figure leading-none font-semibold ${className}`}
    />
  )
}

/** What a headline figure comes to in points, under the figure it is worked out from. */
function PointsFigure({ title, body, muted, children }: { title: string; body: string; muted: boolean; children: ReactNode }) {
  return (
    <div className="mt-0.5 flex">
      <HoverTooltip title={title} body={body} className={`text-left text-xs ${muted ? 'text-faint' : 'text-dim'}`}>
        {children}
      </HoverTooltip>
    </div>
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
}: {
  rows: readonly (readonly [string, CombatResult | undefined, CombatResult | undefined])[]
  muted: boolean
}) {
  const shown = rows.flatMap(([title, result, without]) => (result && without ? [{ title, result, without }] : []))
  if (!shown.length) return null
  return (
    <section aria-label="Command Re-roll change" className={`px-3 pt-2 text-xs sm:px-4 ${muted ? 'text-faint' : 'text-dim'}`}>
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
