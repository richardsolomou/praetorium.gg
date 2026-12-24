import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { Switch } from '@/components/ui/switch'
import type { Datasheet } from '../../../../contracts/catalogue'
import type { CustomUnit } from '../../../../core/customUnits'
import { datasheetCharacteristicKindOf, datasheetProfilesByKind, statlineValues } from '../../../../core/datasheetStructure'
import { upgradedFrom } from '../../../../core/upgradedWeapon'
import { printedWeaponName } from '../../../../core/wargearNames'
import { characteristicProfileGroups } from '../../../components/DatasheetProfiles'
import { useTypedSaves } from '../../../components/InvulnerableSaves'
import { Chip } from '../../simulator/CombatControls'
import { ChipFamily, hitRerolls, StepModifier, sustainedAmounts, woundRerolls } from '../../simulator/ManualModifiers'
import { grants, sustainedKey } from '../../simulator/matchupModifiers'
import {
  DICE_KINDS,
  diceCountSteps,
  dicedValue,
  diceKind,
  diceSteps,
  invulnerableSteps,
  numberSteps,
  staleLines,
  typedSaves,
  UNIT_STAT_OF,
  unitLineOf,
  WEAPON_STAT_OF,
  withDiceKind,
  withoutLines,
  withUnitStat,
  withWeaponStat,
} from '../customUnitEdits'

type Profile = Datasheet['profiles'][number]
type Edit = { custom: CustomUnit; onChange: (custom: CustomUnit) => void }
type Ability = NonNullable<CustomUnit['abilities']>[number]

/** A figure as printed, before what wargear or an Enhancement adds, which a custom value replaces. */
export const printedValue = (profile: Profile | undefined, kind: string) => {
  const value = profile?.values.find((each) => datasheetCharacteristicKindOf(each) === kind)
  return value && (value.baseValue ?? value.value)
}

/**
 * The unit's statline while its player customises it: each figure opens a stepper that sets it for this unit alone, and
 * the invulnerable save is set beside them. Lines that read alike change together, as the pane shows them as one. Below,
 * changes to lines the datasheet no longer prints (`available`, every line it could take) say they no longer apply.
 */
export function CustomStatline({
  sheet,
  printed,
  available,
  custom,
  onChange,
}: Edit & {
  sheet: Pick<Datasheet, 'profiles'>
  printed: Pick<Datasheet, 'id' | 'vsUnitId' | 'profiles'>
  available?: Pick<Datasheet, 'profiles'>
}) {
  const printedOf = new Map(printed.profiles.map((profile) => [profile.id, profile]))
  // Saves held against some attacks or on a condition, which the statline leaves out, though the line prints them.
  const typed = useTypedSaves(printed) ?? []
  const groups = characteristicProfileGroups(datasheetProfilesByKind(sheet).unit)
  const stale = available ? staleLines(custom, available) : []
  const hinted = groups.findIndex((group) => group.some((profile) => unitLineOf(profile.id)))
  const lines = groups.map((group, index) => {
    const shown = group[0]!
    const ids = [...new Set(group.flatMap((profile) => unitLineOf(profile.id) ?? []))]
    if (!ids.length) return null
    const base = printedOf.get(shown.id)
    const stored = custom.units?.[ids[0]!]
    // Only the datasheet's own save: the shown one carries the customisation, which would read as printed.
    const invulnerable = printedValue(base, 'invulnerable-save')
    const held = invulnerable ? undefined : typedSaves(typed, ids)
    return (
      <section key={shown.id} data-slot="unit-profile" className="phone-bleed">
        {groups.length > 1 ? <p className="eyebrow bleed-px-2 pb-1 text-faint">{shown.name}</p> : null}
        <div className="grid grid-cols-6 divide-x divide-edge border-y border-edge">
          {statlineValues(shown.values).map((value) => {
            const kind = datasheetCharacteristicKindOf(value)
            const stat = UNIT_STAT_OF[kind]
            if (!stat)
              return (
                <div key={value.name} className="min-w-0 px-1 py-2 text-center">
                  <p className="eyebrow">{value.name}</p>
                  <p className="readout mt-0.5 text-base">{value.value}</p>
                </div>
              )
            return (
              <FigureStepper
                key={value.name}
                name={value.name}
                label={value.name}
                value={value.value}
                changed={stored?.[stat] !== undefined}
                className="px-1 py-2"
              >
                <StepModifier
                  name={value.name}
                  label={value.name}
                  tone="custom"
                  options={numberSteps(stat, printedValue(base, kind), stored?.[stat])}
                  value={stored?.[stat]}
                  onChange={(next) => onChange(withUnitStat(custom, ids, stat, next))}
                />
              </FigureStepper>
            )
          })}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-edge bleed-px-2 py-1.5">
          {/* The one hint for every figure the pane changes, beside the first line's save: one under each line or weapon repeats. */}
          {index === hinted ? (
            <span className="text-xs text-faint">Tap a figure here, in a weapon’s table or the unit’s cost to change it</span>
          ) : (
            <span />
          )}
          <StepModifier
            name="Invuln"
            label="invulnerable save"
            tone="custom"
            wide
            options={invulnerableSteps(invulnerable, held)}
            value={stored?.invulnerable}
            onChange={(next) => onChange(withUnitStat(custom, ids, 'invulnerable', next))}
          />
          {held && stored?.invulnerable === undefined ? (
            <span className="w-full text-right text-xs text-faint">* {held.label}, as printed</span>
          ) : null}
        </div>
      </section>
    )
  })
  return (
    <>
      {lines}
      {stale.length ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-edge bleed-px-2 py-1.5">
          <span className="text-xs text-faint">
            {stale.length === 1 ? 'A changed line no longer applies' : `${stale.length} changed lines no longer apply`}: the datasheet no
            longer has {stale.length === 1 ? 'it' : 'them'}
          </span>
          <Button variant="outline" size="xs" onClick={() => onChange(withoutLines(custom, stale))}>
            Remove
          </Button>
        </div>
      ) : null}
    </>
  )
}

