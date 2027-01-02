import { memo, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { RotateCcw } from 'lucide-react'
import { cn } from '@/lib/utils'
import { COMBAT_PHASES, type CombatOptions } from '../../../core/combat'
import type { CombatAdjustments, TargetAdjustment, WeaponAdjustment } from '../../../core/combatAdjustments'
import { Chip, NoEffect, PhaseIcon, PressedChip } from './CombatControls'
import { useInstant } from '../../useInstant'
import { signedLabel } from '../../text'
import { Stepper } from '../../components/Stepper'
import {
  attackerSaveCommandReroll,
  commandRerolls,
  grants,
  phases,
  sustainedKey,
  type CombatMatchupView,
  type MatchupModifiers,
  type PhaseScope,
  withAttackerCommandReroll,
  withDefenderCommandReroll,
} from './matchupModifiers'
import { DisclosureChevron } from '../../components/DisclosureChevron'
import { UNSIZED_FOLD } from './unsizedFold'

export const sustainedAmounts: Record<string, WeaponAdjustment['sustained']> = {
  '1': 1,
  '2': 2,
  '3': 3,
  D3: { dice: 1, sides: 3, bonus: 0 },
}
const rerollOptions = (roll: string, rolls: string) =>
  [
    ['ones', `Re-roll ${roll} 1s`],
    ['failed', `Re-roll ${rolls}`],
  ] as const
export const hitRerolls = rerollOptions('hit', 'hits')
export const woundRerolls = rerollOptions('wound', 'wounds')
const saveRerolls = rerollOptions('save', 'saves')
const signedSteps = (reach: number) =>
  Array.from({ length: reach * 2 + 1 }, (_, index) => index - reach).map(
    (value) => [value || undefined, value ? signedLabel(value) : '0'] as const,
  )
const ROLL_STEPS = signedSteps(1)
const STAT_STEPS = signedSteps(6)
const INVULNERABLE_STEPS = [[undefined, '—'] as const, ...[6, 5, 4, 3].map((roll) => [roll, `${roll}++`] as const)]
const FEEL_NO_PAIN_STEPS = [[undefined, '—'] as const, ...[6, 5, 4, 3, 2].map((roll) => [roll, `${roll}+`] as const)]
/** Roll thresholds from worst to best; a phase can also put back the 6+ that All improved. */
const rollSteps = (rolls: readonly number[], restoreSix: boolean) => [
  ...(restoreSix ? ([[6, '6+']] as const) : []),
  [undefined, '—'] as const,
  ...rolls.map((roll) => [roll, `${roll}+`] as const),
]
const situations = {
  ranged: [
    ['cover', 'Cover (−1 BS)'],
    ['plungingFire', 'Plunging Fire (+1 BS)'],
    ['halfRange', 'Half range'],
    ['heavy', 'Heavy'],
  ],
  melee: [['charged', 'Charged']],
} as const

export const ManualModifiers = memo(function ManualModifiers({
  matchup,
  adjustments,
  onAdjustmentsChange: setAdjustments,
  modifiers: { modifierChoiceHasEffect, noEffect, noEffectReason },
  unsized,
  initiallyOpen,
  startOpen,
  onReset,
}: {
  matchup: CombatMatchupView
  adjustments: CombatAdjustments
  onAdjustmentsChange: Dispatch<SetStateAction<CombatAdjustments>>
  modifiers: MatchupModifiers
  /** Drawn before the screen's width is known. */
  unsized: boolean
  initiallyOpen: boolean
  startOpen: boolean
  onReset: () => void
}) {
  const [modifiersOpen, setModifiersOpen] = useState<boolean | null>(initiallyOpen ? true : null)
  const { plans, inheritedOptions } = matchup
  const change = <K extends keyof CombatOptions>(scope: PhaseScope, name: K, value: CombatOptions[K] | undefined) =>
    setAdjustments((current) => ({
      ...current,
      // A distance decides half range weapon by weapon, so it and the blanket Half range replace each other.
      [scope]: {
        ...current[scope],
        [name]: value,
        ...(name === 'distance' && value ? { halfRange: undefined } : {}),
        ...(name === 'halfRange' && value ? { distance: undefined } : {}),
      },
    }))
  const distances = rangeSteps(plans.ranged?.used ?? [], adjustments.ranged?.distance, inheritedOptions('ranged').targetableWithin)
  const changeWeapon = <K extends keyof WeaponAdjustment>(scope: PhaseScope, name: K, value: WeaponAdjustment[K]) =>
    setAdjustments((current) => ({ ...current, weapons: { ...current.weapons, [scope]: { ...current.weapons?.[scope], [name]: value } } }))
  const changeTarget = <K extends keyof TargetAdjustment>(name: K, value: TargetAdjustment[K]) =>
    setAdjustments((current) => ({ ...current, target: { ...current.target, [name]: value } }))
  // Settings saved before the save moved to the defender hold it among the attacker's choices; it stays the defender's.
  const legacySaveReroll = attackerSaveCommandReroll(adjustments)
  const changeCommandReroll = (scope: PhaseScope, value: CombatOptions['commandReroll']) =>
    setAdjustments((current) => withAttackerCommandReroll(current, scope, value))
  const changeSaveCommandReroll = (value: boolean | undefined) => setAdjustments((current) => withDefenderCommandReroll(current, value))
  const weaponAdjustment = (scope: PhaseScope) => adjustments.weapons?.[scope] ?? {}
  // An old save among the attacker's choices shows under Defender, so it doesn't count towards the attacker's tabs.
  const activeCount = (scope: PhaseScope) =>
    [...Object.entries(adjustments[scope] ?? {}), ...Object.entries(weaponAdjustment(scope))].filter(
      ([field, value]) => value !== undefined && value !== 'direct' && !(field === 'commandReroll' && value === 'save'),
    ).length
  return (
    <details
      data-manual-modifiers
      className={cn('group/modifiers', unsized && UNSIZED_FOLD)}
      open={modifiersOpen ?? startOpen}
      onToggle={(event) => event.currentTarget.open !== (modifiersOpen ?? startOpen) && setModifiersOpen(event.currentTarget.open)}
    >
      <summary className="flex scroll-mt-header cursor-pointer list-none items-center gap-2 py-3 font-display text-lg font-semibold text-bone outline-none hover:text-bone focus-visible:ring-2 focus-visible:ring-primary [&::-webkit-details-marker]:hidden">
        <DisclosureChevron />
        Manual modifiers
      </summary>
      <div className="pb-3">
        <Tabs defaultValue={(['all', ...COMBAT_PHASES] as const).find(activeCount) ?? 'all'} className="flex-col gap-3">
          <div className="flex flex-wrap items-center justify-end gap-2">
            <h2 className="sr-only">Modifiers</h2>
            <TabsList aria-label="Attack modifiers" className="h-11! min-w-[min(100%,24rem)] flex-1 border border-edge bg-sunken p-1">
              {([['all', 'All'], ...phases] as const).map(([scope, title]) => {
                const active = activeCount(scope)
                return (
                  <TabsTrigger
                    key={scope}
                    value={scope}
                    className="min-w-0 px-2 text-sm font-medium data-active:bg-raised data-active:text-bone"
                  >
                    {scope === 'all' ? null : <PhaseIcon phase={scope} />}
                    {title}
                    {active ? <span className="readout text-xs text-primary">{active}</span> : null}
                  </TabsTrigger>
                )
              })}
            </TabsList>
            <Button variant="ghost" size="sm" className="@max-[31rem]:order-first" onClick={onReset}>
              <RotateCcw aria-hidden />
              Reset
            </Button>
          </div>
          {([['all', 'All'], ...phases] as const).map(([scope, title]) => {
            const weapon = weaponAdjustment(scope)
            const set =
              <K extends keyof WeaponAdjustment>(field: K) =>
              (value: WeaponAdjustment[K]) =>
                changeWeapon(scope, field, value)
            const skill = scope === 'ranged' ? 'BS' : scope === 'melee' ? 'WS' : 'BS/WS'
            return (
              <TabsContent key={scope} value={scope} aria-label={`${title} modifiers`} className="space-y-2.5">
                <ChipRow label="Rolls">
                  {(
                    [
                      ['hitModifier', 'Hit', 'hit roll'],
                      ['woundModifier', 'Wound', 'wound roll'],
                    ] as const
                  ).map(([field, name, label]) => (
                    <ModifierStep
                      key={field}
                      name={name}
                      label={label}
                      options={ROLL_STEPS}
                      value={adjustments[scope]?.[field]}
                      onChange={(value) => change(scope, field, value)}
                      reason={noEffect(scope, 'attack', field, adjustments[scope]?.[field])}
                    />
                  ))}
                  <ModifierStep
                    name="Crit hit"
                    label="critical hit roll"
                    options={rollSteps([5, 4], scope !== 'all' && Boolean(adjustments.weapons?.all?.criticalHit))}
                    value={weapon.criticalHit}
                    onChange={set('criticalHit')}
                    reason={noEffect(scope, 'weapon', 'criticalHit', weapon.criticalHit)}
                  />
                  <ModifierStep
                    name="Crit wound"
                    label="critical wound roll"
                    options={rollSteps([5, 4, 3, 2], scope !== 'all' && Boolean(adjustments.weapons?.all?.criticalWound))}
                    value={weapon.criticalWound}
                    onChange={set('criticalWound')}
                    reason={noEffect(scope, 'weapon', 'criticalWound', weapon.criticalWound)}
                  />
                </ChipRow>
                <ChipRow label="Re-rolls">
                  <ModifierFamily
                    value={adjustments[scope]?.hitReroll}
                    options={
                      scope !== 'all' && adjustments.all?.hitReroll ? ([...hitRerolls, ['none', 'No hit re-roll']] as const) : hitRerolls
                    }
                    onChange={(value) => change(scope, 'hitReroll', value)}
                    ineffective={(option) => !modifierChoiceHasEffect(scope, 'attack', 'hitReroll', option)}
                    reason={(option) => noEffectReason(scope, 'attack', 'hitReroll', option)}
                  />
                  <ModifierFamily
                    value={adjustments[scope]?.woundReroll}
                    options={
                      scope !== 'all' && adjustments.all?.woundReroll
                        ? ([...woundRerolls, ['none', 'No wound re-roll']] as const)
                        : woundRerolls
                    }
                    onChange={(value) => change(scope, 'woundReroll', value)}
                    ineffective={(option) => !modifierChoiceHasEffect(scope, 'attack', 'woundReroll', option)}
                    reason={(option) => noEffectReason(scope, 'attack', 'woundReroll', option)}
                  />
                </ChipRow>
                <ChipRow label="Command Re-roll">
                  <ModifierFamily
                    value={adjustments[scope]?.commandReroll}
                    options={commandRerolls}
                    onChange={(value) => changeCommandReroll(scope, value)}
                    ineffective={(option) => !modifierChoiceHasEffect(scope, 'attack', 'commandReroll', option)}
                  />
                </ChipRow>
                <ChipRow label="Stats">
                  {(
                    [
                      ['attacks', 'A', 'Attacks'],
                      ['skill', skill, scope === 'ranged' ? 'Ballistic Skill' : scope === 'melee' ? 'Weapon Skill' : 'BS/WS'],
                      ['strength', 'S', 'Strength'],
                      ['ap', 'AP', 'AP'],
                      ['damage', 'D', 'Damage'],
                    ] as const
                  ).map(([field, name, label]) => (
                    <ModifierStep
                      key={field}
                      name={name}
                      label={label}
                      options={STAT_STEPS}
                      value={weapon[field]}
                      onChange={set(field)}
                      reason={noEffect(scope, 'weapon', field, weapon[field])}
                    />
                  ))}
                </ChipRow>
                <ChipRow label="Abilities">
                  <ModifierStep
                    name="Sustained"
                    label="Sustained Hits"
                    options={[
                      ...(scope !== 'all' && adjustments.weapons?.all?.sustained ? ([['0', 'Off']] as const) : []),
                      [undefined, '—'],
                      ...Object.keys(sustainedAmounts).map((key) => [key, key] as const),
                    ]}
                    value={sustainedKey(weapon.sustained)}
                    onChange={(value) =>
                      changeWeapon(scope, 'sustained', value === undefined ? undefined : value === '0' ? 0 : sustainedAmounts[value])
                    }
                    reason={noEffect(scope, 'weapon', 'sustained', weapon.sustained)}
                  />
                  {grants.map(([field, name]) => (
                    <ModifierFamily
                      key={field}
                      value={weapon[field]}
                      options={
                        scope !== 'all' && adjustments.weapons?.all?.[field]
                          ? [
                              [true, name],
                              [false, `No ${name}`],
                            ]
                          : [[true, name]]
                      }
                      onChange={set(field)}
                      ineffective={(option) => !modifierChoiceHasEffect(scope, 'weapon', field, option)}
                    />
                  ))}
                </ChipRow>
                {scope === 'all' ? null : (
                  <ChipRow label="Situation">
                    {situations[scope].map(([field, label]) => (
                      <span key={field} className="inline-flex items-center gap-1">
                        <Chip
                          label={label}
                          checked={inheritedOptions(scope)[field] || Boolean(adjustments[scope]?.[field])}
                          disabled={inheritedOptions(scope)[field]}
                          onChange={(value) => change(scope, field, value ? true : undefined)}
                          ineffectiveReason={
                            !inheritedOptions(scope)[field] && !modifierChoiceHasEffect(scope, 'attack', field, true)
                              ? noEffectReason(scope, 'attack', field)
                              : undefined
                          }
                        />
                      </span>
                    ))}
                    {scope === 'ranged' && distances.length > 1 ? (
                      <ModifierStep
                        name="Range"
                        label="Range to the target"
                        options={distances}
                        value={adjustments.ranged?.distance}
                        onChange={(value) => change('ranged', 'distance', value)}
                        reason={noEffect('ranged', 'attack', 'distance', adjustments.ranged?.distance)}
                      />
                    ) : null}
                    {scope === 'ranged' && plans.ranged?.weapons.some((entry) => entry.indirectFire) ? (
                      <ModifierFamily
                        value={adjustments.ranged?.indirectFire === 'direct' ? undefined : adjustments.ranged?.indirectFire}
                        options={
                          [
                            ['unobserved', 'Indirect, unobserved or moving'],
                            ['spotted', 'Indirect, stationary and spotted'],
                          ] as const
                        }
                        onChange={(value) => change('ranged', 'indirectFire', value ?? 'direct')}
                        ineffective={(option) => !modifierChoiceHasEffect('ranged', 'attack', 'indirectFire', option)}
                      />
                    ) : null}
                    {plans[scope]?.weapons.some((entry) => entry.lethal) && !matchup.options(scope, adjustments).snapShooting ? (
                      <Chip
                        label="Decline Lethal Hits"
                        checked={!matchup.options(scope, adjustments).lethal}
                        onChange={(value) => change(scope, 'lethal', !value)}
                      />
                    ) : null}
                  </ChipRow>
                )}
              </TabsContent>
            )
          })}
        </Tabs>
        <div className="phone-bleed mt-3 space-y-2.5 border-t border-edge bleed-px-0 pt-3">
          <h3 className="rubric">Defender</h3>
          <ChipRow label="Stats">
            {(
              [
                ['toughness', 'T', 'Toughness'],
                ['save', 'Sv', 'Save'],
              ] as const
            ).map(([field, name, label]) => (
              <ModifierStep
                key={field}
                name={name}
                label={label}
                options={STAT_STEPS}
                value={adjustments.target?.[field]}
                onChange={(value) => changeTarget(field, value)}
                reason={noEffect('all', 'target', field, adjustments.target?.[field])}
              />
            ))}
          </ChipRow>
          <ChipRow label="Protection">
            <ModifierStep
              name="Invuln"
              label="invulnerable save"
              options={INVULNERABLE_STEPS}
              value={adjustments.target?.invulnerable ?? undefined}
              onChange={(value) => changeTarget('invulnerable', value)}
              reason={noEffect('all', 'target', 'invulnerable', adjustments.target?.invulnerable ?? undefined)}
            />
            <ModifierStep
              name="FNP"
              label="Feel No Pain"
              options={FEEL_NO_PAIN_STEPS}
              value={adjustments.feelNoPain ?? undefined}
              onChange={(value) => setAdjustments((current) => ({ ...current, feelNoPain: value ?? null }))}
              reason={noEffect('all', 'feelNoPain', 'feelNoPain', adjustments.feelNoPain ?? undefined)}
            />
            <ModifierFamily
              value={adjustments.target?.saveReroll}
              options={saveRerolls}
              onChange={(value) => changeTarget('saveReroll', value)}
              ineffective={(option) => !modifierChoiceHasEffect('all', 'target', 'saveReroll', option)}
            />
            <ModifierFamily
              value={adjustments.target?.commandReroll || legacySaveReroll || undefined}
              options={[[true, 'Command Re-roll: save']]}
              onChange={changeSaveCommandReroll}
              ineffective={(option) => !legacySaveReroll && !modifierChoiceHasEffect('all', 'target', 'commandReroll', option)}
            />
            <ModifierFamily
              value={adjustments.target?.damageReduction}
              options={[[true, '−1 Damage']]}
              onChange={(value) => changeTarget('damageReduction', value)}
              ineffective={(option) => !modifierChoiceHasEffect('all', 'target', 'damageReduction', option)}
            />
            <ModifierFamily
              value={adjustments.target?.halveDamage}
              options={[[true, 'Half damage']]}
              onChange={(value) => changeTarget('halveDamage', value)}
              ineffective={(option) => !modifierChoiceHasEffect('all', 'target', 'halveDamage', option)}
            />
          </ChipRow>
        </div>
      </div>
    </details>
  )
})

/**
 * Nearest first, with the chosen distance kept when the weapons change; `limit` is where the target can no
 * longer be targeted. A Conversion weapon adds the distance its variant states.
 */
function rangeSteps(
  used: readonly { weapon: { range?: number; conversionAt?: { beyondInches: number } } | null }[],
  chosen: number | undefined,
  limit: number | undefined,
) {
  const ranges = used.flatMap(({ weapon }) => [
    ...(weapon?.range ? [Math.floor(weapon.range / 2), weapon.range] : []),
    ...(weapon?.conversionAt ? [weapon.conversionAt.beyondInches] : []),
  ])
  // A limit no weapon outreaches is no distance anything changes at.
  const limits = limit && ranges.some((range) => range > limit) ? [limit] : []
  const steps = [...new Set([...ranges, ...limits, ...(chosen ? [chosen] : [])])].filter((inches) => inches > 0).toSorted((a, b) => a - b)
  return steps.length ? [[undefined, '—'] as const, ...steps.map((inches) => [inches, `${inches}"`] as const)] : []
}

export function ChipRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1.5 @md:grid-cols-[9rem_minmax(0,1fr)] @md:items-start">
      <span className="eyebrow text-faint @md:pt-2 @md:whitespace-nowrap">{label}</span>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </div>
  )
}

