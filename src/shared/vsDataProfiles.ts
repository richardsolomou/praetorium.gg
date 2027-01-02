import type { DatasheetCharacteristicKind } from '../core/datasheet'
import type { Definition, InvulnerableSave, UnitProfileData, VsDataDefinitions, WeaponProfileData } from '../core/vsDataConstruction'
import { vsDataReleaseAtLeast } from '../core/vsDataConstruction'
import { nonMatchedPlayKind } from '../core/name'
import { combatWeaponNameKey } from '../core/combatRuleText'
import { same } from './vsDataModelNames'
import { SPELLINGS } from './wargearSpellings'
import { datasheetOf, idsIn, inBook, isVsOnlyEntry, retiredUnitKeys, VS_ONLY_ENTRY } from './vsDataPoints'
import { unitCostRows } from '../core/vsDataPoints'
import type { PrintedTransport } from '../core/transport'

/** As a datasheet prints them; a characteristic VS Data leaves out is absent. */
export type VsStatValues = Partial<Record<DatasheetCharacteristicKind, string>>
/** `id` is the VS Data unit profile's record, and `modelIds` the models it stands for. */
type UnitLine = { id: string; name: string; models?: string[]; modelIds?: string[]; values: VsStatValues; saves: InvulnerableSave[] }
/**
 * `id` is the VS Data weapon profile's record, `wargear` the piece it is a profile of, and
 * `onlyAgainst` the target keywords it is limited to.
 */
export type WeaponLine = {
  /**
   * The names a datasheet may print it by (`weaponKeys`), which released apps match the profiles of
   * the index they download by.
   */
  keys: string[]
  melee: boolean
  values: VsStatValues
  id: string
  name: string
  wargear?: string
  /** Its wargear's name for a group of modes, or a single line named differently from its equipment. */
  equipmentName?: string
  onlyAgainst?: string[]
  /** Current unrestricted profiles carry this so their display name never becomes a restriction. */
  unrestrictedTargets?: true
  baseProfile?: string
  withAbilities?: string[]
  /** VS Data types a gap for its targets, as for the Indomitors' Hunter Melta Rifle, so a fight cannot read it. */
  unknownTargets?: true
  /** Only for a keyword that is a variant, as `WeaponProfileData.keywordRules`. */
  keywordRecords?: Record<string, string>
  mechanics?: (NonNullable<WeaponProfileData['mechanics']>[number] | null)[]
}
/** By the BSData entry IDs saved lists hold. */
export type VsProfilesIndex = {
  /** Absent from downloads whose firing lines were read by name. */
  release?: string
  /** Keyed as `idsIn` keys units; a book key VS Data prints no lines for is null. */
  units: Record<string, string | null>
  /**
   * Held only by a download saved before `battleFromDatasheet`: the datasheets `vsUnitOf` gives no
   * unit for.
   */
  agreeing?: Record<string, true>
  /**
   * Datasheets whose lines battles and the simulator read only through the printed datasheet
   * (`vsUnitOf`), as VS Data's Crucible records can hold lines it does not print; kept apart from
   * `agreeing` so its page can still print VS Data's lines.
   */
  battleFromDatasheet?: Record<string, true>
  lines: Record<string, { models: string[]; unit: UnitLine[]; weapons: WeaponLine[] }>
  /** By the BSData entry IDs saved lists hold. */
  transports?: Record<string, PrintedTransport>
}

const UNIT_FIELDS = {
  movement: 'movement',
  toughness: 'toughness',
  save: 'save',
  wounds: 'wounds',
  leadership: 'leadership',
  'objective-control': 'objectiveControl',
} as const satisfies Partial<Record<DatasheetCharacteristicKind, keyof UnitProfileData>>
const WEAPON_FIELDS = {
  range: 'range',
  attacks: 'attacks',
  'ballistic-skill': 'skill',
  'weapon-skill': 'skill',
  strength: 'strength',
  'armour-penetration': 'armourPenetration',
  damage: 'damage',
  keywords: 'keywords',
} as const satisfies Partial<Record<DatasheetCharacteristicKind, keyof WeaponProfileData>>

const inches = (value: number) => `${value}"`
const roll = (value: number) => `${value}+`

