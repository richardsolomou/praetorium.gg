import { type ReactNode, useRef, useState } from 'react'
import { Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { Switch } from '@/components/ui/switch'
import type { Datasheet } from '../../../../contracts/catalogue'
import { CUSTOM_MODIFIER, type CustomUnit } from '../../../../core/customUnits'
import { datasheetCharacteristicKindOf, datasheetProfilesByKind, statlineValues } from '../../../../core/datasheetStructure'
import { upgradedFrom } from '../../../../core/upgradedWeapon'
import { printedWeaponName } from '../../../../core/wargearNames'
import { characteristicProfileGroups } from '../../../components/DatasheetProfiles'
import { InvulnerableSaves, type ShownSave, useInvulnerableSaves, useTypedSaves } from '../../../components/InvulnerableSaves'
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
 * The unit's statline while its player customises it: each figure opens a stepper that sets it for this unit alone, its
 * invulnerable save in the saves below (`CustomSaves`). Lines that read alike change together, as the pane shows them as
 * one. Below, changes to lines the datasheet no longer prints (`available`, every line it could take) say they no longer
 * apply.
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
  const groups = characteristicProfileGroups(datasheetProfilesByKind(sheet).unit)
  const stale = available ? staleLines(custom, available) : []
  const lines = groups.map((group) => {
    const shown = group[0]!
    const ids = [...new Set(group.flatMap((profile) => unitLineOf(profile.id) ?? []))]
    if (!ids.length) return null
    const base = printedOf.get(shown.id)
    const stored = custom.units?.[ids[0]!]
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
                options={numberSteps(stat, printedValue(base, kind), stored?.[stat])}
                stored={stored?.[stat]}
                onChange={(next) => onChange(withUnitStat(custom, ids, stat, next))}
                // Square, as the plain figures beside it are, so the line between two figures runs straight to the table's edges.
                className="items-center px-1 py-2"
                figureClassName="mt-0.5"
              />
            )
          })}
        </div>
      </section>
    )
  })
  return (
    <>
      {lines}
      {stale.length ? (
        <StaleChanges
          what={stale.length === 1 ? 'A changed line' : `${stale.length} changed lines`}
          count={stale.length}
          onRemove={() => onChange(withoutLines(custom, stale))}
        />
      ) : null}
    </>
  )
}

/** Says that changes name what the datasheet no longer has, as after a rules update, and takes them off. */
export const StaleChanges = ({ what, count, onRemove }: { what: string; count: number; onRemove: () => void }) => (
  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-edge bleed-px-2 py-1.5">
    <span className="min-w-0 flex-1 text-xs text-faint">
      {what} no longer {count === 1 ? 'applies' : 'apply'}: the datasheet no longer has {count === 1 ? 'it' : 'them'}
    </span>
    <Button variant="outline" size="xs" onClick={onRemove}>
      Remove
    </Button>
  </div>
)

/** A figure to tap while customising, as the model count is a figure to hover; Custom Gold, as the mode is. */
export const TAPPABLE = 'underline decoration-custom/60 decoration-dotted underline-offset-4'

/**
 * A figure the player can change for this unit: tapped, it opens its one stepper under it, and Escape closes the stepper
 * back onto it. The statline, each weapon's table and the saves share it, so one habit changes them all. A changed figure
 * says what the datasheet printed under it, and its stepper offers to go back to that, which stores nothing.
 */