/**
 * A figure the player can change for this unit: tapped, it opens its one stepper under it, and Escape closes the stepper
 * back onto it. The statline and each weapon's table share it, so one habit changes both.
 */
function FigureStepper({
  name,
  label,
  value,
  changed,
  className,
  children,
}: {
  name: string
  /** What the figure is, said with its value to a screen reader: the stat, and on a weapon the weapon's name before it. */
  label: string
  value: string
  changed: boolean
  className: string
  children: ReactNode
}) {
  return (
    <Popover>
      <PopoverTrigger
        render={
          <button
            type="button"
            aria-label={`Change ${label}, ${value}`}
            className={`min-w-0 rounded-sm text-center outline-none hover:bg-raised focus-visible:ring-2 focus-visible:ring-primary aria-expanded:bg-raised ${changed ? 'bg-custom/10' : ''} ${className}`}
          />
        }
      >
        <p className="eyebrow">{name}</p>
        <p className={`readout mt-0.5 text-base ${changed ? 'font-semibold text-custom' : 'text-bone'}`}>{value}</p>
      </PopoverTrigger>
      <PopoverContent align="center" side="bottom" className="w-auto p-2.5 text-bone">
        <PopoverTitle className="sr-only">Change {label}</PopoverTitle>
        {children}
      </PopoverContent>
    </Popover>
  )
}

/** Each figure of each weapon the unit takes, as a figure to tap and change, as the statline's are (`WeaponControl`). */
export function customWeaponFigures({ printed, custom, onChange }: Edit & { printed: Pick<Datasheet, 'profiles'> }) {
  const printedOf = new Map(printed.profiles.map((profile) => [profile.id, profile]))
  return (weapon: Profile, value: Profile['values'][number]): ReactNode => {
    // A weapon an Enhancement gives (`given:`) is no VS Data line a customisation could name.
    const base = printedOf.get(weapon.id)
    const kind = datasheetCharacteristicKindOf(value)
    const stat = WEAPON_STAT_OF[kind]
    const from = base && printedValue(base, kind)
    // A melee weapon keeps its reach, which is no number of inches to change.
    if (!stat || from === undefined || (stat === 'range' && !/\d/.test(from))) return null
    // The copy of a weapon an Enhancement improves changes with its printed line, which the customisation names.
    const line = upgradedFrom(weapon.id) ?? weapon.id
    const stored = custom.weapons?.[line]
    // A profile's mode marker (`➤`) is for the eye; a screen reader says the weapon and its mode.
    const label = `${printedWeaponName(weapon.name).replace(/^➤\s*/, '')} ${value.name}`
    return (
      <FigureStepper name={value.name} label={label} value={value.value} changed={stored?.[stat] !== undefined} className="w-full py-0.5">
        {stat === 'attacks' || stat === 'damage' ? (
          <DiceFigure
            name={value.name}
            label={label}
            printed={from}
            value={stored?.[stat]}
            onChange={(next) => onChange(withWeaponStat(custom, line, stat, next))}
          />
        ) : (
          <StepModifier
            name={value.name}
            label={label}
            tone="custom"
            options={numberSteps(stat, from, stored?.[stat])}
            value={stored?.[stat]}
            onChange={(next) => onChange(withWeaponStat(custom, line, stat, next))}
          />
        )}
      </FigureStepper>
    )
  }
}

