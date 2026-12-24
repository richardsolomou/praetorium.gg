import { Undo2, X } from 'lucide-react'
import type { CustomUnit } from '../../../../core/customUnits'
import { isRemovableAbility, removableId } from '../../../../core/customUnits'
import type { Datasheet } from '../../../../contracts/catalogue'

type Ability = Datasheet['abilities'][number]

const CHIP =
  'chip inline-flex min-h-6 max-w-full items-center gap-1 py-0.5 text-left leading-none whitespace-normal outline-none focus-visible:ring-2 focus-visible:ring-primary'

/**
 * An ability while its player customises the unit or the weapon that has it: a tap takes it away, and one taken away stays
 * struck through where it was, to put back. One button in both states, so it keeps the focus. `added` marks one the
 * datasheet doesn't print.
 */
export function AbilityChip({
  name,
  label,
  removed = false,
  added = false,
  onClick,
}: {
  name: string
  label: string
  removed?: boolean
  added?: boolean
  onClick: () => void
}) {
  const tone = removed
    ? 'border-dashed border-custom/60 text-faint hover:text-bone'
    : `${added ? 'border-custom/60 bg-custom/10 text-custom' : 'border-edge text-bone'} hover:bg-raised`
  const Icon = removed ? Undo2 : X
  return (
    <button type="button" aria-label={label} onClick={onClick} className={`${CHIP} ${tone}`}>
      <span className={removed ? 'line-through' : undefined}>{name}</span>
      <Icon aria-hidden className="size-3 shrink-0" />
    </button>
  )
}

/** The sheet's abilities with those its player took away back where the datasheet prints them. */
export function printedAbilities({ abilities, removedAbilities = [] }: Pick<Datasheet, 'abilities' | 'removedAbilities'>): Ability[] {
  return removedAbilities.reduce<Ability[]>((all, { ability, after }) => {
    const before = all.findIndex(({ id }) => id === after)
    return all.toSpliced(after === null ? 0 : before < 0 ? all.length : before + 1, 0, ability)
  }, abilities)
}

/**
 * How a unit's printed abilities read as its player's customisation has them: which are taken away, and while customising
 * (`onChange`) a chip in place of each name that can be. While customising, a tap shows from the customisation itself,
 * before the datasheet is read again; to a reader, from the sheet.
 */
export function abilityRemoval(
  written: { custom: CustomUnit; onChange?: (custom: CustomUnit) => void } | undefined,
  printed: readonly Ability[],
  removed: readonly Ability[],
) {
  const custom = written?.custom
  const onChange = written?.onChange
  const chosen = new Set(onChange ? custom?.removed?.map(({ id }) => id) : [])
  const isChosen = (ability: Ability) => isRemovableAbility(ability) && chosen.has(removableId(ability))
  // An ability the player picks others from takes them with it.
  const offered = new Set(printed.flatMap((ability) => (isChosen(ability) ? (ability.offers ?? []) : [])))
  const gone = new Set(
    onChange ? printed.filter((ability) => isChosen(ability) || (ability.vsDataId && offered.has(ability.vsDataId))) : removed,
  )
  const set = (next: NonNullable<CustomUnit['removed']>) => {
    const { removed: _previous, ...rest } = custom ?? {}
    onChange?.(next.length ? { ...rest, removed: next } : rest)
  }
  const kept = (ids: readonly string[]) => (custom?.removed ?? []).filter(({ id }) => !ids.includes(id))
  const known = new Set(printed.filter(isRemovableAbility).map(removableId))
  return {
    isGone: (ability: Ability) => gone.has(ability),
    chip: (ability: Ability) =>
      onChange && isRemovableAbility(ability) ? (
        <AbilityChip
          name={ability.name}
          label={gone.has(ability) ? `Put ${ability.name} back` : `Remove ${ability.name}`}
          removed={gone.has(ability)}
          onClick={() => {
            const id = removableId(ability)
            set(gone.has(ability) ? kept([id]) : [...kept([id]), { id, name: ability.name }])
          }}
        />
      ) : null,
    /** Those the datasheet no longer has, as after a rules update drops or renames one: they change nothing. */
    stale: onChange ? (custom?.removed ?? []).filter(({ id }) => !known.has(id)) : [],
    forget: (ids: readonly string[]) => set(kept(ids)),
  }
}
