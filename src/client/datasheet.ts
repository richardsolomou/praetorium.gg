import { combatKeywordKey } from '../core/combatKeywords'
import { CUSTOM_MODIFIER } from '../core/customUnits'
import { printedWeaponName, sameWargear, wargearBaseName } from '../core/wargearNames'
import { splitWeaponKeywords as splitKeywords } from '../core/ruleReference'
import { datasheetCharacteristicKindOf, datasheetProfileKindOf, weaponShaped } from '../core/datasheetStructure'
import type { Datasheet } from '../contracts/catalogue'
import { normalizedName, normalizedNameVariants } from '../core/name'
import { showsOptionalDatasheet, type DatasheetSource } from './datasheetSources'
import { groupBy } from '../core/collections'
import { listedEntryId, type ListedEntries } from '../core/listedUnits'
import { upgradedFrom } from '../core/upgradedWeapon'
import { carrierModelProfiles, type CombatCarrier } from '../core/combatLoadout'

type AbilityKind = Datasheet['abilities'][number]['kind']

/**
 * The unit line a unit's summary shows: the one most of its models hold (`carrierModelProfiles`), so a bearer's line
 * printed first never stands for the rest; among lines held alike, without carriers, or when some carrier's models stand
 * on no single line, the one named like the datasheet, else the first.
 */
export function primaryUnitProfile(sheet: Pick<Datasheet, 'name' | 'profiles'>, carriers: readonly CombatCarrier[] = []) {
  const profiles = sheet.profiles.filter((profile) => datasheetProfileKindOf(profile) === 'unit')
  const held = profiles.map(() => 0)
  // A carrier whose models stand on no line, or on several, leaves the count short, as the simulator refuses it.
  let counted = true
  for (const carrier of carriers) {
    if (carrier.unitWide) continue
    const lines = carrierModelProfiles(carrier, profiles)
    if (lines.length === 1) held[lines[0]!]! += carrier.models
    else if (carrier.models) counted = false
  }
  const most = counted ? Math.max(0, ...held) : 0
  const candidates = most ? profiles.filter((_, at) => held[at] === most) : profiles
  for (const name of normalizedNameVariants(sheet.name)) {
    const profile = candidates.find((candidate) => normalizedName(candidate.name) === name)
    if (profile) return profile
  }
  return candidates[0]
}

export const abilitySections = {
  core: 'Core abilities',
  faction: 'Faction abilities',
  datasheet: 'Datasheet abilities',
  rule: 'Rules',
  upgrade: 'Unit upgrades',
  wargear: 'Wargear abilities',
} satisfies Record<AbilityKind, string>

/** The section an ability shows in: its kind's, but a granted faction ability's (`factionAbility`) is the faction abilities'. */
export const abilitySectionOf = (ability: Pick<Datasheet['abilities'][number], 'kind' | 'factionAbility'>): AbilityKind =>
  ability.factionAbility ? 'faction' : ability.kind

/**
 * A sheet's picks: each ability that has the player pick from others (`offers`), with those the sheet holds in printed
 * order, and `always`, the abilities that are neither. A sheet holding none of an ability's options keeps it as any other.
 */
export function abilityPicks<T extends { vsDataId?: string; offers?: readonly string[] }>(abilities: readonly T[]) {
  const held = new Map(abilities.flatMap((ability) => (ability.vsDataId ? [[ability.vsDataId, ability] as const] : [])))
  const picks = abilities.flatMap((ability) => {
    const options = (ability.offers ?? []).flatMap((id) => held.get(id) ?? [])
    return options.length ? [{ ability, options }] : []
  })
  const picked = new Set(picks.flatMap(({ ability, options }) => [ability, ...options]))
  return { picks, always: abilities.filter((ability) => !picked.has(ability)) }
}

type Profile = Datasheet['profiles'][number]
type ProfileTableColumn = { key: string; characteristic: Profile['values'][number] }

const profileCharacteristicKey = (characteristic: Profile['values'][number]) => {
  const kind = datasheetCharacteristicKindOf(characteristic)
  return kind === 'other' ? `other:${characteristic.name}` : kind
}

