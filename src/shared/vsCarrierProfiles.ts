import { combatEquipmentMatches, type CombatCarrier } from '../core/combatLoadout'
import type { Datasheet } from '../core/datasheet'
import type { CharacteristicChange, TextFacts, VsRecordFacts } from '../core/textFacts'
import { datasheetCharacteristicKind } from '../core/datasheetStructure'
import { normalizeCombatKeyword } from '../core/combatKeywords'
import { vsAbilityId, vsBearerLineId, vsHeldCopies } from '../core/vsDataBuild'
import { vsDataReleaseAtLeast } from '../core/vsDataConstruction'
import { changesByCopies } from '../core/vsDataRoster'
import { normalizedName } from '../core/name'
import { byId as profilesById, countBy } from '../core/collections'
import { weaponModesOf } from '../core/weaponModes'
import { plainQuotes } from '../core/text'
import { printedKeyword } from '../core/printedKeyword'
import { unitColumns, type VsProfilesIndex, type VsStatValues, vsUnitOf, vsWeaponValues, type WeaponLine } from './vsDataProfiles'
import { type GrantedCharacteristics, withGrantedCharacteristics } from './catalogue'
import { vsRecordFactsOf, type VsRosterData } from './vsDataLegality'

const LABELS = {
  range: 'Range',
  attacks: 'A',
  'ballistic-skill': 'BS',
  'weapon-skill': 'WS',
  strength: 'S',
  'armour-penetration': 'AP',
  damage: 'D',
  keywords: 'Keywords',
} as const satisfies Partial<Record<keyof VsStatValues, string>>

/**
 * Its skill is the one its phase uses, and combat reads its typed targets (`onlyAgainst`), which its
 * name also prints: "Melta Rifle - Hunter" prints as "Melta Rifle HUNTER:Monster/Vehicle".
 */
export const vsWeaponLineProfile = (line: WeaponLine, facts?: VsRecordFacts): Datasheet['profiles'][number] => ({
  id: line.id,
  name: line.onlyAgainst?.length
    ? `${line.name.replace(/\s+-\s+hunter$/i, '')} HUNTER:${line.onlyAgainst.map(printedKeyword).join('/')}`
    : line.name,
  type: line.melee ? 'Melee Weapons' : 'Ranged Weapons',
  ...(line.equipmentName ? { equipmentName: line.equipmentName } : {}),
  values: (Object.keys(LABELS) as (keyof typeof LABELS)[]).flatMap((kind) => {
    const value = line.values[kind]
    return value && kind !== (line.melee ? 'ballistic-skill' : 'weapon-skill')
      ? [{ name: LABELS[kind], value, ...(kind === 'keywords' && line.mechanics ? { mechanics: line.mechanics } : {}) }]
      : []
  }),
  ...(line.keywordRecords ? { keywordRecords: line.keywordRecords } : {}),
  ...(line.onlyAgainst ? { onlyAgainst: line.onlyAgainst } : {}),
  ...(line.unrestrictedTargets ? { unrestrictedTargets: true as const } : {}),
  ...(line.baseProfile && line.withAbilities ? { baseProfile: line.baseProfile, withAbilities: line.withAbilities } : {}),
  ...conversionOf(line, facts),
})

/** The distance and roll of the Conversion variant its keyword names, as that record types them. */
function conversionOf(line: Pick<WeaponLine, 'keywordRecords' | 'mechanics'>, facts: VsRecordFacts | undefined) {
  const typed = line.mechanics?.find((mechanic) => mechanic && 'mechanic' in mechanic && mechanic.mechanic === 'conversion')
  const variant = line.mechanics ? (typed && 'rule' in typed ? typed.rule : undefined) : line.keywordRecords?.CONVERSION
  const conversion = variant ? facts?.[`weapon-ability:${variant}`]?.conversion : undefined
  return conversion ? { conversion } : {}
}

export const vsGivenWeaponProfile = (id: string, { weapon, profile }: NonNullable<TextFacts['givenWeapon']>, glossary: readonly string[]) =>
  vsWeaponLineProfile({ keys: [], melee: profile.range === 'melee', values: vsWeaponValues(profile, glossary), id, name: weapon })

/** In the order VS Data prints them. */
function weaponLinesOf(index: VsProfilesIndex | undefined, catalogueId: string, entryId: string) {
  const unit = vsUnitOf(index, catalogueId, entryId)
  return (unit ? index?.lines[unit]?.weapons : undefined) ?? []
}

