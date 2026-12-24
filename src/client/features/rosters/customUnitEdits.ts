import { diceExpression, type DiceExpression } from '../../../core/combat'
import { combatKeywordKey } from '../../../core/combatKeywords'
import { CUSTOM_MODIFIER, type CustomUnit, isCustomPick } from '../../../core/customUnits'
import type { Datasheet, DatasheetCharacteristicKind } from '../../../contracts/catalogue'
import { datasheetCharacteristicKindOf } from '../../../core/datasheetStructure'
import { splitWeaponKeywords } from '../../../core/ruleReference'
import { upgradedFrom } from '../../../core/upgradedWeapon'
import type { VsDataInvulnerableSave } from '../../../shared/vsData'

type UnitStats = NonNullable<CustomUnit['units']>[string]
type WeaponStats = NonNullable<CustomUnit['weapons']>[string]
export type UnitStat = keyof UnitStats
export type WeaponStat = keyof WeaponStats
/** A choice for a stepper: `undefined` is the printed value, which the stepper's name puts back. */
export type Step<T> = readonly [T | undefined, string]

/** The stat a custom unit stores for each figure a sheet prints, by the figure's kind. */
export const UNIT_STAT_OF: Partial<Record<DatasheetCharacteristicKind, Exclude<UnitStat, 'invulnerable'>>> = {
  movement: 'movement',
  toughness: 'toughness',
  save: 'save',
  wounds: 'wounds',
  leadership: 'leadership',
  'objective-control': 'objectiveControl',
}
export const WEAPON_STAT_OF: Partial<Record<DatasheetCharacteristicKind, Exclude<WeaponStat, 'keywords'>>> = {
  range: 'range',
  attacks: 'attacks',
  'ballistic-skill': 'skill',
  'weapon-skill': 'skill',
  strength: 'strength',
  'armour-penetration': 'ap',
  damage: 'damage',
}

/** The schema's bounds (`unitStatsSchema`, `weaponStatsSchema`), how far a stepper reaches from the printed value, and how it prints. */
const NUMBERS = {
  movement: { min: 0, max: 99, reach: 6, label: (value: number) => `${value}"` },
  toughness: { min: 1, max: 30, reach: 4, label: String },
  save: { min: 2, max: 7, reach: 6, label: (value: number) => `${value}+`, lowerIsBetter: true },
  wounds: { min: 1, max: 100, reach: 10, label: String },
  leadership: { min: 2, max: 12, reach: 10, label: (value: number) => `${value}+`, lowerIsBetter: true },
  objectiveControl: { min: 0, max: 99, reach: 5, label: String },
  skill: { min: 2, max: 6, reach: 4, label: (value: number) => `${value}+`, lowerIsBetter: true },
  strength: { min: 1, max: 30, reach: 6, label: String },
  ap: { min: -10, max: 0, reach: 4, label: String, lowerIsBetter: true },
  range: { min: 1, max: 999, reach: 24, step: 3, label: (value: number) => `${value}"` },
} as const

const printedNumber = (value: string | undefined) => {
  const match = value?.match(/-?\d+/)
  return match ? Number(match[0]) : undefined
}

/**
 * A number stat's choices, worst to best, as the simulator's steppers run: the printed value as `undefined`, then
 * every value within reach of it inside the schema's bounds, with the stored one kept wherever an agent put it.
 */
export function numberSteps(stat: keyof typeof NUMBERS, printed: string | undefined, current: number | undefined): Step<number>[] {
  const {
    min,
    max,
    reach,
    label,
    step = 1,
    ...order
  } = NUMBERS[stat] as (typeof NUMBERS)[keyof typeof NUMBERS] & { lowerIsBetter?: boolean; step?: number }
  const base = printedNumber(printed)
  // Counted from the printed value, so a range moves by the 3" datasheets print ranges in and passes back through its own.
  const around = Array.from({ length: (2 * reach) / step + 1 }, (_, at) => (base ?? min) - reach + at * step)
  const values = new Set(around.filter((value) => value >= min && value <= max))
  if (current !== undefined) values.add(current)
  const ascending = [...values].toSorted((a, b) => a - b)
  const steps = ascending.map((value): Step<number> => (value === base ? [undefined, printed ?? label(value)] : [value, label(value)]))
  if (base === undefined) steps.unshift([undefined, printed ?? '—'])
  return order.lowerIsBetter ? steps.toReversed() : steps
}