type FamilyProps<T> = {
  value: T | undefined
  options: readonly (readonly [T, string])[]
  onChange: (value: T | undefined) => void
  /** Why each option changes nothing, in the options' order. */
  reasons: readonly (string | undefined)[]
}

type ChoiceProps<T> = Omit<FamilyProps<T>, 'reasons'> & { ineffective: (option: T) => boolean; reason?: (option: T) => string }

const reasonsFor = <T,>({ options, ineffective, reason }: ChoiceProps<T>) =>
  options.map(([option]) =>
    ineffective(option) ? (reason?.(option) ?? 'The current matchup resolves the same with or without this choice.') : undefined,
  )

/** Mutually exclusive choices; pressing the chosen one again returns to the unit's own value. */
export function ChipFamily<T>(props: ChoiceProps<T>) {
  return <FamilyChips value={props.value} options={props.options} onChange={props.onChange} reasons={reasonsFor(props)} />
}

function FamilyChips<T>({ value, options, onChange, reasons }: FamilyProps<T>) {
  return options.map(([option, label], at) => (
    <PressedChip
      key={label}
      label={label}
      checked={value === option}
      onChange={(checked) => onChange(checked ? option : undefined)}
      ineffectiveReason={reasons[at]}
    />
  ))
}

function ModifierFamily<T>(props: ChoiceProps<T>) {
  return <InstantChips value={props.value} options={props.options} onChange={props.onChange} reasons={reasonsFor(props)} />
}

