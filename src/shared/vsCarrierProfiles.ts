import type { CombatCarrier } from '../core/combatLoadout'
import type { Datasheet } from '../core/datasheet'
import type { CharacteristicChange, TextFacts } from '../core/textFacts'
import { datasheetCharacteristicKind } from '../core/datasheetStructure'
import { normalizeCombatKeyword } from '../core/combatKeywords'
import { vsAbilityId, vsBearerLineId, vsHeldCopies } from '../core/vsDataBuild'
import { changesByCopies } from '../core/vsDataRoster'
import { normalizedName, normalizedNameVariants } from '../core/name'
import { groupBy } from '../core/collections'
import { plainQuotes } from '../core/text'
import { splitWeaponKeywords } from '../core/ruleReference'
import { printedKeyword } from '../core/printedKeyword'
import { namesWeaponLine, type VsProfilesIndex, type VsStatValues, vsUnitOf, vsWeaponValues, type WeaponLine } from './vsDataProfiles'
import { vsSpelledKey, vsWeaponKey } from './wargearSpellings'
import { type GrantedCharacteristics, withGrantedCharacteristics } from './catalogue'
import { vsRecordFactsOf, type VsRosterData } from './vsDataLegality'
import { inBook } from './vsDataPoints'

/**
 * VS Data's carriers with each weapon naming the datasheet profiles it fires. A datasheet can print a weapon once for each
 * kind of model, so a weapon fires the profiles the catalogue's own carrier of its model fires under that name; else every
 * profile of its name, in VS Data's spelling; else those any catalogue carrier fires under it, as a Librarian's Force
 * Weapon is several profiles named otherwise.
 */
export function vsCarriersFiring(
  carriers: readonly CombatCarrier[],
  profiles: readonly Datasheet['profiles'][number][],
  catalogue: readonly CombatCarrier[],
): CombatCarrier[] {
  const vsKeys = new Set(carriers.flatMap((carrier) => carrier.weapons.map((weapon) => vsWeaponKey(weapon.name))))
  const spelled = (name: string) => vsSpelledKey(name, vsKeys)
  const holders = catalogue.map((carrier) => ({
    model: normalizedName(carrier.name),
    fired: carrier.weapons.flatMap((weapon) => (weapon.profileIds ? [{ key: spelled(weapon.name), ids: weapon.profileIds }] : [])),
  }))
  const fired = holders.flatMap((carrier) => carrier.fired)
  const claimed = new Set(carriers.flatMap((carrier) => normalizedNameVariants(carrier.name)))
  return carriers.map((carrier) => {
    // A model may be named in the singular by one source and the plural by the other, as Aggressor and Aggressors.
    const models = normalizedNameVariants(carrier.name)
    // Or otherwise outright, as BSData's "Voidscarred w/ pistol and sword" is VS Data's "Corsair Voidscarred": its weapons
    // then keep the order of the carrier no VS Data model is named for that holds the most of them.
    const keys = carrier.weapons.map((weapon) => vsWeaponKey(weapon.name))
    const shared = (entries: (typeof holders)[number]['fired']) => keys.filter((key) => entries.some((entry) => entry.key === key)).length
    const ownCarriers = holders.filter((candidate) => models.includes(candidate.model))
    // A model the catalogue names, even with no profiles to order by, keeps the datasheet's order rather than borrow one.
    const standIn = ownCarriers.length
      ? undefined
      : holders
          .filter((candidate) => !claimed.has(candidate.model) && shared(candidate.fired) > 0)
          .reduce<(typeof holders)[number] | undefined>(
            (best, candidate) => (best && shared(best.fired) >= shared(candidate.fired) ? best : candidate),
            undefined,
          )
    // A model fights with its first weapon unless the player picks another, so its weapons keep the order the catalogue's
    // carrier of that model holds them in, then the datasheet's.
    const own = ownCarriers.flatMap((candidate) => candidate.fired)
    // The stand-in is only a guess at the model, so it orders the weapons by name and gives them none of its profiles: two
    // models it is the best guess for may hold different copies of a weapon.
    const order = standIn ? standIn.fired : own
    const at = (weapon: CombatCarrier['weapons'][number]) => {
      const key = vsWeaponKey(weapon.name)
      const held = standIn
        ? order.findIndex((entry) => entry.key === key)
        : own.findIndex((entry) => entry.ids.some((id) => weapon.profileIds?.includes(id)))
      const printed = profiles.findIndex((profile) => weapon.profileIds?.includes(profile.id))
      return held >= 0 ? held : order.length + (printed < 0 ? profiles.length : printed)
    }
    return {
      ...carrier,
      weapons: carrier.weapons
        .map((weapon) => {
          if (weapon.profileIds) return weapon
          const key = vsWeaponKey(weapon.name)
          const named = [...new Set(profiles.filter((profile) => spelled(profile.name) === key).map((profile) => profile.id))]
          const profileIds =
            own.find((entry) => entry.key === key)?.ids ?? (named.length ? named : fired.find((entry) => entry.key === key)?.ids)
          return profileIds ? { ...weapon, profileIds } : weapon
        })
        .toSorted((left, right) => at(left) - at(right)),
    }
  })
}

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
const labelled = (kind: string): kind is keyof typeof LABELS => Object.hasOwn(LABELS, kind)