const diceText = ({ dice, sides, bonus }: { dice: number; sides: number; bonus: number }) =>
  dice ? `${dice > 1 ? dice : ''}D${sides}${bonus ? `+${bonus}` : ''}` : String(bonus)

/** The dice an Attacks or Damage figure rolls, as the simulator reads them, or none for a flat number. */
export const DICE_KINDS = [
  [0, 'Flat'],
  [3, 'D3'],
  [6, 'D6'],
] as const
export type DiceKind = (typeof DICE_KINDS)[number][0]
const MOST_DICE = 6

const readDice = (printed: string | undefined, current: string | undefined): DiceExpression =>
  diceExpression(current ?? '') ?? diceExpression(printed ?? '') ?? { dice: 0, sides: 6, bonus: 1 }

export const diceKind = (printed: string | undefined, current: string | undefined): DiceKind => {
  const { dice, sides } = readDice(printed, current)
  return dice ? sides : 0
}

/** `dice` as a customisation stores it: nothing where it is the printed figure. */
const storedDice = (printed: string | undefined, dice: DiceExpression) => {
  const base = diceExpression(printed ?? '')
  const text = diceText(dice)
  return base && diceText(base) === text ? undefined : text
}

/** The figure rolled as another kind: dice become the most they roll, a flat number becomes one die, and a D3 and a D6 swap. */
export function withDiceKind(printed: string | undefined, current: string | undefined, kind: DiceKind): string | undefined {
  const { dice, sides, bonus } = readDice(printed, current)
  if (kind === 0) return storedDice(printed, { dice: 0, sides: 6, bonus: Math.min(100, dice * sides + bonus) })
  return storedDice(printed, dice ? { dice, sides: kind, bonus } : { dice: 1, sides: kind, bonus: 0 })
}

/** A stored figure as the steps below write it, since an agent can send a D6 as `1d6`; nothing where it is the printed one. */
export const dicedValue = (printed: string | undefined, current: string | undefined) =>
  current === undefined ? undefined : storedDice(printed, readDice(printed, current))

/** Each of `values` as a step, the printed one as no change. */
const diceStepsOf = (printed: string | undefined, values: DiceExpression[]) =>
  values.map((dice): Step<string> => [storedDice(printed, dice), diceText(dice)])

/** Attacks or Damage as the dice it rolls now, plus a bonus, or as a flat number, up to a few above the one it has. */
export function diceSteps(printed: string | undefined, current: string | undefined): Step<string>[] {
  const at = readDice(printed, current)
  const base = diceExpression(printed ?? '')
  const most = Math.max(at.bonus, base?.bonus ?? 0) + 6
  const bonuses = Array.from({ length: Math.min(100, most) + 1 }, (_, bonus) => bonus).filter((bonus) => at.dice || bonus || !at.bonus)
  return diceStepsOf(
    printed,
    bonuses.map((bonus) => ({ ...at, bonus })),
  )
}

/** How many dice the figure rolls, from one up; none for a flat number, which rolls none. */
export function diceCountSteps(printed: string | undefined, current: string | undefined): Step<string>[] {
  const at = readDice(printed, current)
  if (!at.dice) return []
  const counts = Array.from({ length: Math.max(MOST_DICE, at.dice) }, (_, more) => more + 1)
  return diceStepsOf(
    printed,
    counts.map((dice) => ({ ...at, dice })),
  ).map(([value], index) => [value, String(counts[index])])
}

/**
 * A line's invulnerable save: none, then each roll from worst to best, the printed one (or none) as `undefined`. A line
 * the statline prints no save for may still hold saves against some attacks or on a condition (`typedSaves`): those
 * are its printed ones, which none takes away and a roll replaces, as `withCustomLines` applies them. Their choice reads
 * as the best of them, starred, as the stepper has room for no more; a note beside it names them. Only the line's own
 * save: an Enhancement's or wargear's, which still apply where better, show in the pane's saves beside it, so every roll
 * stays on offer, the stored one among them.
 */
export function invulnerableSteps(printed: string | undefined, typed?: { best: number }): Step<number | null>[] {
  const base = printedNumber(printed)
  const rolls = [6, 5, 4, 3, 2].map((roll): Step<number | null> => (roll === base ? [undefined, `${roll}+`] : [roll, `${roll}+`]))
  if (base !== undefined) return [[null, 'None'], ...rolls]
  return typed ? [[null, 'None'], [undefined, `${typed.best}+*`], ...rolls] : [[undefined, 'None'], ...rolls]
}