function unitValue(field: (typeof UNIT_FIELDS)[keyof typeof UNIT_FIELDS], data: UnitProfileData): string | undefined {
  const value = data[field]
  if (value === undefined) return undefined
  if (value === null) return '-'
  if (typeof value === 'object') return `${value.atLeast}+"`
  if (field === 'movement') return inches(value)
  return field === 'save' || field === 'leadership' ? roll(value) : String(value)
}

export function vsUnitValues(data: UnitProfileData): VsStatValues {
  const values: VsStatValues = {}
  for (const [kind, field] of Object.entries(UNIT_FIELDS) as [keyof typeof UNIT_FIELDS, (typeof UNIT_FIELDS)[keyof typeof UNIT_FIELDS]][]) {
    const value = unitValue(field, data)
    if (value !== undefined) values[kind] = value
  }
  return values
}

/** By a datasheet's Unit profile names; `save` is the invulnerable save, not finite for none. */
const UNIT_NAMES = { movement: 'M', toughness: 'T', save: 'Sv', wounds: 'W', leadership: 'LD', 'objective-control': 'OC' } as const
export const unitColumns = (values: VsStatValues, save: number) => [
  ...Object.entries(UNIT_NAMES).flatMap(([kind, name]) => {
    const value = values[kind as keyof typeof UNIT_NAMES]
    return value === undefined ? [] : [{ name, value }]
  }),
  ...(Number.isFinite(save) ? [{ name: 'InSv', value: `${save}+` }] : []),
]

/** Some printed keywords hold rules words, as `[ONE SHOT]: …`, which no datasheet shows. */
export const unreadableKeyword = (keyword: string) => /[.[\]]/.test(keyword)

/**
 * `RAPID FIRE 1` reads as the glossary's `Rapid Fire 1`; one the glossary does not name keeps VS
 * Data's spelling.
 */
function spelledKeyword(keyword: string, glossary: readonly string[]) {
  const lower = keyword.toLowerCase()
  const named = glossary
    .filter((name) => {
      const own = name.toLowerCase()
      return lower === own || (lower.startsWith(own) && (own.endsWith('-') || /^[\s:]/.test(lower.slice(own.length))))
    })
    .toSorted((left, right) => right.length - left.length)[0]
  return named ? `${named}${keyword.slice(named.length)}` : keyword
}

function weaponValue(
  kind: keyof typeof WEAPON_FIELDS,
  data: Omit<WeaponProfileData, 'unit'>,
  glossary: readonly string[],
): string | undefined {
  const field = WEAPON_FIELDS[kind]
  if (data.gaps?.some((gap) => gap.field === field)) return undefined
  if (field === 'keywords') {
    const keywords = data.keywords ?? []
    return keywords.some(unreadableKeyword) ? undefined : keywords.map((keyword) => spelledKeyword(keyword, glossary)).join(', ')
  }
  const value = data[field]
  if (value === undefined) return undefined
  if (field === 'range') return value === 'melee' ? 'Melee' : inches(value as number)
  // A skill no roll can make, as the 7 some flamers carry in place of none, reads as no value VS
  // Data prints.
  if (field === 'skill') return value === null ? 'N/A' : (value as number) > 6 ? undefined : roll(value as number)
  return String(value)
}

/** Its keywords are spelled as `glossary` names them. */
export function vsWeaponValues(data: Omit<WeaponProfileData, 'unit'>, glossary: readonly string[]): VsStatValues {
  const values: VsStatValues = {}
  for (const kind of Object.keys(WEAPON_FIELDS) as (keyof typeof WEAPON_FIELDS)[]) {
    const value = weaponValue(kind, data, glossary)
    if (value !== undefined) values[kind] = value
  }
  return values
}

/** For a datasheet that prints the weapon BSData's way. */
const bsdataSpellings = new Map<string, string[]>()
for (const [bsdata, vsData] of Object.entries(SPELLINGS))
  for (const spelling of [vsData].flat())
    bsdataSpellings.set(same(spelling), [...(bsdataSpellings.get(same(spelling)) ?? []), same(bsdata)])

/** As the catalogue prints one of a weapon's several modes. */
export const weaponModeName = (weapon: string, mode: string) => (same(mode).startsWith(same(weapon)) ? mode : `➤ ${weapon} - ${mode}`)