type Profile = Datasheet['profiles'][number]

// A characteristic no roll makes, as a Torrent weapon's skill, is printed `-` by some catalogue profiles and `N/A` by
// others, and keywords in any case and order.
const valueKey = (value: string) => (value.trim() === '-' ? 'n/a' : value.trim().toLowerCase())
const keywordsKey = (value: string) => JSON.stringify(splitWeaponKeywords(value.toLowerCase()).toSorted())
const characteristic = (profile: Profile, kind: keyof VsStatValues) =>
  profile.values.find((entry) => datasheetCharacteristicKind(entry.name) === kind)
const printsValues = (line: WeaponLine, profile: Profile) =>
  line.melee === (profile.type === 'Melee Weapons') &&
  profile.values.every(({ name, value, baseValue }) => {
    const kind = datasheetCharacteristicKind(name)
    const own = line.values[kind]
    const key = kind === 'keywords' ? keywordsKey : valueKey
    return !own || key(own) === key(baseValue ?? value)
  })
/** The catalogue profile a VS Data line stands for: the first naming it, else the first printing its values. */
const printedAs = (printed: readonly Profile[], line: WeaponLine) =>
  printed.find((profile) => namesWeaponLine(line, profile)) ?? printed.find((profile) => printsValues(line, profile))

/**
 * Datasheet profiles without those of a weapon printed under one name more than once, as a Sorcerous Champion's
 * Combi-bolter is with each option's values, that no VS Data line of the wargear its carriers hold prints the values of.
 * The unit's lines are read even where battles keep to the printed datasheet (`battleFromDatasheet`), since they only
 * choose among its profiles here. A weapon no line tells apart keeps every profile.
 */
export function vsLineProfiles(
  index: VsProfilesIndex | undefined,
  catalogueId: string,
  entryId: string,
  profiles: readonly Profile[],
  carriers: readonly CombatCarrier[],
) {
  const unit = inBook(index?.units, catalogueId, entryId)
  const held = new Set(carriers.flatMap((carrier) => carrier.weapons.flatMap((weapon) => weapon.wargear ?? [])))
  const lines = ((unit ? index?.lines[unit]?.weapons : undefined) ?? []).filter((line) => line.wargear && held.has(line.wargear))
  const named = groupBy(profiles, (profile) => `${profile.type}:${vsWeaponKey(profile.name)}`)
  const dropped = new Set(
    [...named.values()].flatMap((alike) => {
      if (alike.length < 2) return []
      const printed = alike.filter((profile) => lines.some((line) => namesWeaponLine(line, profile) && printsValues(line, profile)))
      // A line printing no keywords stands for a profile with none, which `printsValues` lets any keywords match: the
      // Living Ancestor's Autoch-pattern bolter without Pistol beside the one with it.
      const sameKeywords = (profile: Profile) => {
        const keywords = characteristic(profile, 'keywords')
        return lines.some(
          (line) =>
            namesWeaponLine(line, profile) &&
            keywordsKey(line.values.keywords ?? '') === keywordsKey(keywords?.baseValue ?? keywords?.value ?? ''),
        )
      }
      const exact = printed.filter(sameKeywords)
      const kept = exact.length ? exact : printed
      return kept.length ? alike.filter((profile) => !kept.includes(profile)) : []
    }),
  )
  return profiles.filter((profile) => !dropped.has(profile))
}