/** VS Data's typed saves for the lines `ids`: the best roll, and all of them as they read, "6+ ranged, 4+ melee". */
export function typedSaves(saves: readonly VsDataInvulnerableSave[], ids: readonly string[]) {
  const held = saves.filter((save) => ids.includes(save.profile))
  if (!held.length) return undefined
  return {
    best: Math.min(...held.map((save) => save.roll)),
    label: held.map((save) => `${save.roll}+${save.against ? ` ${save.against}` : save.conditional ? ' conditional' : ''}`).join(', '),
  }
}

/** `lines` with `field` set on each of `ids`, or cleared where `value` is `undefined`, dropping what ends up empty. */
function withField<T extends object>(lines: Record<string, T> | undefined, ids: readonly string[], field: keyof T, value: unknown) {
  const next: Record<string, T> = { ...lines }
  for (const id of ids) {
    const { [field]: _previous, ...rest } = (next[id] ?? {}) as T
    const line = (value === undefined ? rest : { ...rest, [field]: value }) as T
    if (Object.keys(line).length) next[id] = line
    else delete next[id]
  }
  return Object.keys(next).length ? next : undefined
}

const withLines = <K extends 'units' | 'weapons'>(custom: CustomUnit, key: K, lines: CustomUnit[K]) => {
  const { [key]: _previous, ...rest } = custom
  return lines ? { ...rest, [key]: lines } : rest
}

/** A custom unit with one stat set on unit lines, or put back as printed where `value` is `undefined`. */
export const withUnitStat = <S extends UnitStat>(custom: CustomUnit, ids: readonly string[], stat: S, value: UnitStats[S] | undefined) =>
  withLines(custom, 'units', withField(custom.units, ids, stat, value))

export const withWeaponStat = <S extends WeaponStat>(custom: CustomUnit, id: string, stat: S, value: WeaponStats[S] | undefined) =>
  withLines(custom, 'weapons', withField(custom.weapons, [id], stat, value))

/** A weapon's abilities, or none of its own where they are the printed ones again, in whatever order. */
export function withWeaponKeywords(custom: CustomUnit, id: string, printed: readonly string[], keywords: string[]): CustomUnit {
  const key = (list: readonly string[]) => JSON.stringify(list.map(combatKeywordKey).toSorted())
  return withWeaponStat(custom, id, 'keywords', key(printed) === key(keywords) ? undefined : keywords)
}

/** The VS Data line a sheet's profile stands for: a unit line under `vs:<line>`, a bearer's under `vs:<line>|<held>`. */
export const unitLineOf = (profileId: string) => (profileId.startsWith('vs:') ? profileId.slice(3).split('|')[0]! : null)

/**
 * The lines `custom` changes that `available`, every line the datasheet prints, no longer has, as after a data update
 * retires one: they change nothing (`withCustomLines`). None where the sheet names no VS Data line to tell by.
 */
export function staleLines(custom: CustomUnit, available: { profiles: readonly { id: string }[] }) {
  const lines = available.profiles.flatMap((profile) => unitLineOf(profile.id) ?? [])
  if (!lines.length) return []
  const known = new Set([...lines, ...available.profiles.map((profile) => profile.id)])
  return [...Object.keys(custom.units ?? {}), ...Object.keys(custom.weapons ?? {})].filter((id) => !known.has(id))
}

/** `custom` without the changes it makes to `ids`. */
export function withoutLines(custom: CustomUnit, ids: readonly string[]): CustomUnit {
  const drop = <T>(lines: Record<string, T> | undefined) => {
    const kept = Object.entries(lines ?? {}).filter(([id]) => !ids.includes(id))
    return kept.length ? Object.fromEntries(kept) : undefined
  }
  return withLines(withLines(custom, 'units', drop(custom.units)), 'weapons', drop(custom.weapons))
}

// One empty customisation, so a pane customising a unit with none yet keeps reading the same one.
const NO_CUSTOM: CustomUnit = {}

/**
 * What the loadout pane does with a unit's customisation. While customise mode is on (`onChange`), it shows the controls,
 * starting from no customisation, and nothing is written until a figure changes. Outside the mode it marks a customised
 * unit's changed figures and offers nothing to change them, as its readers see it.
 */