function firingLines(carriers: readonly CombatCarrier[], readable: readonly WeaponLine[], lines = readable): CombatCarrier[] {
  const links = new Set(lines.flatMap((line) => (line.wargear ? [line.wargear] : [])))
  return carriers.map((carrier) => ({
    ...carrier,
    weapons: carrier.weapons.map(({ profileIds: _replaced, ...weapon }) => {
      if (!weapon.wargear) return weapon
      const linked = weapon.wargear.some((id) => links.has(id))
      // Older profile indexes and some records lack a wargear link. Use their printed match
      // only where this kit has no linked lines. A linked but unreadable mode stays excluded.
      const profileIds = readable
        .filter((line) =>
          linked ? line.wargear && weapon.wargear!.includes(line.wargear) : !line.wargear && combatEquipmentMatches(weapon, line),
        )
        .map((line) => line.id)
      return { ...weapon, profileIds }
    }),
  }))
}

/**
 * Leaves out a line whose targets VS Data types a gap for, as the Indomitors' Hunter Melta Rifle's.
 * Each other current mode stands by its profile ID.
 */
export function vsDataFiring(
  index: VsProfilesIndex | undefined,
  catalogueId: string,
  entryId: string,
  carriers: readonly CombatCarrier[],
  facts?: VsRecordFacts,
): { weapons: Datasheet['profiles']; carriers: CombatCarrier[] } {
  const lines = weaponLinesOf(index, catalogueId, entryId)
  const readable = vsDataReleaseAtLeast(index?.release, 19) ? lines.filter((line) => !line.unknownTargets) : legacyReadableLines(lines)
  return { weapons: readable.map((line) => vsWeaponLineProfile(line, facts)), carriers: firingLines(carriers, readable, lines) }
}

/** An older index may only name a Hunter whose targets it lacks, or print an ambiguous pair of modes. */
function legacyReadableLines(lines: readonly WeaponLine[]) {
  const alike = (line: WeaponLine) =>
    JSON.stringify([
      line.wargear,
      line.melee,
      normalizedName(line.name),
      line.onlyAgainst?.toSorted() ?? [],
      line.baseProfile,
      line.withAbilities?.toSorted(),
    ])
  const named = countBy(lines, alike)
  return lines.filter(
    (line) =>
      !line.unknownTargets && (line.onlyAgainst || !/ - hunter$/i.test(line.name)) && (!line.wargear || named.get(alike(line)) === 1),
  )
}

/**
 * Listing a weapon asks for no mode, so it keeps the lines `vsDataFiring` leaves out, and says the
 * wargear each is a line of, which a battle's saved sheet has no use for; null where VS Data prints
 * no weapon lines for the unit.
 */
export function vsWeaponLines(
  index: VsProfilesIndex | undefined,
  catalogueId: string,
  entryId: string,
  carriers: readonly CombatCarrier[],
  facts?: VsRecordFacts,
): { weapons: Datasheet['profiles']; carriers: CombatCarrier[] } | null {
  const lines = weaponLinesOf(index, catalogueId, entryId)
  if (!lines.length) return null
  const weapons = lines.map((line) => ({ ...vsWeaponLineProfile(line, facts), ...(line.wargear ? { wargear: line.wargear } : {}) }))
  return { weapons, carriers: firingLines(carriers, lines) }
}

/** Field the same profiles on the roster card and on its carriers. The reference keeps all printed lines. */
export function fieldedWeaponModes(
  weapons: readonly Datasheet['profiles'][number][],
  carriers: CombatCarrier[],
  held: ReadonlySet<string>,
  legacyAvailable?: (profile: Datasheet['profiles'][number]) => boolean,
): CombatCarrier[] {
  const hasVariants = weapons.some((profile) => profile.baseProfile)
  if (!hasVariants && !legacyAvailable) return carriers

  const modes = weaponModesOf(weapons, held)
  const profiles = profilesById(weapons)
  return carriers.map((carrier) => ({
    ...carrier,
    weapons: carrier.weapons.map((weapon) => {
      const ids = weapon.profileIds
      if (!ids) return weapon
      const profileIds = modes(ids, (id) => {
        const profile = profiles.get(id)
        return !profile || legacyAvailable?.(profile) !== false
      })
      return { ...weapon, profileIds }
    }),
  }))
}

/**
 * A bearer stands on the line printed for its piece, which holds the change the simulator then
 * reads; a model no line is named for stands on a line split from one several models share, by the
 * copies it carries, else on the line split from.
 */
