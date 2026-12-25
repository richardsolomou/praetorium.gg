import type { RuleSummary } from '../contracts/rules'
import { unitAbilitySlug } from '../core/summaryMarkdown'
import { bareBookId } from '../core/bareBookId'
import type { VsDataUnits } from './vsData'
import { type VsDataUnitIndex, vsDataPartOf } from './vsDataParts'

/** `T` is a summary, as datasheets show, or anything else found the same way, such as an ID. */
type UnitsOf<T> = Omit<VsDataUnitIndex, 'abilities'> & { abilities: Record<string, T> }

/**
 * `unitAbilitySlug` without each word's trailing "s", as a datasheet's "Bomb Squig" is VS Data's
 * "Bomb Squigs".
 */
export const abilityKey = (name: string) => unitAbilitySlug(name).replaceAll(/(?<=[a-z0-9]{2}[a-rt-z0-9])s(?=-|$)/g, '')

/**
 * A datasheet its book's own `<book>/<datasheet>` key names another unit for, as a chaos book's
 * Library Titan is a Chaos Titan, is that unit, as `inBook` reads the frozen units map.
 */
export function unitsInBook<T extends { units: Record<string, unknown> }>(units: T, catalogueId: string): T {
  const book = `${bareBookId(catalogueId)}/`
  const own = Object.entries(units.units).filter(([key]) => key.startsWith(book))
  return own.length
    ? { ...units, units: { ...units.units, ...Object.fromEntries(own.map(([key, unit]) => [key.slice(book.length), unit])) } }
    : units
}

/** `subject` is an `@` owner: a faction, or a faction's Detachment, by the faction's VS Data ID. */
function vsDataOwner(units: Pick<VsDataUnits, 'factions'> | null, subject: string) {
  const [faction = '', ...rest] = subject.slice(1).split('.')
  return [units?.factions?.[faction] ?? faction, ...rest].join('.')
}

/** A datasheet entry's VS Data unit, or an `@` owner's faction or Detachment. */
const ownerOf = (units: UnitsOf<unknown> | null, subject: string) =>
  subject.startsWith('@') ? vsDataOwner(units, subject) : units?.units[subject]?.id

/**
 * The subject's own entry for the ID, else VS Data's alias, or its owner's record of that rule
 * where the alias names another's, as a chaos book's Titan reads its Chaos Titan's Titanic Fire
 * Support; an ID no alias names may be a VS Data record's own, as a Detachment upgrade's alert keys
 * it.
 */
function aliased<T>(units: UnitsOf<T>, subject: string, id: string | undefined) {
  if (!id) return undefined
  const frozen = units.aliases[`${subject}/${id}`]
  if (frozen !== undefined) return units.abilities[frozen]
  const shared = units.aliases[id]
  if (!shared) return units.abilities[id]
  const owner = ownerOf(units, subject)
  const own =
    owner && !shared.startsWith(`${owner}.`) ? units.abilities[`${owner}.${shared.slice(shared.lastIndexOf('.') + 1)}`] : undefined
  return own ?? units.abilities[shared]
}

/**
 * The parts (`vsDataPart`) a rule of `subject` is found in: its owner's, and the one its ID's alias
 * names, as a chapter's datasheet holds the Space Marines' abilities; `units` may be the index
 * alone.
 */
export function abilityParts(units: UnitsOf<unknown>, subject: string, id?: string): string[] {
  const alias = id && (units.aliases[`${subject}/${id}`] ?? (units.aliases[id] || id))
  // An ID no alias names is a VS Data record's own only where it reads as one, never a BSData ID.
  const owners = [ownerOf(units, subject), alias?.includes('.') ? alias : undefined]
  return [...new Set(owners.flatMap((owner) => (owner ? [vsDataPartOf(owner)] : [])))]
}

/**
 * By the record its BSData ID is, else its owner's own record of that name, as a unit's Transport
 * is `<unit>.transport`.
 */
export function abilitySummaryIn<T = RuleSummary>(units: UnitsOf<T>, subject: string, name: string, id?: string): T | null {
  const owner = ownerOf(units, subject)
  return aliased(units, subject, id) ?? (owner ? units.abilities[`${owner}.${unitAbilitySlug(name)}`] : undefined) ?? null
}

/**
 * Falls back to its owner's or its owner's faction's record of its exact `name`, as a Detachment's
 * Enhancement or an army rule.
 */
export function datasheetAbilitySummary<T = RuleSummary>(
  units: UnitsOf<T> | null,
  subject: string,
  id: string | undefined,
  name?: string,
): T | null {
  if (!units) return null
  const own = aliased(units, subject, id)
  if (own) return own
  const owner = ownerOf(units, subject)
  if (!name || !owner) return null
  const rule = unitAbilitySlug(name)
  return units.abilities[`${owner}.${rule}`] ?? units.abilities[`${owner.split('.')[0]}.${rule}`] ?? null
}