/** Attacks or Damage: flat or dice, how many dice, and the figure itself, stepped by what is added to them. */
function DiceFigure({
  name,
  label,
  printed,
  value: stored,
  onChange,
}: {
  name: string
  label: string
  printed: string
  value: string | undefined
  onChange: (value: string | undefined) => void
}) {
  const value = dicedValue(printed, stored)
  const kind = diceKind(printed, value)
  const counts = diceCountSteps(printed, value)
  return (
    <div className="flex flex-col items-center gap-2">
      <fieldset className="flex gap-1.5" aria-label={`Dice for ${label}`}>
        {DICE_KINDS.map(([each, title]) => (
          <Chip key={title} label={title} checked={kind === each} onChange={() => onChange(withDiceKind(printed, value, each))} />
        ))}
      </fieldset>
      {counts.length ? (
        <StepModifier name="Dice" label={`${label} dice`} tone="custom" options={counts} value={value} onChange={onChange} />
      ) : null}
      <StepModifier name={name} label={label} tone="custom" wide options={diceSteps(printed, value)} value={value} onChange={onChange} />
    </div>
  )
}

/**
 * What the simulator applies for an ability the player wrote, as the simulator's own grants, and whether it reaches the
 * whole attached unit or this unit alone. One granting nothing is listed in the simulator as not calculated.
 */
export function AbilityGrants({ ability, onChange }: { ability: Ability; onChange: (ability: Ability) => void }) {
  const given = ability.grants ?? {}
  const set = <K extends keyof typeof given>(field: K, value: (typeof given)[K] | undefined) => {
    const { [field]: _previous, ...rest } = given
    const next = value === undefined ? rest : { ...rest, [field]: value }
    const { grants: _grants, ...named } = ability
    onChange(Object.keys(next).length ? { ...named, grants: next } : named)
  }
  return (
    <div className="space-y-2">
      <fieldset
        className="flex min-w-0 flex-wrap gap-1.5"
        aria-label={`What ${ability.name.trim() || 'the ability'} gives in the simulator`}
      >
        {grants.map(([field, name]) => (
          <Chip key={field} label={name} checked={Boolean(given[field])} onChange={(on) => set(field, on || undefined)} />
        ))}
        <StepModifier
          name="Sustained"
          label="Sustained Hits"
          options={[[undefined, '—'], ...Object.keys(sustainedAmounts).map((key) => [key, key] as const)]}
          value={sustainedKey(given.sustained)}
          onChange={(key) => set('sustained', key === undefined ? undefined : sustainedAmounts[key])}
        />
        <ChipFamily value={given.hitReroll} options={hitRerolls} onChange={(value) => set('hitReroll', value)} ineffective={() => false} />
        <ChipFamily
          value={given.woundReroll}
          options={woundRerolls}
          onChange={(value) => set('woundReroll', value)}
          ineffective={() => false}
        />
        <StepModifier
          name="FNP"
          label="Feel No Pain"
          options={[[undefined, '—'], ...[6, 5, 4, 3, 2].map((roll) => [roll, `${roll}+`] as const)]}
          value={given.feelNoPain ?? undefined}
          onChange={(roll) => set('feelNoPain', roll)}
        />
      </fieldset>
      <label className="flex items-center gap-2 text-xs text-dim">
        <Switch
          checked={Boolean(ability.attachedUnit)}
          onCheckedChange={(on) => {
            const { attachedUnit: _previous, ...rest } = ability
            onChange(on ? { ...rest, attachedUnit: true } : rest)
          }}
        />
        {ability.attachedUnit ? 'Reaches the whole attached unit' : 'This unit only'}
      </label>
    </div>
  )
}