export function vsCarriersOnBearerLines(
  carriers: readonly CombatCarrier[],
  profiles: readonly Datasheet['profiles'][number][],
): CombatCarrier[] {
  const lines = profiles.filter((profile) => profile.type === 'Unit')
  const byId = new Set(lines.map((line) => line.id))
  // Whether or not the sheet still prints the line it extends (`vsBearerLineId`).
  const splitFrom = (line: Datasheet['profiles'][number]) => {
    const at = line.id.indexOf(`|${vsAbilityId('')}`)
    return at > 0 ? line.id.slice(0, at) : undefined
  }
  const bases = [...new Set(lines.flatMap((line) => splitFrom(line) ?? []))]
  return carriers.map((carrier) => {
    if (carrier.modelProfileIds) return carrier
    const borne = Object.entries(carrier.abilities ?? {}).flatMap(([ability, count]) =>
      count > 0 ? [vsHeldCopies(ability, carrier.copies?.[ability])] : [],
    )
    const own = lines.filter((line) => normalizeCombatKeyword(line.name) === normalizeCombatKeyword(carrier.name))
    const bearer = lines.find((line) => own.some((model) => borne.some((ability) => line.id === vsBearerLineId(model.id, ability))))
    if (bearer) return { ...carrier, modelProfileIds: [bearer.id] }
    if (own.length || bases.length !== 1) return carrier
    const from = bases[0]!
    const unsplit = byId.has(from) ? from : undefined
    // With the line split from gone, a carrier no line is named for may be a model of another line,
    // so it stands on the split lines only where they are all the sheet prints; else
    // `vsOnlyCarriers` places it by model.
    if (!unsplit && !lines.every((line) => line.id.startsWith(`${from}|`))) return carrier
    const base = vsSplitLineOf(from, borne, [...byId], unsplit)
    return base ? { ...carrier, modelProfileIds: [base] } : carrier
  })
}

/**
 * A sheet whose every model bears a piece no longer prints the line itself, so a carrier its build
 * holds none on takes the first line split from it, the fewest copies: `vsBuiltUnit` can stack a
 * second Shield Drone on another Shas'ui though the sheet counts each with one.
 */
export function vsSplitLineOf(lineId: string, held: readonly string[], ids: readonly string[], unsplit?: string) {
  const split = ids.filter((id) => id.startsWith(`${lineId}|`))
  return split.find((id) => held.some((ability) => id === vsBearerLineId(lineId, ability))) ?? unsplit ?? split[0]
}

/**
 * The builder's loadout places a VS pick's carriers before the sheet splits its lines
 * (`withVsShownCharacteristics`).
 */
export function vsCarriersOnShownLines(carriers: readonly CombatCarrier[], profiles: readonly Datasheet['profiles'][number][]) {
  const ids = profiles.filter((profile) => profile.type === 'Unit').map((profile) => profile.id)
  const shown = new Set(ids)
  return carriers.map((carrier) => {
    const [at, ...more] = carrier.modelProfileIds ?? []
    if (at === undefined || more.length || shown.has(at)) return carrier
    const held = Object.entries(carrier.abilities ?? {}).flatMap(([ability, count]) =>
      count > 0 ? [vsHeldCopies(ability, carrier.copies?.[ability])] : [],
    )
    const line = vsSplitLineOf(at, held, ids)
    return line ? { ...carrier, modelProfileIds: [line] } : carrier
  })
}

/** `source` is the name a line credits the changes to. */
export type VsCharacteristicGrant = { source: string; record?: string; changes: readonly CharacteristicChange[] }

export const vsCharacteristicGrants =
  (loaded: { vsRoster?: VsRosterData }) =>
  (ability: string): VsCharacteristicGrant | undefined => {
    const rule = ability.startsWith('vs:') ? ability.slice('vs:'.length) : ability
    const changes = vsRecordFactsOf(loaded, `ability:${rule}`)?.characteristics
    return changes?.length ? { source: loaded.vsRoster?.abilities?.names[rule] ?? rule, record: `ability:${rule}`, changes } : undefined
  }

/**
 * Placed by VS Data model ID, or on the one line a single-line unit prints; null where a model
 * stands on no line, or a save holds only against some attacks or under a condition, which leave
 * the unit to the catalogue's lines.
 */