/**
 * Its wargear's, its mode's and the two together, each also with its phase, as a Stikka (melee)
 * beside a Stikka (ranged).
 */
function weaponKeys(wargear: string | undefined, mode: string, modes: number, melee: boolean) {
  const names = wargear ? [wargear, ...(bsdataSpellings.get(wargear) ?? [])] : []
  const own = same(mode)
  const keys = modes > 1 ? [own, ...names.flatMap((name) => (own.startsWith(name) ? [] : [`${name}${own}`]))] : [own, ...names]
  return [...new Set(keys.flatMap((key) => [key, `${key}${melee ? 'melee' : 'ranged'}`]))]
}

/** Older releases need the saved datasheet's print classification. */
function legacyProfileKind(release: string, name: string) {
  const [major = 0, minor = 0] = release.split('.').map(Number)
  return major > 1 || (major === 1 && minor >= 16) ? null : nonMatchedPlayKind(name)
}

// The bare saved Damned Legionnaires sheet is a Legends alias for a matched-play record. Its book
// mappings still join their own Legends record, and the bare alias still serves old roster imports.
const DAMNED_LEGIONNAIRES_LEGENDS_ALIAS = 'de04-7058-de9d-d8b8'

/**
 * Holds every datasheet the frozen units map joins to a VS Data unit and every priced unit by its
 * own `vs:` ID, but none VS Data marks unavailable; a datasheet only another version's keys map is
 * held for each of `books` of its faction (`retiredUnitKeys`).
 */