/**
 * A characteristic as VS Data prints it, changed as the catalogue changes it on the profile the line stands for: the
 * catalogue applies a unit's abilities to its weapons, as Corvus Blackstar's to Ignores Cover, where VS Data prints the
 * weapon alone. A value VS Data prints otherwise than the catalogue's base is VS Data's.
 */
function modified(kind: keyof VsStatValues, value: string, catalogue: Profile['values'][number] | undefined) {
  if (catalogue?.baseValue === undefined || catalogue.baseValue === catalogue.value) return { value }
  const sources = catalogue.modifiers ? { modifiers: catalogue.modifiers } : {}
  if (kind !== 'keywords')
    return valueKey(catalogue.baseValue) === valueKey(value) ? { value: catalogue.value, baseValue: value, ...sources } : { value }
  const held = (list: string) => new Set(splitWeaponKeywords(list).map((keyword) => keyword.toLowerCase()))
  const base = held(catalogue.baseValue)
  const own = held(value)
  const added = splitWeaponKeywords(catalogue.value).filter(
    (keyword) => !base.has(keyword.toLowerCase()) && !own.has(keyword.toLowerCase()),
  )
  return added.length ? { value: [value, ...added].filter(Boolean).join(', '), baseValue: value, ...sources } : { value }
}

/**
 * A VS Data weapon profile with the changes the catalogue makes to `catalogue`, the profile it stands for, as `profileOf`
 * makes them: a VS pick fighting on VS Data's lines alone takes them from the datasheet the catalogue prints of it.
 */
export function withCatalogueChanges(profile: Profile, catalogue: Profile): Profile {
  return {
    ...profile,
    values: profile.values.map((entry) => {
      const kind: string = datasheetCharacteristicKind(entry.name)
      if (!labelled(kind)) return entry
      return { name: entry.name, ...modified(kind, entry.baseValue ?? entry.value, characteristic(catalogue, kind)) }
    }),
  }
}

/**
 * A VS Data weapon profile as a datasheet prints one, its skill the one its phase uses, with the catalogue's changes, and
 * the targets it is limited to named as the datasheet names a Hunter profile's, which `hunterTargets` reads: VS Data's
 * "Melta Rifle - Hunter" against MONSTER and VEHICLE prints as "Melta Rifle HUNTER:Monster/Vehicle".
 */
const profileOf = (line: WeaponLine, catalogue: Profile | undefined): Profile => ({
  id: line.id,
  name: line.onlyAgainst
    ? `${line.name.replace(/\s+-\s+hunter$/i, '')} HUNTER:${line.onlyAgainst.map(printedKeyword).join('/')}`
    : line.name,
  type: line.melee ? 'Melee Weapons' : 'Ranged Weapons',
  values: (Object.keys(LABELS) as (keyof typeof LABELS)[]).flatMap((kind) => {
    // A weapon VS Data prints without keywords can still be given some.
    const value = line.values[kind] ?? (kind === 'keywords' ? '' : undefined)
    if (value === undefined || kind === (line.melee ? 'ballistic-skill' : 'weapon-skill')) return []
    const written = modified(kind, value, catalogue && characteristic(catalogue, kind))
    return written.value ? [{ name: LABELS[kind], ...written }] : []
  }),
  ...(line.keywordRecords ? { keywordRecords: line.keywordRecords } : {}),
})

/** A VS Data weapon line as a datasheet prints it (`profileOf`), with no catalogue profile beside it to change it. */
export const vsWeaponLineProfile = (line: WeaponLine): Profile => profileOf(line, undefined)