export function paneCustomStats(custom: CustomUnit | undefined, onChange: ((custom: CustomUnit) => void) | undefined) {
  if (onChange) return { custom: custom ?? NO_CUSTOM, onChange }
  return custom && isCustomPick({ custom: { units: custom.units, weapons: custom.weapons } }) ? { custom } : undefined
}

/** The statline's stats and the invulnerable save beside it, each marked where a customisation changes it. */
const MARKED_UNIT_STATS: Partial<Record<DatasheetCharacteristicKind, UnitStat>> = {
  ...UNIT_STAT_OF,
  'invulnerable-save': 'invulnerable',
}

const MARKED_WEAPON_STATS: Partial<Record<DatasheetCharacteristicKind, WeaponStat>> = { ...WEAPON_STAT_OF, keywords: 'keywords' }

/** A weapon's abilities marked as changed from the printed ones, where the customisation adds or takes away any. */
function markedKeywords(value: Datasheet['profiles'][number]['values'][number], printed: string) {
  const held = new Set(splitWeaponKeywords(printed).map(combatKeywordKey))
  const own = splitWeaponKeywords(value.baseValue ?? value.value)
  if (held.size === own.length && own.every((keyword) => held.has(combatKeywordKey(keyword)))) return value
  return { ...value, baseValue: printed, modifiers: [CUSTOM_MODIFIER, ...(value.modifiers ?? [])] }
}

const kindsOf = <S extends string>(of: Partial<Record<DatasheetCharacteristicKind, S>>, stats: object | undefined) =>
  new Set(
    (Object.entries(of) as [DatasheetCharacteristicKind, S][]).flatMap(([kind, stat]) =>
      stats && (stats as Record<string, unknown>)[stat] !== undefined ? [kind] : [],
    ),
  )

/**
 * `sheet` with each figure `custom` changes marked as modified from the one `printed`, the sheet without the changes,
 * prints: so the pane reads as main's, with the changed figures shown as an Enhancement's are. What else modifies a
 * figure stays named after the customisation.
 */
export function markedCustomFigures<S extends Pick<Datasheet, 'profiles'>>(
  sheet: S,
  printed: Pick<Datasheet, 'profiles'>,
  custom: CustomUnit,
): S {
  if (!custom.units && !custom.weapons) return sheet
  const printedOf = new Map(printed.profiles.map((profile) => [profile.id, profile]))
  return {
    ...sheet,
    profiles: sheet.profiles.map((profile) => {
      const line = unitLineOf(profile.id)
      // The copy of a weapon an Enhancement improves changes with its printed line, as the customisation names it.
      const weapon = upgradedFrom(profile.id) ?? profile.id
      const changed = line ? kindsOf(MARKED_UNIT_STATS, custom.units?.[line]) : kindsOf(MARKED_WEAPON_STATS, custom.weapons?.[weapon])
      const base = printedOf.get(profile.id)
      if (!changed.size || !base) return profile
      const printedKeywords = base.values.find((each) => datasheetCharacteristicKindOf(each) === 'keywords')
      // One left with no abilities prints none, so the ones taken away stand as they were printed.
      const emptied =
        changed.has('keywords') && printedKeywords && !profile.values.some((each) => datasheetCharacteristicKindOf(each) === 'keywords')
      const values = emptied
        ? [...profile.values, { ...printedKeywords, value: '', baseValue: undefined, modifiers: undefined }]
        : profile.values
      return {
        ...profile,
        values: values.map((value) => {
          const kind = datasheetCharacteristicKindOf(value)
          const from = base.values.find((each) => datasheetCharacteristicKindOf(each) === kind)
          const printedValue = from && (from.baseValue ?? from.value)
          // A weapon given abilities prints none before them.
          if (kind === 'keywords') return changed.has(kind) ? markedKeywords(value, printedValue ?? '') : value
          // A unit can be given an invulnerable save its datasheet doesn't print, so the save is changed from none.
          const baseValue = kind === 'invulnerable-save' && (!printedValue || printedValue === '-') ? '—' : printedValue
          if (!changed.has(kind) || !baseValue) return value
          return { ...value, baseValue, modifiers: [CUSTOM_MODIFIER, ...(value.modifiers ?? [])] }
        }),
      }
    }),
  }
}
