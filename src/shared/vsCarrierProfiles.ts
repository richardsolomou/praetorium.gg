import type { CombatCarrier } from '../core/combatLoadout'
import type { Datasheet } from '../core/datasheet'
import type { CharacteristicChange, TextFacts } from '../core/textFacts'
import { datasheetCharacteristicKind } from '../core/datasheetStructure'
import { normalizeCombatKeyword } from '../core/combatKeywords'
import { vsAbilityId, vsBearerLineId, vsHeldCopies } from '../core/vsDataBuild'
import { changesByCopies } from '../core/vsDataRoster'
import { normalizedName } from '../core/name'
import { countBy } from '../core/collections'
import { plainQuotes } from '../core/text'
import { printedKeyword } from '../core/printedKeyword'
import { type VsProfilesIndex, type VsStatValues, vsUnitOf, vsWeaponValues, type WeaponLine } from './vsDataProfiles'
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
 * A VS Data weapon line as a datasheet prints it, its skill the one its phase uses, and the targets it is limited to named
 * as the datasheet names a Hunter profile's, which `hunterTargets` reads: VS Data's "Melta Rifle - Hunter" against MONSTER
 * and VEHICLE prints as "Melta Rifle HUNTER:Monster/Vehicle".
 */
export const vsWeaponLineProfile = (line: WeaponLine): Datasheet['profiles'][number] => ({
  id: line.id,
  name: line.onlyAgainst
    ? `${line.name.replace(/\s+-\s+hunter$/i, '')} HUNTER:${line.onlyAgainst.map(printedKeyword).join('/')}`
    : line.name,
  type: line.melee ? 'Melee Weapons' : 'Ranged Weapons',
  values: (Object.keys(LABELS) as (keyof typeof LABELS)[]).flatMap((kind) => {
    const value = line.values[kind]
    return value && kind !== (line.melee ? 'ballistic-skill' : 'weapon-skill') ? [{ name: LABELS[kind], value }] : []
  }),
  ...(line.keywordRecords ? { keywordRecords: line.keywordRecords } : {}),
})

/** The weapon a VS Data record gives a model (`givenWeapon`), as a datasheet prints it, under the profile ID `id`. */
export const vsGivenWeaponProfile = (id: string, { weapon, profile }: NonNullable<TextFacts['givenWeapon']>, glossary: readonly string[]) =>
  vsWeaponLineProfile({ keys: [], melee: profile.range === 'melee', values: vsWeaponValues(profile, glossary), id, name: weapon })

/** The weapon lines VS Data prints for a datasheet, in its order. */
function weaponLinesOf(index: VsProfilesIndex | undefined, catalogueId: string, entryId: string) {
  const unit = vsUnitOf(index, catalogueId, entryId)
  return (unit ? index?.lines[unit]?.weapons : undefined) ?? []
}

/** Carriers with each weapon firing the lines of the wargear it is, in the order of `lines`. */
const firingLines = (carriers: readonly CombatCarrier[], lines: readonly WeaponLine[]): CombatCarrier[] =>
  carriers.map((carrier) => ({
    ...carrier,
    weapons: carrier.weapons.map(({ profileIds: _replaced, ...weapon }) => {
      const profileIds = lines.filter((line) => line.wargear && weapon.wargear?.includes(line.wargear)).map((line) => line.id)
      return profileIds.length ? { ...weapon, profileIds } : weapon
    }),
  }))

/**
 * A VS pick's weapons as VS Data prints them, with each carried weapon firing the lines of the wargear it is. A line a
 * fight cannot read is left out: a Hunter mode VS Data gives no targets for, as the Indomitors' Melta Rifle's, and two of
 * one wargear's lines in a phase named alike and limited to the same targets, as a Deathwing chainfist's standard and
 * Hunter modes both named "Chainfist".
 */
export function vsDataFiring(
  index: VsProfilesIndex | undefined,
  catalogueId: string,
  entryId: string,
  carriers: readonly CombatCarrier[],
): { weapons: Datasheet['profiles']; carriers: CombatCarrier[] } {
  const lines = weaponLinesOf(index, catalogueId, entryId)
  const alike = (line: WeaponLine) =>
    JSON.stringify([line.wargear, line.melee, normalizedName(line.name), line.onlyAgainst?.toSorted() ?? []])
  const named = countBy(lines.map(alike))
  const readable = lines.filter(
    (line) => (line.onlyAgainst || !/ - hunter$/i.test(line.name)) && (!line.wargear || named.get(alike(line)) === 1),
  )
  return { weapons: readable.map(vsWeaponLineProfile), carriers: firingLines(carriers, readable) }
}

