import { Pencil } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { Switch } from '@/components/ui/switch'
import type { Datasheet } from '../../../../contracts/catalogue'
import type { CustomUnit } from '../../../../core/customUnits'
import {
  datasheetCharacteristicKindOf,
  datasheetProfilesByKind,
  invulnerableSaveOf,
  statlineValues,
} from '../../../../core/datasheetStructure'
import { printedWeaponName } from '../../../../core/wargearNames'
import { characteristicProfileGroups } from '../../../components/DatasheetProfiles'
import { Chip } from '../../simulator/CombatControls'
import { ChipFamily, hitRerolls, StepModifier, sustainedAmounts, woundRerolls } from '../../simulator/ManualModifiers'
import { grants, sustainedKey } from '../../simulator/matchupModifiers'
import {
  diceSteps,
  invulnerableSteps,
  numberSteps,
  staleLines,
  UNIT_STAT_OF,
  unitLineOf,
  WEAPON_STAT_OF,
  withoutLines,
  withUnitStat,
  withWeaponStat,
} from '../customUnitEdits'

type Profile = Datasheet['profiles'][number]
type Edit = { custom: CustomUnit; onChange: (custom: CustomUnit) => void }
type Ability = NonNullable<CustomUnit['abilities']>[number]

/** A figure as printed, before what wargear or an Enhancement adds, which a custom value replaces. */
const printedValue = (profile: Profile | undefined, kind: string) => {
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
}: Edit & { sheet: Pick<Datasheet, 'profiles'>; printed: Pick<Datasheet, 'profiles'>; available?: Pick<Datasheet, 'profiles'> }) {
  const printedOf = new Map(printed.profiles.map((profile) => [profile.id, profile]))
  const groups = characteristicProfileGroups(datasheetProfilesByKind(sheet).unit)
  const stale = available ? staleLines(custom, available) : []
  const lines = groups.map((group) => {
    const shown = group[0]!
    const ids = [...new Set(group.flatMap((profile) => unitLineOf(profile.id) ?? []))]
    if (!ids.length) return null
    const base = printedOf.get(shown.id)
    const stored = custom.units?.[ids[0]!]
    const invulnerable = printedValue(base, 'invulnerable-save')
    return (
      <section key={shown.id} data-slot="unit-profile" className="phone-bleed">
        {groups.length > 1 ? <p className="eyebrow bleed-px-2 pb-1 text-faint">{shown.name}</p> : null}
        <div className="grid grid-cols-6 divide-x divide-edge border-y border-edge">
          {statlineValues(shown.values).map((value) => {
            const kind = datasheetCharacteristicKindOf(value)
            const stat = UNIT_STAT_OF[kind]
            const changed = stat !== undefined && stored?.[stat] !== undefined
            const figure = (
              <>
                <p className="eyebrow">{value.name}</p>
                <p className={`readout mt-0.5 text-base ${changed ? 'font-semibold text-info' : ''}`}>{value.value}</p>
              </>
            )
            if (!stat)
              return (
                <div key={value.name} className="min-w-0 px-1 py-2 text-center">
                  {figure}
                </div>
              )
            return (
              <Popover key={value.name}>
                <PopoverTrigger
                  render={
                    <button
                      type="button"
                      aria-label={`Change ${value.name}, ${value.value}`}
                      className={`min-w-0 px-1 py-2 text-center outline-none hover:bg-raised focus-visible:ring-2 focus-visible:ring-primary aria-expanded:bg-raised ${changed ? 'bg-primary/10' : ''}`}
                    />
                  }
                >
                  {figure}
                </PopoverTrigger>
                <PopoverContent align="center" side="bottom" className="w-auto p-2.5 text-bone">
                  <PopoverTitle className="sr-only">Change {value.name}</PopoverTitle>
                  <StepModifier
                    name={value.name}
                    label={value.name}
                    options={numberSteps(stat, printedValue(base, kind), stored?.[stat])}
                    value={stored?.[stat]}
                    onChange={(next) => onChange(withUnitStat(custom, ids, stat, next))}
                  />
                </PopoverContent>
              </Popover>
            )
          })}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-edge bleed-px-2 py-1.5">
          <span className="text-xs text-faint">Tap a figure to change it for this unit</span>
          <StepModifier
            name="Invuln"
            label="invulnerable save"
            options={invulnerableSteps(invulnerable ?? invulnerableSaveOf(shown.values)?.value)}
            value={stored?.invulnerable}
            onChange={(next) => onChange(withUnitStat(custom, ids, 'invulnerable', next))}
          />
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

/** Under each weapon the unit takes: a quiet Customise action opening a stepper for each figure it prints. */
export function customWeaponNote({ printed, custom, onChange }: Edit & { printed: Pick<Datasheet, 'profiles'> }) {
  const printedOf = new Map(printed.profiles.map((profile) => [profile.id, profile]))
  return (weapon: Profile): ReactNode => {
    // A weapon an Enhancement gives (`given:`) is no VS Data line a customisation could name.
    const base = printedOf.get(weapon.id)
    if (!base) return null
    const stored = custom.weapons?.[weapon.id]
    const changed = Boolean(stored && Object.keys(stored).length)
    const name = printedWeaponName(weapon.name)
    return (
      <Popover>
        <PopoverTrigger
          render={
            <Button
              variant="ghost"
              size="xs"
              className={`-ml-1 px-1! text-2xs hover:bg-transparent hover:text-bone aria-expanded:text-bone ${changed ? 'text-info' : 'text-faint'}`}
            />
          }
        >
          <Pencil className="size-3" aria-hidden />
          {changed ? 'Customised' : 'Customise'}
        </PopoverTrigger>
        <PopoverContent align="start" side="bottom" className="w-auto max-w-[calc(100vw-1rem)] p-2.5 text-bone">
          <PopoverTitle className="eyebrow mb-2 text-faint">{name}</PopoverTitle>
          <div className="flex flex-wrap gap-1.5">
            {base.values.map((value) => {
              const stat = WEAPON_STAT_OF[datasheetCharacteristicKindOf(value)]
              if (!stat) return null
              const from = value.baseValue ?? value.value
              const label = `${name} ${value.name}`
              return stat === 'attacks' || stat === 'damage' ? (
                <StepModifier
                  key={value.name}
                  name={value.name}
                  label={label}
                  options={diceSteps(from, stored?.[stat])}
                  value={stored?.[stat]}
                  onChange={(next) => onChange(withWeaponStat(custom, weapon.id, stat, next))}
                />
              ) : (
                <StepModifier
                  key={value.name}
                  name={value.name}
                  label={label}
                  options={numberSteps(stat, from, stored?.[stat])}
                  value={stored?.[stat]}
                  onChange={(next) => onChange(withWeaponStat(custom, weapon.id, stat, next))}
                />
              )
            })}
          </div>
        </PopoverContent>
      </Popover>
    )
  }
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
