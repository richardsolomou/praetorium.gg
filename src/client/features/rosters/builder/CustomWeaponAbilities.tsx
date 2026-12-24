import { Plus, Undo2, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import type { Datasheet } from '../../../../contracts/catalogue'
import type { CustomUnit } from '../../../../core/customUnits'
import { datasheetCharacteristicKindOf, datasheetProfileKindOf } from '../../../../core/datasheetStructure'
import { splitWeaponKeywords } from '../../../../core/ruleReference'
import { upgradedFrom } from '../../../../core/upgradedWeapon'
import { printedWeaponName } from '../../../../core/wargearNames'
import { GRANTED_TAG_CLASS } from '../../../components/Keyword'
import { Chip, Choice } from '../../simulator/CombatControls'
import { StepModifier } from '../../simulator/ManualModifiers'
import { withWeaponKeywords } from '../customUnitEdits'
import {
  amountOf,
  ANTI_TARGETS,
  antiOf,
  hasAbility,
  holdsKeyword,
  NUMBERED_ABILITIES,
  PLAIN_ABILITIES,
  withAbility,
  withAmount,
  withAnti,
} from '../weaponAbilities'
import { printedValue } from './CustomStats'

type Profile = Datasheet['profiles'][number]

/**
 * Each weapon's abilities while its player customises it, in the place the weapon prints them: a tap takes one away or
 * puts a printed one back, and Ability opens every one the simulator applies. What an Enhancement or a rule gives the
 * weapon stays beside them, as it isn't the weapon's own to change.
 */
export function customWeaponAbilities({
  printed,
  custom,
  onChange,
}: {
  printed: Pick<Datasheet, 'profiles'>
  custom: CustomUnit
  onChange: (custom: CustomUnit) => void
}) {
  const printedOf = new Map(printed.profiles.map((profile) => [profile.id, profile]))
  return (weapon: Profile): ReactNode => {
    // A weapon an Enhancement gives (`given:`) is no VS Data line a customisation could name.
    const base = printedOf.get(weapon.id)
    if (!base) return null
    const line = upgradedFrom(weapon.id) ?? weapon.id
    const own = splitWeaponKeywords(printedValue(base, 'keywords'))
    const keywords = custom.weapons?.[line]?.keywords ?? own
    const shown = weapon.values.find((value) => datasheetCharacteristicKindOf(value) === 'keywords')?.value
    return (
      <WeaponAbilities
        weapon={printedWeaponName(weapon.name).replace(/^➤\s*/, '')}
        melee={datasheetProfileKindOf(weapon) === 'melee-weapon'}
        printed={own}
        keywords={keywords}
        granted={splitWeaponKeywords(shown).filter((keyword) => !holdsKeyword(keywords, keyword) && !holdsKeyword(own, keyword))}
        onChange={(next) => onChange(withWeaponKeywords(custom, line, own, next))}
      />
    )
  }
}

const ABILITY =
  'chip inline-flex min-h-6 items-center gap-1 py-0.5 leading-none outline-none focus-visible:ring-2 focus-visible:ring-primary'

function WeaponAbilities({
  weapon,
  melee,
  printed,
  keywords,
  granted,
  onChange,
}: {
  weapon: string
  melee: boolean
  printed: readonly string[]
  keywords: readonly string[]
  granted: readonly string[]
  onChange: (keywords: string[]) => void
}) {
  const removed = printed.filter((keyword) => !holdsKeyword(keywords, keyword))
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1">
      {keywords.map((keyword) => (
        <button
          key={keyword}
          type="button"
          aria-label={`Remove ${keyword} from ${weapon}`}
          onClick={() => onChange(keywords.filter((each) => each !== keyword))}
          className={`${ABILITY} ${holdsKeyword(printed, keyword) ? 'border-edge text-bone' : 'border-custom/60 bg-custom/10 text-custom'} hover:bg-raised`}
        >
          {keyword}
          <X aria-hidden className="size-3" />
        </button>
      ))}
      {removed.map((keyword) => (
        <button
          key={keyword}
          type="button"
          aria-label={`Put ${keyword} back on ${weapon}`}
          onClick={() => onChange([...keywords, keyword])}
          className={`${ABILITY} border-dashed border-custom/60 text-faint hover:text-bone`}
        >
          <span className="line-through">{keyword}</span>
          <Undo2 aria-hidden className="size-3" />
        </button>
      ))}
      {granted.map((keyword) => (
        <span key={keyword} className={GRANTED_TAG_CLASS}>
          {keyword}
        </span>
      ))}
      <Popover>
        <PopoverTrigger render={<Button variant="outline" size="xs" aria-label={`Change abilities of ${weapon}`} />}>
          <Plus aria-hidden /> Ability
        </PopoverTrigger>
        <PopoverContent
          align="start"
          side="bottom"
          className="max-h-(--available-height) w-80 max-w-[calc(100vw-1.5rem)] overflow-y-auto overscroll-contain p-3 text-bone"
        >
          <PopoverTitle className="sr-only">Abilities of {weapon}</PopoverTitle>
          <AbilityChoices melee={melee} keywords={keywords} onChange={onChange} />
        </PopoverContent>
      </Popover>
    </div>
  )
}

function AbilityChoices({
  melee,
  keywords,
  onChange,
}: {
  melee: boolean
  keywords: readonly string[]
  onChange: (keywords: string[]) => void
}) {
  const offered = ({ only }: { only?: 'ranged' | 'melee' }) => !only || (only === 'melee') === melee
  const anti = antiOf(keywords)
  const targets = ANTI_TARGETS.filter((target) => !anti.some((held) => held.target === target.toLowerCase()))
  return (
    <div className="space-y-3">
      <fieldset className="flex min-w-0 flex-wrap gap-1.5" aria-label="Abilities">
        {PLAIN_ABILITIES.filter(offered).map(({ name }) => (
          <Chip key={name} label={name} checked={hasAbility(keywords, name)} onChange={(on) => onChange(withAbility(keywords, name, on))} />
        ))}
      </fieldset>
      <fieldset className="flex min-w-0 flex-wrap gap-1.5" aria-label="Abilities with a number">
        {NUMBERED_ABILITIES.filter(offered).map(({ name, amounts = [] }) => {
          const held = amountOf(keywords, name)
          // One a datasheet prints past those on offer, such as Rapid Fire 9, stays among them.
          const values = held === undefined || amounts.includes(held) ? amounts : [...amounts, held]
          return (
            <StepModifier
              key={name}
              name={name}
              label={name}
              options={[[undefined, '—'], ...values.map((amount) => [amount, amount] as const)]}
              value={held}
              onChange={(amount) => onChange(withAmount(keywords, name, amount))}
            />
          )
        })}
        {anti.map(({ keyword, target, roll }) => (
          <StepModifier
            key={keyword}
            name={`Anti-${target.replaceAll(/\b[a-z]/g, (letter) => letter.toUpperCase())}`}
            label={`Anti-${target}`}
            options={[[undefined, '—'], ...[6, 5, 4, 3, 2].map((each) => [each, `${each}+`] as const)]}
            value={roll}
            onChange={(next) =>
              onChange(
                withAnti(
                  keywords,
                  target.replaceAll(/\b[a-z]/g, (letter) => letter.toUpperCase()),
                  next,
                ),
              )
            }
          />
        ))}
      </fieldset>
      <Choice
        label="Anti"
        ariaLabel="Add Anti against"
        inline
        value=""
        choices={[['', 'Pick a target'], ...targets.map((target) => [target, target] as const)]}
        onChange={(target) => target && onChange(withAnti(keywords, target, 4))}
      />
    </div>
  )
}