/**
 * A VS pick's weapons as the list builder shows them: every weapon line VS Data prints for the unit, in its order, and its
 * carriers with each weapon holding the lines of the wargear it is, which count it. Listing a weapon asks for no mode, so
 * it keeps the lines `vsDataFiring` leaves out. Null where VS Data prints no weapon lines for the unit.
 */
export function vsWeaponLines(
  index: VsProfilesIndex | undefined,
  catalogueId: string,
  entryId: string,
  carriers: readonly CombatCarrier[],
): { weapons: Datasheet['profiles']; carriers: CombatCarrier[] } | null {
  const lines = weaponLinesOf(index, catalogueId, entryId)
  return lines.length ? { weapons: lines.map(vsWeaponLineProfile), carriers: firingLines(carriers, lines) } : null
}

/**
 * VS Data's carriers, each holding an ability its datasheet prints a bearer line for standing on that line rather than on
 * its model's (`vsBearerLineId`). The line prints the change the ability makes, which the simulator then reads from it.
 *
 * A model no line is named for stands on a line the sheet splits from one several models share, as the Bullgryn's is
 * its Bone 'ead's too: on the line split off for a piece it bears, as many of it as it carries, else on the one line
 * split from, which it shares with whoever bears none. The sheet prints no such line where every model bears a piece
 * (`withVsShownCharacteristics`), as a Shas'ui with one Shield Drone beside a Shas'vre with two, so a model that bears
 * none of it there stands on the lines split from it (`vsSplitLineOf`).
 */
export function vsCarriersOnBearerLines(
  carriers: readonly CombatCarrier[],
  profiles: readonly Datasheet['profiles'][number][],
): CombatCarrier[] {
  const lines = profiles.filter((profile) => profile.type === 'Unit')
  const byId = new Set(lines.map((line) => line.id))
  // The line a bearer line splits from, by the ID it extends (`vsBearerLineId`), whether or not the sheet still prints it.
  const splitFrom = (line: Datasheet['profiles'][number]) => {
    const at = line.id.indexOf(`|${vsAbilityId('')}`)
    return at > 0 ? line.id.slice(0, at) : undefined
  }
  const bases = [...new Set(lines.flatMap((line) => splitFrom(line) ?? []))]
  return carriers.map((carrier) => {
    if (carrier.modelProfileIds) return carrier
    // Each ability held as the line split off for its bearers holds it, with the copies they carry (`vsHeldCopies`).
    const borne = Object.entries(carrier.abilities ?? {}).flatMap(([ability, count]) =>
      count > 0 ? [vsHeldCopies(ability, carrier.copies?.[ability])] : [],
    )
    const own = lines.filter((line) => normalizeCombatKeyword(line.name) === normalizeCombatKeyword(carrier.name))
    const bearer = lines.find((line) => own.some((model) => borne.some((ability) => line.id === vsBearerLineId(model.id, ability))))
    if (bearer) return { ...carrier, modelProfileIds: [bearer.id] }
    if (own.length || bases.length !== 1) return carrier
    const from = bases[0]!
    const unsplit = byId.has(from) ? from : undefined
    // With the line split from gone, a carrier no line is named for may be a model of another line the sheet prints, so it
    // stands on the lines split from it only where they are all the sheet prints; else `vsOnlyCarriers` places it by model.
    if (!unsplit && !lines.every((line) => line.id.startsWith(`${from}|`))) return carrier
    const base = vsSplitLineOf(from, borne, [...byId], unsplit)
    return base ? { ...carrier, modelProfileIds: [base] } : carrier
  })
}

/**
 * The line a carrier holding `held` (`vsHeldCopies`) stands on among those split from the line `lineId` (`vsBearerLineId`):
 * the one for what it holds, else `unsplit`. A sheet that no longer prints the line itself, since every model of it bears
 * some count of a piece (`withVsShownCharacteristics`), leaves the first line split from it, the fewest copies of that
 * piece, for a carrier its build holds none on: a Shas'ui whose Shield Drone `vsBuiltUnit` stacked on the other Shas'ui
 * once one swapped a weapon, though the sheet counts each with one.
 */