export function profileTableColumns(profiles: readonly Profile[]): ProfileTableColumn[] {
  const columns = new Map<string, Profile['values'][number]>()
  for (const profile of profiles) {
    for (const characteristic of profile.values) {
      const key = profileCharacteristicKey(characteristic)
      if (!columns.has(key)) columns.set(key, characteristic)
    }
  }
  return [...columns].map(([key, characteristic]) => ({ key, characteristic }))
}

export function profileTableValue(profile: Profile, column: ProfileTableColumn) {
  return profile.values.find((characteristic) => profileCharacteristicKey(characteristic) === column.key)
}

export function ruleProfileSections(profiles: readonly Profile[]) {
  const sections = groupBy(
    profiles.filter((profile) => ['rule', 'other'].includes(datasheetProfileKindOf(profile))),
    (profile) => profile.type,
  )
  return [...sections].map(([title, sectionProfiles]) => ({ title, profiles: sectionProfiles }))
}

/** A profile printed as a weapon line under its own type, such as a C'tan power. */
export const weaponShapedProfile = (profile: Profile) => weaponShaped(profile.values.map(datasheetCharacteristicKindOf))

/**
 * The keywords something in the list put on a weapon: the ones the printed profile
 * does not have.
 *
 * A modifier appends to the characteristic rather than announcing what it added, so
 * the difference between what is printed and what is shown is the only statement of
 * which keyword is new. Named rather than counted, because a detachment may add one
 * keyword to a weapon that already lists three.
 */
export function addedKeywords(keywords: { value: string; baseValue?: string }): string[] {
  if (keywords.baseValue === undefined) return []
  const printed = new Set(splitKeywords(keywords.baseValue))
  return splitKeywords(keywords.value).filter((keyword) => !printed.has(keyword))
}

/** The abilities a weapon's datasheet prints that its player's customisation took away. */
export function removedKeywords(keywords: { value: string; baseValue?: string; modifiers?: readonly string[] }): string[] {
  if (keywords.baseValue === undefined || !keywords.modifiers?.includes(CUSTOM_MODIFIER)) return []
  const kept = new Set(splitKeywords(keywords.value).map(combatKeywordKey))
  return splitKeywords(keywords.baseValue).filter((keyword) => !kept.has(combatKeywordKey(keyword)))
}

export { splitKeywords }

type Ability = { name: string; kind: string }
type Attachment = { kind?: string }

const attachmentRole = (ability: Ability) => ability.name.trim().toLocaleLowerCase()

export function referenceAbilities<T extends Ability>(abilities: readonly T[], attachments: readonly Attachment[]): T[] {
  const roles = new Set(attachments.map(({ kind }) => kind))
  return abilities.filter((ability) => !roles.has(attachmentRole(ability)) || !['datasheet', 'rule'].includes(ability.kind))
}

/**
 * Whether the card prints a transport rule. A sheet says so in `transportRule`, as its `transport` states VS Data's
 * capacity instead; a sheet an older server sent holds the printed rule itself in `transport`.
 */
export const printsTransportRule = (sheet: Pick<Datasheet, 'transport'> & { transportRule?: boolean }) =>
  sheet.transportRule ?? Boolean(sheet.transport)

/** Whether the sheet states its printed transport rule apart, as no TRANSPORT ability among its abilities already shows it. */
export const separateTransportRule = (sheet: Pick<Datasheet, 'transport' | 'transportRule' | 'abilities'>) =>
  !sheet.abilities.some((ability) => ability.name.toUpperCase() === 'TRANSPORT') && printsTransportRule(sheet)

type AttachmentSheet = Pick<Datasheet, 'attachments' | 'leadsBeside' | 'leaders' | 'supporters'>

const orList = (items: readonly string[]) => new Intl.ListFormat('en-GB', { type: 'disjunction' }).format(items)