function FigureStepper<T>({
  name,
  label,
  value,
  options,
  stored,
  onChange,
  className,
  figureClassName = '',
  eyebrow = true,
  tone = 'custom',
  note,
  printedAs,
  controls,
}: {
  name: string
  /** What the figure is, said with its value to a screen reader: the stat, and on a weapon the weapon's name before it. */
  label: string
  value: string
  /** The stepper's choices, worst to best, `undefined` among them for what the datasheet prints. */
  options: readonly (readonly [T | undefined, string])[]
  /** What the customisation stores, `undefined` where it leaves the figure as printed. */
  stored: T | undefined
  onChange: (next: T | undefined) => void
  className: string
  figureClassName?: string
  /** Whether the figure names itself above its value, as a statline's do; a save's row names it beside. */
  eyebrow?: boolean
  /** `info` where something else, as an Enhancement, also changes the figure shown, which then reads as that change does. */
  tone?: 'custom' | 'info'
  /** Said under the stepper, about what it offers. */
  note?: ReactNode
  /** What the datasheet prints, where its step's own words are too short to say it, as a starred save is. */
  printedAs?: string
  /** What changes the figure in place of its one stepper, as dice take more than one. */
  controls?: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const changed = stored !== undefined
  const printed = printedAs ?? options.find(([option]) => option === undefined)?.[1]
  const was = changed && printed !== undefined && tone === 'custom' ? printed : undefined
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <button
            type="button"
            // Its figure from the top, as a button would centre it: a changed figure's cell is the taller for "was", and its
            // name and value stay level with its neighbours'.
            aria-label={`Change ${label}, ${value}${was === undefined ? '' : `, was ${was}`}`}
            className={`flex min-w-0 flex-col justify-start outline-none hover:bg-raised focus-visible:ring-2 focus-visible:ring-primary aria-expanded:bg-raised ${changed && tone === 'custom' ? 'bg-custom/10' : ''} ${className}`}
          />
        }
      >
        {eyebrow ? <span className="eyebrow block">{name}</span> : null}
        <span
          className={`readout block text-base ${figureClassName} ${tone === 'info' ? 'font-semibold text-info' : changed ? 'font-semibold text-custom' : 'text-bone'}`}
        >
          <span className={TAPPABLE}>{value}</span>
        </span>
        {/* Wraps rather than widening its column, so a long figure such as D6+3 still fits a phone's statline. */}
        {was === undefined ? null : <span className="block text-xs leading-tight text-faint">was {was}</span>}
      </PopoverTrigger>
      <PopoverContent align="center" side="bottom" className="w-auto max-w-72 p-2.5 text-bone">
        <PopoverTitle className="sr-only">Change {label}</PopoverTitle>
        {controls ?? (
          <StepModifier name={name} label={label} tone="custom" wide={!eyebrow} options={options} value={stored} onChange={onChange} />
        )}
        {note}
        {was === undefined ? null : (
          // Closing the stepper behind it, as the button itself goes once the figure is back, and focus with it.
          <BackTo
            printed={was}
            onClick={() => {
              onChange(undefined)
              setOpen(false)
            }}
          />
        )}
      </PopoverContent>
    </Popover>
  )
}

/** A changed figure's way back to what the datasheet prints, under its stepper. */
export function BackTo({ printed, onClick }: { printed: string; onClick: () => void }) {
  return (
    <div className="border-t border-edge pt-1.5">
      <Button variant="ghost" size="xs" className="w-full text-dim" onClick={onClick}>
        Back to {printed}
      </Button>
    </div>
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
    const figure = {
      name: value.name,
      label,
      value: value.value,
      // Its padding taken back out of the row, so its figures sit level with a figure no stepper changes, as a melee weapon's Range.
      className: '-my-0.5 w-full items-center rounded-sm py-0.5',
    }
    if (stat === 'attacks' || stat === 'damage') {
      const dice = {
        options: diceSteps(from, stored?.[stat]),
        stored: dicedValue(from, stored?.[stat]),
        onChange: (next: string | undefined) => onChange(withWeaponStat(custom, line, stat, next)),
      }
      return (
        <FigureStepper
          {...figure}
          {...dice}
          // A figure turned flat has no printed dice among its steps to say.
          printedAs={from}
          controls={<DiceControls name={value.name} label={label} printed={from} {...dice} />}
        />
      )
    }
    return (
      <FigureStepper
        {...figure}
        options={numberSteps(stat, from, stored?.[stat])}
        stored={stored?.[stat]}
        onChange={(next) => onChange(withWeaponStat(custom, line, stat, next))}
      />
    )
  }
}