export function vsSplitLineOf(lineId: string, held: readonly string[], ids: readonly string[], unsplit?: string) {
  const split = ids.filter((id) => id.startsWith(`${lineId}|`))
  return split.find((id) => held.some((ability) => id === vsBearerLineId(lineId, ability))) ?? unsplit ?? split[0]
}

/**
 * Carriers standing on a line the shown sheet no longer prints (`withVsShownCharacteristics`), each moved to the line
 * split from it for what it holds (`vsSplitLineOf`), as the builder's loadout places a VS pick's on its lines before the
 * sheet splits them for a Shas'ui with one Shield Drone and a Shas'vre with two.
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

/** The characteristics a VS Data stat line prints, by the names a datasheet's Unit profile gives them. */
const UNIT_NAMES = { movement: 'M', toughness: 'T', save: 'Sv', wounds: 'W', leadership: 'LD', 'objective-control': 'OC' } as const

/** A VS Data ability's changes to its holders' characteristics, under the name a line credits them to. */
export type VsCharacteristicGrant = { source: string; changes: readonly CharacteristicChange[] }

/** VS Data's own changes to its holders' characteristics for an ability a VS pick's carriers hold (`vsAbilityId`). */
export const vsCharacteristicGrants =
  (loaded: { vsRoster?: VsRosterData }) =>
  (ability: string): VsCharacteristicGrant | undefined => {
    const rule = ability.startsWith('vs:') ? ability.slice('vs:'.length) : ability
    const changes = vsRecordFactsOf(loaded, `ability:${rule}`)?.characteristics
    return changes?.length ? { source: loaded.vsRoster?.abilities?.names[rule] ?? rule, changes } : undefined
  }

/**
 * A VS pick's models defending on VS Data's own stat lines, each placed by its VS Data model ID on the line naming it, or
 * on the one line a unit with a single line prints for every model, with the invulnerable save the line gives every
 * attack. A change VS Data's `grants` make for the whole unit reaches every line, and one only its bearers gain stands its
 * bearers on a line of their own (`vsBearerLineId`). Null where a model stands on no line, or a line's save holds only
 * against some attacks or under a condition, which leave the unit to the catalogue's lines and `withVsDataSaves`.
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
  // The line's values with every held change made for the unit, and those only its bearers gain where `bearing` holds them,
  // as many times as it gives the copies they carry.
  const granted = (line: (typeof lines)[number], bearing: ReadonlyMap<string, number> = new Map()) => {
    const save = Math.min(...line.saves.map((candidate) => candidate.roll))
    const values = [
      ...Object.entries(UNIT_NAMES).flatMap(([kind, name]) => {
        const value = line.values[kind as keyof typeof UNIT_NAMES]
        return value === undefined ? [] : [{ name, value }]
      }),
      ...(Number.isFinite(save) ? [{ name: 'InSv', value: `${save}+` }] : []),
    ]
    const granting: GrantedCharacteristics[] = held.map((grant) => ({
      source: grant.source,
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
    // Bearers of more copies of a piece stand on a line of their own, as a Shas'ui with two Shield Drones.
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

/** The characteristics a defender's line is read for (`combatTarget`). */
const DEFENCE_KINDS = new Set(['toughness', 'save', 'wounds', 'invulnerable-save'])

/**
 * A VS pick defending on VS Data's own stat lines (`vsDefenderLines`), its models placed on them by their VS Data IDs,
 * as its sheet's `defence`; the sheet's own lines stay the catalogue's. A sheet whose lines print a change the roster
 * credits to a characteristic a defender is read for, as wargear's Wounds or a granted save, defends on them instead,
 * since VS Data's lines print none of those yet.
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
  // A change VS Data's own grants make is made again on its lines; any other credit is the roster's, which they lack.
  const granted = new Set(
    fielded.carriers.flatMap((carrier) =>
      Object.entries(carrier.abilities ?? {}).flatMap(([ability, count]) => {
        const grant = count > 0 ? grants(ability) : undefined
        return grant ? [credit(grant.source)] : []
      }),
    ),
  )
  const unread = (modifiers: readonly string[] | undefined) => modifiers?.some((source) => !granted.has(credit(source)))
  if (units.some((profile) => profile.values.some((value) => defends(value.name) && unread(value.modifiers)))) return fielded
  const defending = vsDefenderLines(index, catalogueId, entryId, fielded.carriers, grants)
  if (!defending) return fielded
  return { sheet: { ...fielded.sheet, defence: defending.profiles }, carriers: defending.carriers }
}