/** The weapon a VS Data record gives a model (`givenWeapon`), as a datasheet prints it, under the profile ID `id`. */
export const vsGivenWeaponProfile = (
  id: string,
  { weapon, profile }: NonNullable<TextFacts['givenWeapon']>,
  glossary: readonly string[],
): Profile =>
  profileOf({ keys: [], melee: profile.range === 'melee', values: vsWeaponValues(profile, glossary), id, name: weapon }, undefined)

/**
 * A VS pick's weapons as VS Data prints them, with each carried weapon firing the VS Data profiles of the wargear it is,
 * in the order `catalogueFiring` (`vsCarriersFiring`) keeps; null where VS Data prints no weapon profiles for the
 * datasheet, or a weapon the catalogue fires has none or one it cannot read, which leaves the unit to the catalogue's
 * profiles. A pick that fights on VS Data `alone`, with no catalogue profiles to leave it to, fires none it cannot read.
 */
export function vsDataFiring(
  index: VsProfilesIndex | undefined,
  catalogueId: string,
  entryId: string,
  catalogueFiring: readonly CombatCarrier[],
  catalogueProfiles: readonly Datasheet['profiles'][number][],
  alone = false,
): { weapons: Datasheet['profiles']; carriers: CombatCarrier[] } | null {
  const unit = vsUnitOf(index, catalogueId, entryId)
  const lines = unit ? index?.lines[unit]?.weapons : undefined
  if (!lines?.length) return null
  const byId = new Map(catalogueProfiles.map((profile) => [profile.id, profile]))
  // Weapons attack in the order the datasheet prints them, and a weapon fires its first mode unless the player picks
  // another, so both keep the catalogue's order of the profiles the lines stand for, then VS Data's.
  const inOrderOf = (printed: readonly Profile[], among: readonly WeaponLine[]) => {
    const at = (line: WeaponLine) => {
      const found = printed.indexOf(printedAs(printed, line)!)
      return found < 0 ? printed.length : found
    }
    return among.toSorted((left, right) => at(left) - at(right))
  }
  // A line stands for the profiles its own weapons fire in the catalogue before any other the datasheet prints.
  const standsFor = new Map<string, Profile[]>()
  const fires = (weapon: CombatCarrier['weapons'][number]) => {
    const printed = (weapon.profileIds ?? []).flatMap((id) => byId.get(id) ?? [])
    const own = lines.filter((line) => line.wargear && weapon.wargear?.includes(line.wargear))
    for (const line of own) {
      const found = printedAs(printed, line)
      if (found) standsFor.set(line.id, [...(standsFor.get(line.id) ?? []), found])
    }
    return inOrderOf(printed, own).map((line) => line.id)
  }
  const firing = catalogueFiring.map((carrier) => carrier.weapons.map(fires))
  // A Hunter mode VS Data names without the targets it is limited to is unreadable here.
  // Two of one wargear's profiles in a phase VS Data names alike, limited to the same targets, as a Deathwing chainfist's
  // standard and Hunter profiles both named "Chainfist", cannot be told apart either.
  const alike = (line: WeaponLine) =>
    JSON.stringify([line.wargear, line.melee, normalizedName(line.name), line.onlyAgainst?.toSorted() ?? []])
  const named = new Map<string, number>()
  for (const line of lines) named.set(alike(line), (named.get(alike(line)) ?? 0) + 1)
  const unreadable = new Set(
    lines
      .filter((line) => (/ - hunter$/i.test(line.name) && !line.onlyAgainst) || (line.wargear && named.get(alike(line))! > 1))
      .map((line) => line.id),
  )
  // A Hunter mode VS Data gives no targets for, as the Indomitors' Melta Rifle's, is left out rather than fired at all.
  if (alone) for (const weapons of firing) weapons.forEach((ids, step) => (weapons[step] = ids.filter((id) => !unreadable.has(id))))
  // Models the catalogue prints the weapon differently for, as a Stormboy's Slugga with Lethal Hits beside the Nob's
  // without, cannot share VS Data's one line, so the unit keeps the catalogue's profiles.
  const printing = (profile: Profile) => JSON.stringify(profile.values.map(({ name, value }) => [name, value]))
  const split = [...standsFor.values()].some((profiles) => new Set(profiles.map(printing)).size > 1)
  const unread =
    split ||
    catalogueFiring.some((carrier, at) =>
      carrier.weapons.some(
        (weapon, step) => (weapon.profileIds?.length && !firing[at]![step]!.length) || firing[at]![step]!.some((id) => unreadable.has(id)),
      ),
    )
  if (unread) return null
  const carriers = catalogueFiring.map((carrier, at) => ({
    ...carrier,
    weapons: carrier.weapons.map(({ profileIds: _catalogue, ...weapon }, step) => {
      const profileIds = firing[at]![step]!
      return profileIds.length ? { ...weapon, profileIds } : weapon
    }),
  }))
  return {
    weapons: inOrderOf(
      catalogueProfiles,
      lines.filter((line) => !alone || !unreadable.has(line.id)),
    ).map((line) => profileOf(line, standsFor.get(line.id)?.[0] ?? printedAs(catalogueProfiles, line))),
    carriers,
  }
}

