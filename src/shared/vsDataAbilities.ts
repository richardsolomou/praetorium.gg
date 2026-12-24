import type { RuleSummary } from '../contracts/rules'
import { unitAbilitySlug } from '../core/summaryMarkdown'
import type { VsDataUnits } from './vsData'
import { type VsDataUnitIndex, vsDataPartOf } from './vsDataParts'

/** A release's units with each ability as a summary, as datasheets show them, or as anything else found the same way, such as its id. */
type UnitsOf<T> = Omit<VsDataUnitIndex, 'abilities'> & { abilities: Record<string, T> }

/** `unitAbilitySlug` without each word's trailing "s", as a datasheet's "Bomb Squig" is VS Data's "Bomb Squigs". */
export const abilityKey = (name: string) => unitAbilitySlug(name).replaceAll(/(?<=[a-z0-9]{2}[a-rt-z0-9])s(?=-|$)/g, '')

/**
 * `units` as the book `catalogueId` reads them: a datasheet its book's own `<book>/<datasheet>` key names another unit
 * for, as a chaos book's Library Titan is a Chaos Titan, is that unit, as `inBook` reads the frozen units map.
 */
export function unitsInBook<T extends { units: Record<string, unknown> }>(units: T, catalogueId: string): T {
  const book = `${catalogueId.slice(catalogueId.indexOf('~') + 1)}/`
  const own = Object.entries(units.units).filter(([key]) => key.startsWith(book))
  return own.length
    ? { ...units, units: { ...units.units, ...Object.fromEntries(own.map(([key, unit]) => [key.slice(book.length), unit])) } }
    : units
}

/** An `@` owner as VS Data names it: a faction, or a faction's detachment, by the faction's VS Data id. */
function vsDataOwner(units: Pick<VsDataUnits, 'factions'> | null, subject: string) {
  const [faction = '', ...rest] = subject.slice(1).split('.')
  return [units?.factions?.[faction] ?? faction, ...rest].join('.')
}

/** Whose records a datasheet entry (or `@` and the VS Data owner) holds: its VS Data unit's, or the faction's or detachment's. */
const ownerOf = (units: UnitsOf<unknown> | null, subject: string) =>
  subject.startsWith('@') ? vsDataOwner(units, subject) : units?.units[subject]?.id

/**
 * The ability a BSData rule or profile is on `subject`: its own entry there where a profile several carry differs, else
 * VS Data's alias, or its owner's own record of that rule where the alias names another's, as a chaos book's Titan reads
 * its Chaos Titan's Titanic Fire Support where the shared profile's alias names the Imperial Titan's. An id no alias
 * names may be a VS Data record's own, as a detachment upgrade's alert keys it.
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
 * The parts (`vsDataPart`) a rule of `subject` is found in: its owner's, and the one its BSData id's alias names, as a
 * chapter's datasheet holds the Space Marines' abilities. `units` may be the index alone.
 */
export function abilityParts(units: UnitsOf<unknown>, subject: string, id?: string): string[] {
  const alias = id && (units.aliases[`${subject}/${id}`] ?? (units.aliases[id] || id))
  // An id no alias names is a VS Data record's own only where it reads as one, never a BSData id.
  const owners = [ownerOf(units, subject), alias?.includes('.') ? alias : undefined]
  return [...new Set(owners.flatMap((owner) => (owner ? [vsDataPartOf(owner)] : [])))]
}

/**
 * An ability's summary for the datasheet entry (or `@` and the VS Data owner) it is printed on: the record its BSData id
 * is, else its owner's own record of that name, as a unit's Transport is `<unit>.transport`.
 */
export function abilitySummaryIn<T = RuleSummary>(units: UnitsOf<T>, subject: string, name: string, id?: string): T | null {
  const owner = ownerOf(units, subject)
  return aliased(units, subject, id) ?? (owner ? units.abilities[`${owner}.${unitAbilitySlug(name)}`] : undefined) ?? null
}

/**
 * A datasheet ability's summary: the record its BSData id is, else its owner's or its owner's faction's own record of its
 * exact `name`, as a detachment's Enhancement or an army rule.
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