/** Attacks or Damage: flat or dice, how many dice, and the figure itself, stepped by what is added to them. */
function DiceControls({
  name,
  label,
  printed,
  options,
  stored,
  onChange,
}: {
  name: string
  label: string
  printed: string
  options: ReturnType<typeof diceSteps>
  stored: string | undefined
  onChange: (value: string | undefined) => void
}) {
  const kind = diceKind(printed, stored)
  const counts = diceCountSteps(printed, stored)
  return (
    <div className="flex flex-col items-center gap-2">
      <fieldset className="flex gap-1.5" aria-label={`Dice for ${label}`}>
        {DICE_KINDS.map(([each, title]) => (
          <Chip key={title} label={title} checked={kind === each} onChange={() => onChange(withDiceKind(printed, stored, each))} />
        ))}
      </fieldset>
      {counts.length ? (
        <StepModifier name="Dice" label={`${label} dice`} tone="custom" options={counts} value={stored} onChange={onChange} />
      ) : null}
      <StepModifier name={name} label={label} tone="custom" wide options={options} value={stored} onChange={onChange} />
    </div>
  )
}

/**
 * The unit's invulnerable saves while its player customises it, as the pane shows them otherwise (`DatasheetSaves`), each
 * save of the unit's own lines a figure to tap that sets that line's save, as Invuln did beside the statline. A line
 * printing none has a row too, a dash to tap, so a save can be given to a unit that has none. A save its wargear gives its
 * bearers is no line's, so it stays as it reads; one an Enhancement also changes reads in Chart Blue, as outside the mode.
 */
export function CustomSaves({
  sheet,
  lines,
  printed,
  custom,
  onChange,
}: Edit & {
  /** What the pane shows the saves of: its distinct lines, wargear's saves and the customisation's (`DatasheetSaves`). */
  sheet: Pick<Datasheet, 'id' | 'vsUnitId' | 'profiles' | 'bearerSaves' | 'customSaves'>
  /** Every line, as the statline takes them, whose alike lines a save changes together. */
  lines: Pick<Datasheet, 'profiles'>
  printed: Pick<Datasheet, 'id' | 'vsUnitId' | 'profiles'>
}) {
  const saves = useInvulnerableSaves(sheet)
  // Saves held against some attacks or on a condition, which the statline leaves out, though the line prints them.
  const typed = useTypedSaves(printed) ?? []
  const printedOf = new Map(printed.profiles.map((profile) => [profile.id, profile]))
  const shownOf = new Map(sheet.profiles.map((profile) => [profile.id, profile]))
  const groups = characteristicProfileGroups(datasheetProfilesByKind(lines).unit).flatMap((group) => {
    const ids = [...new Set(group.flatMap((profile) => unitLineOf(profile.id) ?? []))]
    if (!ids.length) return []
    // Only the datasheet's own save: the shown one carries the customisation and any bonus, which would read as printed.
    const invulnerable = printedValue(printedOf.get(group[0]!.id), 'invulnerable-save')
    const held = invulnerable ? undefined : typedSaves(typed, ids)
    return [{ group, ids, invulnerable, held }]
  })
  const groupOf = (save: ShownSave) =>
    groups.find(({ group, ids }) => (save.line ? ids.includes(save.line) : group.some((profile) => profile.id === save.key)))
  const named = groups.length > 1
  // Each row with the line it sets and the profile it shows. A line's first row is keyed by the line, whatever save it
  // shows, so a step from no save to one, or from typed saves to one, keeps the row and the stepper open in it.
  const rows = groups.flatMap((entry) => {
    const shown = entry.group[0]!
    const own = saves.filter((save) => groupOf(save) === entry)
    const listed = own.length ? own : [{ key: shown.id, model: named ? shown.name : undefined, value: '—' }]
    return listed.map((save, at) => ({ save: at ? save : { ...save, key: `line:${shown.id}` }, entry, profile: save.key }))
  })
  const ordered = [...rows, ...saves.filter((save) => !groupOf(save)).map((save) => ({ save, entry: undefined, profile: save.key }))]
  if (!ordered.length) return null
  const rowOf = new Map(ordered.map((row) => [row.save.key, row]))
  const figure = (save: ShownSave) => {
    const row = rowOf.get(save.key)
    if (!row?.entry) return null
    const { ids, invulnerable, held } = row.entry
    const stored = custom.units?.[ids[0]!]?.invulnerable
    const value = shownOf.get(row.profile)?.values.find((each) => datasheetCharacteristicKindOf(each) === 'invulnerable-save')
    // What else changed the save shown, a customisation aside, as an Enhancement does.
    const bonus = Boolean(value?.modifiers?.some((source) => source !== CUSTOM_MODIFIER))
    const label = save.model ? `${save.model} invulnerable save` : 'invulnerable save'
    return (
      <FigureStepper
        name="Invuln"
        label={label}
        value={save.value}
        options={invulnerableSteps(invulnerable, held)}
        stored={stored}
        onChange={(next) => onChange(withUnitStat(custom, ids, 'invulnerable', next))}
        className="-my-1 items-end rounded-sm px-1 py-1 text-right"
        eyebrow={false}
        tone={bonus ? 'info' : 'custom'}
        printedAs={invulnerable ? undefined : (held?.label ?? 'none')}
        // The stepper reads typed saves as their best, starred, as it has room for no more; this names them.
        note={held ? <p className="text-xs text-faint">* {held.label}, as printed</p> : null}
      />
    )
  }
  return <InvulnerableSaves saves={ordered.map((row) => row.save)} look="panel" figure={figure} />
}