export function vsDefenderLines(
  index: VsProfilesIndex | undefined,
  catalogueId: string,
  entryId: string,
  carriers: readonly CombatCarrier[],
  grants: (ability: string) => VsCharacteristicGrant | undefined = () => undefined,
): { profiles: Datasheet['profiles']; carriers: CombatCarrier[] } | null {
  const unit = vsUnitOf(index, catalogueId, entryId)
  const lines = unit ? index?.lines[unit]?.unit : undefined
  if (!lines?.length || lines.some((line) => line.saves.some((save) => save.against || save.conditional))) return null
  const lineOf = (model: string | undefined) =>
    lines.length === 1 && !lines[0]!.modelIds ? lines[0] : lines.find((line) => model !== undefined && line.modelIds?.includes(model))
  const placed = carriers.map((carrier) => (carrier.unitWide ? { carrier } : { carrier, line: lineOf(carrier.model) }))
  if (placed.some((entry) => !entry.carrier.unitWide && !entry.line)) return null
  const heldBy = (carrier: CombatCarrier) =>
    Object.entries(carrier.abilities ?? {}).flatMap(([ability, count]) => {
      const grant = count > 0 ? grants(ability) : undefined
      return grant ? [{ ability, ...grant }] : []
    })
  const held = [...new Map(carriers.flatMap(heldBy).map((grant) => [grant.ability, grant])).values()]
  const lineId = (line: (typeof lines)[number]) => `vs:${line.id}`
  // `bearing` holds the copies of each change its bearers carry, which is made that many times.
  const granted = (line: (typeof lines)[number], bearing: ReadonlyMap<string, number> = new Map()) => {
    const save = Math.min(...line.saves.map((candidate) => candidate.roll))
    const values = [...unitColumns(line.values, save)]
    const granting: GrantedCharacteristics[] = held.map((grant) => ({
      source: grant.source,
      record: grant.record,
      changes: changesByCopies(grant.changes, bearing.get(grant.ability)),
      bearers: bearing.has(grant.ability) ? [line.name] : [],
      someBearers: [],
      ability: grant.ability,
      piece: grant.source,
    }))
    return withGrantedCharacteristics(values, granting, line.name)
  }
  const profiles = new Map(lines.map((line) => [lineId(line), { id: lineId(line), name: line.name, type: 'Unit', values: granted(line) }]))
  const standing = placed.map(({ carrier, line }) => {
    if (!line) return carrier
    const borne = heldBy(carrier).filter((grant) => grant.changes.some((change) => change.bearerOnly))
    if (!borne.length) return { ...carrier, defenceProfileIds: [lineId(line)] }
    // Bearers of more copies of a piece stand on a line of their own, as a Shas'ui with two Shield
    // Drones.
    const copies = (grant: (typeof borne)[number]) => carrier.copies?.[grant.ability] ?? 1
    const id = borne.reduce((at, grant) => vsBearerLineId(at, vsHeldCopies(grant.ability, copies(grant))), lineId(line))
    if (!profiles.has(id))
      profiles.set(id, {
        id,
        name: `${line.name} (${borne.map((grant) => (copies(grant) > 1 ? `${copies(grant)}× ${grant.source}` : grant.source)).join(', ')})`,
        type: 'Unit',
        values: granted(line, new Map(borne.map((grant) => [grant.ability, copies(grant)]))),
      })
    return { ...carrier, defenceProfileIds: [id] }
  })
  return { profiles: [...profiles.values()], carriers: standing }
}

/** As `combatTarget` reads. */
const DEFENCE_KINDS = new Set(['toughness', 'save', 'wounds', 'invulnerable-save'])

/**
 * The sheet's own lines stay, and defend instead where they print a change the roster credits to
 * one of `DEFENCE_KINDS`, as wargear's Wounds or a granted save, which VS Data's lines print none
 * of.
 */
export function onVsLines(
  index: VsProfilesIndex | undefined,
  catalogueId: string,
  entryId: string,
  fielded: { sheet: Datasheet; carriers: CombatCarrier[] },
  grants: (ability: string) => VsCharacteristicGrant | undefined = () => undefined,
) {
  const units = fielded.sheet.profiles.filter((profile) => profile.type === 'Unit')
  const defends = (name: string) => DEFENCE_KINDS.has(datasheetCharacteristicKind(name))
  const credit = (source: string) => plainQuotes(source).toLowerCase()
  // A change VS Data's own grants make is made again on its lines; any other credit is the
  // roster's, which they lack.
  const held = fielded.carriers.flatMap((carrier) =>
    Object.entries(carrier.abilities ?? {}).flatMap(([ability, count]) => {
      const grant = count > 0 ? grants(ability) : undefined
      return grant ? [grant] : []
    }),
  )
  const records = new Set(held.map((grant) => grant.record))
  const names = new Set(held.map((grant) => credit(grant.source)))
  const unread = ({ modifierRecords, modifiers }: Datasheet['profiles'][number]['values'][number]) =>
    modifierRecords ? modifierRecords.some((record) => !records.has(record)) : modifiers?.some((source) => !names.has(credit(source)))
  if (units.some((profile) => profile.values.some((value) => defends(value.name) && unread(value)))) return fielded
  const defending = vsDefenderLines(index, catalogueId, entryId, fielded.carriers, grants)
  if (!defending) return fielded
  return { sheet: { ...fielded.sheet, defence: defending.profiles }, carriers: defending.carriers }
}