/** The Leader rule's note that a unit joins these bodyguards even with one other Leader attached, never two of itself. */
export const leadsBesideNotes = (sheet: Pick<Datasheet, 'leadsBeside'>) =>
  (sheet.leadsBeside ?? []).map(({ hosts, beside }) =>
    beside?.length
      ? `Can join ${orList(hosts)} even if one other Leader is attached, if that Leader is ${orList(beside)}.`
      : `Can join ${orList(hosts)} even if one other Leader is attached, but not two of the same Leader.`,
  )

/** Who a datasheet joins and who joins it, a unit its book names by several entry IDs once, by the one its lists show it by (`listedAs`). */
export function attachmentGroups(sheet: AttachmentSheet, hiddenSources?: ReadonlySet<DatasheetSource>, listedAs?: ListedEntries) {
  const once = (relationships: Datasheet['attachments']) => {
    const named = new Set(relationships.map(({ entryId }) => entryId))
    return relationships.filter(({ entryId }) => {
      if (!entryId) return true
      const listed = listedEntryId(entryId, listedAs)
      return listed === entryId || !named.has(listed)
    })
  }
  const groups: { title: string; relationships: Datasheet['attachments']; notes?: string[] }[] = [
    { title: 'Can lead', relationships: sheet.attachments.filter((entry) => entry.kind === 'leader'), notes: leadsBesideNotes(sheet) },
    { title: 'Can support', relationships: sheet.attachments.filter((entry) => entry.kind === 'support') },
    { title: 'Can be led by', relationships: sheet.leaders },
    { title: 'Can be supported by', relationships: sheet.supporters },
  ]
  return groups
    .map(({ title, relationships, notes }) => ({
      title,
      ...(notes?.length ? { notes } : {}),
      relationships: once(relationships).filter((relationship) => !hiddenSources || showsOptionalDatasheet(relationship, hiddenSources)),
    }))
    .filter(({ relationships }) => relationships.length)
}

export function weaponProfileGroups(weapons: readonly Profile[]) {
  const identified = new Set(
    weapons
      .filter((weapon) => weapon.equipmentName && sameWargear(weapon.equipmentName, weapon.name))
      .map((weapon) => `${weapon.type}/${wargearBaseName(weapon.equipmentName!)}`),
  )
  const groups = groupBy(weapons, (weapon) => {
    const owner = weapon.equipmentName ? wargearBaseName(weapon.equipmentName) : ''
    const base = owner && identified.has(`${weapon.type}/${owner}`) ? owner : wargearBaseName(weapon.name)
    return `${weapon.type}/${weapon.count ?? 1}/${owner}/${base}`
  })
  return [...groups.values()]
}

/** The weapon a group of profiles shares, as the catalogue spells it rather than the lowercased key it is matched by. */
export function weaponProfileGroupName(profiles: readonly Profile[]) {
  const first = profiles[0]!
  // An improved copy is named for its Enhancement, so the weapon in its brackets says which one that improves.
  if (upgradedFrom(first.id) !== undefined) return first.name
  const owner = first.equipmentName
  const source = owner && profiles.some((profile) => sameWargear(owner, profile.name)) ? owner : first.name
  // The base name only strips marks before it and a mode after it, so it is the start of the unmarked name.
  return source
    .trim()
    .replace(/^[^\p{L}\p{N}]+/u, '')
    .slice(0, wargearBaseName(source).length)
}

export function weaponProfileMode(profile: Profile, profiles: readonly Profile[] = [profile]) {
  const name = printedWeaponName(profile.name).replace(/^[^\p{L}\p{N}]+/u, '')
  const base = weaponProfileGroupName(profiles).toLocaleLowerCase()
  const rest = (name.toLocaleLowerCase().startsWith(base) ? name.slice(base.length) : name).trim().replace(/^[-–—]\s*/, '')
  // Only a mode wrapped whole in brackets loses them; an annotation such as "(Tempestor Prime)" keeps its closing one.
  const mode = (/^\(.*\)$/.test(rest) ? rest.slice(1, -1) : rest).trim() || profile.name
  return mode.replace(/^\p{Ll}/u, (letter) => letter.toLocaleUpperCase())
}