/**
 * A VS pick's weapons as the list builder shows them where no catalogue profile stands beside VS Data's: every weapon
 * line VS Data prints for the unit, in its order, and its carriers with each weapon holding the lines of the wargear it
 * is, which count it. Unlike `vsDataFiring`, which fights with one mode and so leaves a unit with a weapon whose modes it
 * cannot tell apart to the catalogue's profiles, listing a weapon asks for no mode, so each weapon holds every line of
 * its wargear and no other weapon is lost. Null where VS Data prints no weapon lines for the unit.
 */
export function vsWeaponLines(
  index: VsProfilesIndex | undefined,
  catalogueId: string,
  entryId: string,
  carriers: readonly CombatCarrier[],
): { weapons: Datasheet['profiles']; carriers: CombatCarrier[] } | null {
  const unit = vsUnitOf(index, catalogueId, entryId)
  const lines = unit ? index?.lines[unit]?.weapons : undefined
  if (!lines?.length) return null
  return {
    weapons: lines.map(vsWeaponLineProfile),
    carriers: carriers.map((carrier) => ({
      ...carrier,
      weapons: carrier.weapons.map(({ profileIds: _catalogue, ...weapon }) => {
        const profileIds = lines.filter((line) => line.wargear && weapon.wargear?.includes(line.wargear)).map((line) => line.id)
        return profileIds.length ? { ...weapon, profileIds } : weapon
      }),
    })),
  }
}

/**
 * VS Data's carriers, each holding an ability its datasheet prints a bearer line for standing on that line rather than on
 * its model's: the one the sheet adds (`vsBearerLineId`), else the catalogue's own for the piece that brings it
 * (`vsPrintedBearerLines`). The line prints the change the ability makes, which the simulator then reads from it.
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
  printed: ReadonlyMap<string, ReadonlySet<string>>,
) {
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
    const held = Object.entries(carrier.abilities ?? {}).flatMap(([ability, count]) => (count > 0 ? [ability] : []))
    // Each held as the line split off for its bearers holds it, with the copies they carry (`vsHeldCopies`).
    const borne = held.map((ability) => vsHeldCopies(ability, carrier.copies?.[ability]))
    const own = lines.filter((line) => normalizeCombatKeyword(line.name) === normalizeCombatKeyword(carrier.name))
    const added = lines.find((line) => own.some((model) => borne.some((ability) => line.id === vsBearerLineId(model.id, ability))))
    const bearer = added ?? lines.find((line) => held.some((ability) => printed.get(ability)?.has(line.id)))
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

/**
 * A VS pick's sheet recording the catalogue's own lines for the bearers of its pieces (`vsPrintedBearerLines`) as its
 * `bearerLines`, so the simulator knows by ID which lines already print what each piece's ability changes.
 */
export const withBearerLines = <Sheet extends Datasheet>(sheet: Sheet, printed: ReadonlyMap<string, ReadonlySet<string>>): Sheet =>
  printed.size ? { ...sheet, bearerLines: Object.fromEntries([...printed].map(([ability, lines]) => [ability, [...lines]])) } : sheet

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
      displacedBy: [],
    }))
    return withGrantedCharacteristics(values, granting, line.name, '')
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