const CHANGED = {
  primary: { box: 'border-primary/60 bg-primary/10', name: 'text-primary' },
  custom: { box: 'border-custom/60 bg-custom/10', name: 'text-custom' },
}

type StepProps<T> = {
  name: string
  label: string
  /** Worst to best, including `undefined` for the unit's own value unless `value` is one these don't reach it from. */
  options: readonly (readonly [T | undefined, string])[]
  value: T | undefined
  onChange: (value: T | undefined) => void
  reason?: string
  /** `custom` where the value is a customisation for narrative play, which reads in the customised colour. */
  tone?: 'primary' | 'custom'
  /** Room for a value of four letters (`Stepper`). */
  wide?: boolean
}

/** One ordered choice, stepped or picked directly; its name puts back the unit's own value. */
export function StepModifier<T>({ name, label, options, value, onChange, reason, tone = 'primary', wide = false }: StepProps<T>) {
  const neutral = options.findIndex(([option]) => option === undefined)
  const found = options.findIndex(([option]) => option === value)
  const index = found < 0 ? neutral : found
  const set = (next: number) => onChange(options[next]![0])
  const changed = index !== neutral
  return (
    <span
      data-step={label}
      className={`inline-flex h-8 items-center gap-1.5 rounded-md border pr-1 ${changed ? CHANGED[tone].box : 'border-edge'} ${reason ? 'border-dashed' : ''}`}
    >
      {/* The explanation hangs off the name alone, so it never covers the list of values. */}
      <NoEffect reason={reason}>
        <button
          type="button"
          aria-label={`Reset ${label}`}
          disabled={!changed}
          onClick={() => onChange(undefined)}
          className={`h-full rounded-l-md pr-0.5 pl-2.5 text-sm font-medium whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-primary ${changed ? `${CHANGED[tone].name} hover:text-bone` : 'text-dim'}`}
        >
          {name}
        </button>
      </NoEffect>
      <Stepper
        label={label}
        count={index}
        countLabel={`${label} modifier`}
        format={(at) => options[at]![1]}
        onAdd={index < options.length - 1 ? () => set(index + 1) : undefined}
        onRemove={index > 0 ? () => set(index - 1) : undefined}
        blocked={options.length > 1 ? 'Max' : null}
        reasonBeside
        choices={options.map((_, at) => at)}
        onChoose={set}
        wide={wide}
      />
    </span>
  )
}

// Every modifier here is written over the newest ones, so its control is drawn again only for what it shows, never for its
// handler. Elsewhere a handler may hold what it writes over, so the exported controls always take the newest.
const ModifierStep = memo(function ModifierStep<T>(props: StepProps<T>) {
  const [value, onChange] = useInstant(props.value, props.onChange)
  return <StepModifier {...props} value={value} onChange={onChange} />
}, showsTheSame) as typeof StepModifier

const InstantChips = memo(function InstantChips<T>(props: FamilyProps<T>) {
  const [value, onChange] = useInstant(props.value, props.onChange)
  return <FamilyChips {...props} value={value} onChange={onChange} />
}, showsTheSame) as <T>(props: FamilyProps<T>) => ReactNode

function showsTheSame(before: object, after: object) {
  const held = before as Record<string, unknown>
  return Object.entries(after).every(([name, value]) => name === 'onChange' || sameShown(held[name], value))
}

const sameShown = (left: unknown, right: unknown): boolean =>
  Object.is(left, right) ||
  (Array.isArray(left) && Array.isArray(right) && left.length === right.length && left.every((entry, at) => sameShown(entry, right[at])))