export function vsProfilesIndex(
  definitions: VsDataDefinitions,
  units: Readonly<Record<string, string>>,
  edition: string | null,
  glossary: readonly string[],
  nameOf: (entryId: string) => string | undefined,
  books: Readonly<Record<string, string>> = {},
): VsProfilesIndex {
  const typedTargets = vsDataReleaseAtLeast(definitions.release, 19)
  const named = (kind: 'model' | 'wargear', id: string) => definitions.get(kind, id)?.name
  const lines: VsProfilesIndex['lines'] = {}
  const linesOf = (unit: string): VsProfilesIndex['lines'][string] => {
    const unitLines = definitions.unitProfilesOf(unit).flatMap((profile: Definition<'unit-profile'>) => {
      // A stat line VS Data names no models for among several cannot be placed on a model.
      if (profile.data.gaps?.some((gap) => gap.field === 'models')) return []
      const values = vsUnitValues(profile.data)
      const models = profile.data.models?.flatMap((id) => named('model', id) ?? [])
      const saves = profile.data.invulnerableSave === undefined ? [] : [profile.data.invulnerableSave].flat()
      return [{ id: profile.id, name: profile.name, ...(models ? { models, modelIds: profile.data.models } : {}), values, saves }]
    })
    const weapons = definitions.weaponProfilesOf(unit)
    const modes = new Map<string, number>()
    // A weapon's modes are counted in each phase, so one with a ranged and a melee profile prints
    // its own name in both.
    const phased = (data: WeaponProfileData) => `${data.wargear}|${data.range === 'melee'}`
    const profiles = new Map<string, number>()
    for (const { data } of weapons)
      if (data.wargear) {
        modes.set(phased(data), (modes.get(phased(data)) ?? 0) + 1)
        profiles.set(data.wargear, (profiles.get(data.wargear) ?? 0) + 1)
      }
    const weaponLines = weapons.map(({ id, name, data }): WeaponLine => {
      const values = vsWeaponValues(data, glossary)
      const wargear = data.wargear ? named('wargear', data.wargear) : undefined
      const count = data.wargear ? (modes.get(phased(data)) ?? 1) : 1
      const multipleProfiles = data.wargear !== undefined && (profiles.get(data.wargear) ?? 1) > 1
      // VS Data names a mode alone, and a weapon's one profile in each phase by the phase, so
      // they take the weapon's name, a mode's as the marked `➤ Weapon - mode` that mode grouping
      // and rules naming the weapon read.
      const printed = !wargear ? name : count > 1 ? weaponModeName(wargear, name) : multipleProfiles ? wargear : name
      // The displayed group uses this owner, so even a mode already named for the equipment needs it.
      const equipmentName =
        wargear && (multipleProfiles || combatWeaponNameKey(printed) !== combatWeaponNameKey(wargear)) ? wargear : undefined
      const unknownTargets = data.gaps?.some((gap) => gap.field === 'onlyAgainst')
      return {
        keys: weaponKeys(wargear && same(wargear), name, count, data.range === 'melee'),
        melee: data.range === 'melee',
        values,
        id,
        name: printed,
        ...(data.wargear ? { wargear: data.wargear } : {}),
        ...(equipmentName ? { equipmentName } : {}),
        ...(data.onlyAgainst?.length
          ? { onlyAgainst: data.onlyAgainst }
          : typedTargets && !unknownTargets
            ? { unrestrictedTargets: true as const }
            : {}),
        ...(data.baseProfile && data.withAbilities?.length ? { baseProfile: data.baseProfile, withAbilities: data.withAbilities } : {}),
        ...(unknownTargets ? { unknownTargets: true as const } : {}),
        ...(data.mechanics ? { mechanics: data.mechanics } : {}),
        ...(data.keywordRules && Object.keys(data.keywordRules).length ? { keywordRecords: data.keywordRules } : {}),
      }
    })
    return {
      models: definitions.modelsOf(unit).map((model) => model.name),
      unit: unitLines,
      weapons: weaponLines,
    }
  }
  const joined: VsProfilesIndex['units'] = {}
  const battleFromDatasheet: Record<string, true> = {}
  for (const [entryId, unit] of idsIn(units, edition)) {
    const definition = definitions.get('unit', unit)
    const name = nameOf(datasheetOf(entryId))
    const legacy = name && legacyProfileKind(definitions.release, name)
    const legendsAlias = legacy === 'legends' || entryId === DAMNED_LEGIONNAIRES_LEGENDS_ALIAS
    const found =
      definition && name && (!legendsAlias || definition.data.legends) && !definitions.unavailable.has(unit)
        ? (lines[unit] ?? linesOf(unit))
        : undefined
    if (found && (found.unit.length || found.weapons.length)) {
      joined[entryId] = unit
      lines[unit] = found
      // Battles use the profiles the datasheet prints, since a record may also hold a specialism's profiles.
      if (definition?.data.legends || definition?.data.crucible || legacy) battleFromDatasheet[entryId] = true
    } else if (entryId.includes('/')) joined[entryId] = null
  }
  // A datasheet no name of this rules version stands for reads as the unit its own version's key
  // maps it to.
  for (const [key, saved] of retiredUnitKeys(definitions, units, edition, books)) {
    const unit = definitions.current(saved)
    const found = lines[unit] ?? linesOf(unit)
    if (found.unit.length || found.weapons.length) [joined[key], lines[unit]] = [unit, found]
  }
  // A unit no datasheet stands for is fielded by its own ID (`VS_ONLY_ENTRY`), and its lines read
  // as VS Data prints them, a Legends unit's too.
  for (const { id, data } of definitions.all('unit')) {
    if (Object.hasOwn(lines, id) || definitions.unavailable.has(id) || !definitions.modelsOf(id).length) continue
    if (!unitCostRows(definitions.points, data.faction, id)?.length) continue
    const found = linesOf(id)
    if (found.unit.length || found.weapons.length) lines[id] = found
  }
  return { release: definitions.release, units: joined, lines, ...(Object.keys(battleFromDatasheet).length ? { battleFromDatasheet } : {}) }
}

/**
 * None for a datasheet battles read only through its printed profiles (`battleFromDatasheet`, or
 * `agreeing` in an older download).
 */
export function vsUnitOf(index: VsProfilesIndex | undefined, catalogueId: string, entryId: string) {
  if (isVsOnlyEntry(entryId)) {
    const unit = entryId.slice(VS_ONLY_ENTRY.length)
    return index && Object.hasOwn(index.lines, unit) ? unit : undefined
  }
  const throughDatasheet = index?.battleFromDatasheet ?? index?.agreeing
  return inBook(throughDatasheet, catalogueId, entryId) ? undefined : inBook(index?.units, catalogueId, entryId)
}