/** What an ability the player wrote gives in the simulator, by the names its choices (`AbilityGrants`) have, in their order. */
export function abilityEffects(ability: Ability): string[] {
  const given = ability.grants ?? {}
  const sustained = sustainedKey(given.sustained)
  return [
    ...grants.flatMap(([field, name]) => (given[field] ? [name] : [])),
    ...(sustained ? [`Sustained Hits ${sustained}`] : []),
    ...hitRerolls.flatMap(([value, name]) => (value === given.hitReroll ? [name] : [])),
    ...woundRerolls.flatMap(([value, name]) => (value === given.woundReroll ? [name] : [])),
    ...(given.feelNoPain ? [`Feel No Pain ${given.feelNoPain}+`] : []),
  ]
}

/**
 * What the simulator applies for an ability the player wrote, as the simulator's own grants, and whether it reaches the
 * whole attached unit or this unit alone. One granting nothing is listed in the simulator as not calculated.
 */
export function AbilityGrants({ ability, onChange }: { ability: Ability; onChange: (ability: Ability) => void }) {
  const given = ability.grants ?? {}
  // Behind one button until wanted, as most abilities a player writes are told at the table rather than simulated; one that
  // already gives something shows its choices. Read from the ability each time as well as kept, since forms are kept by
  // position: removing one above hands its form, and what it had wanted, to the ability below.
  const [wanted, setShown] = useState(() => Object.keys(given).length > 0)
  const shown = wanted || Object.keys(given).length > 0
  // The button goes as it opens the choices, so the first of them takes the focus it held.
  const opened = useRef(false)
  const set = <K extends keyof typeof given>(field: K, value: (typeof given)[K] | undefined) => {
    const { [field]: _previous, ...rest } = given
    const next = value === undefined ? rest : { ...rest, [field]: value }
    const { grants: _grants, ...named } = ability
    onChange(Object.keys(next).length ? { ...named, grants: next } : named)
  }
  return (
    <div className="space-y-2">
      {shown ? (
        <fieldset
          ref={(choices) => {
            if (!choices || !opened.current) return
            opened.current = false
            choices.querySelector<HTMLElement>('button')?.focus()
          }}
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
          <ChipFamily
            value={given.hitReroll}
            options={hitRerolls}
            onChange={(value) => set('hitReroll', value)}
            ineffective={() => false}
          />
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
      ) : (
        <Button
          variant="outline"
          size="xs"
          onClick={() => {
            opened.current = true
            setShown(true)
          }}
        >
          <Plus aria-hidden /> Simulator effect
        </Button>
      )}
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
