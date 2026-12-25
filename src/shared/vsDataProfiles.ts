import type { DatasheetCharacteristicKind } from '../core/datasheet'
import type { Definition, InvulnerableSave, UnitProfileData, VsDataDefinitions, WeaponProfileData } from '../core/vsDataConstruction'
import { nonMatchedPlayKind } from '../core/name'
import { same } from './vsDataModelNames'
import { SPELLINGS } from './wargearSpellings'
import { datasheetOf, idsIn, inBook, isVsOnlyEntry, retiredUnitKeys, VS_ONLY_ENTRY } from './vsDataPoints'
import { unitCostRows } from '../core/vsDataPoints'
import type { PrintedTransport } from '../core/transport'

/** A stat line's values as a datasheet prints them, by characteristic; a characteristic VS Data leaves out is absent. */
export type VsStatValues = Partial<Record<DatasheetCharacteristicKind, string>>
/** `id` is the VS Data unit profile's record, `modelIds` the models it stands for, and `saves` its invulnerable saves. */
type UnitLine = { id: string; name: string; models?: string[]; modelIds?: string[]; values: VsStatValues; saves: InvulnerableSave[] }
/**
 * `id`, `name` and `wargear` are the VS Data weapon profile's record, its name as the catalogue prints one and the wargear
 * it is a profile of; `onlyAgainst` the target keywords it is limited to.
 */
export type WeaponLine = {
  /** The names a datasheet may print it by (`weaponKeys`), which released apps match the profiles of the index they download by. */
  keys: string[]
  melee: boolean
  values: VsStatValues
  id: string
  name: string
  wargear?: string
  onlyAgainst?: string[]
  /** The weapon ability record each keyword reads where it is a variant, as `WeaponProfileData.keywordRules`. */
  keywordRecords?: Record<string, string>
}
/**
 * One rules version's VS Data stat lines, by the BSData entry IDs saved lists hold: each datasheet's VS Data unit, and
 * each unit's model names and stat lines, a weapon's under every name a datasheet may print it by.
 */
export type VsProfilesIndex = {
  /** Each datasheet's VS Data unit, keyed as `idsIn` keys units; a book key VS Data prints no lines for is null. */
  units: Record<string, string | null>
  /**
   * The datasheets, keyed as `units` is, that `vsUnitOf` gives no unit for in a download saved before
   * `battleFromDatasheet`, the one place that holds them.
   */
  agreeing?: Record<string, true>
  /**
   * The datasheets, keyed as `units` is, whose lines battles and the simulator read only through the printed datasheet
   * (`vsUnitOf`): Crucible datasheets, whose VS Data records can hold lines the datasheet does not print, as a
   * specialism's. It is apart from `agreeing` so a datasheet can print VS Data's lines while battles keep to its own.
   */
  battleFromDatasheet?: Record<string, true>
  lines: Record<string, { models: string[]; unit: UnitLine[]; weapons: WeaponLine[] }>
  /** What each transport carries, from VS Data's records, by the BSData entry IDs saved lists hold. */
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

/** A VS Data unit profile's characteristics as a datasheet prints them. */
export function vsUnitValues(data: UnitProfileData): VsStatValues {
  const values: VsStatValues = {}
  for (const [kind, field] of Object.entries(UNIT_FIELDS) as [keyof typeof UNIT_FIELDS, (typeof UNIT_FIELDS)[keyof typeof UNIT_FIELDS]][]) {
    const value = unitValue(field, data)
    if (value !== undefined) values[kind] = value
  }
  return values
}

/** A keyword VS Data prints with rules words in it, as some printed `[ONE SHOT]: …` sentences are, which no datasheet shows. */
export const unreadableKeyword = (keyword: string) => /[.[\]]/.test(keyword)

/**
 * A weapon keyword spelled as the rules version's keyword glossary names its ability, its parameter as printed, so
 * `RAPID FIRE 1` reads as the glossary's `Rapid Fire 1`; one the glossary does not name keeps VS Data's spelling.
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
  // A skill no roll can make, as the 7 some flamers carry in place of none, reads as no value VS Data prints.
  if (field === 'skill') return value === null ? 'N/A' : (value as number) > 6 ? undefined : roll(value as number)
  return String(value)
}

/** A VS Data weapon profile's characteristics as a datasheet prints them, its keywords spelled as `glossary` names them. */
export function vsWeaponValues(data: Omit<WeaponProfileData, 'unit'>, glossary: readonly string[]): VsStatValues {
  const values: VsStatValues = {}
  for (const kind of Object.keys(WEAPON_FIELDS) as (keyof typeof WEAPON_FIELDS)[]) {
    const value = weaponValue(kind, data, glossary)
    if (value !== undefined) values[kind] = value
  }
  return values
}

/** BSData's spellings of each VS Data wargear name, by `same`, for a datasheet that prints the weapon BSData's way. */
const bsdataSpellings = new Map<string, string[]>()
for (const [bsdata, vsData] of Object.entries(SPELLINGS))
  for (const spelling of [vsData].flat())
    bsdataSpellings.set(same(spelling), [...(bsdataSpellings.get(same(spelling)) ?? []), same(bsdata)])

/** One of a weapon's several modes in a phase by its weapon's name, as the catalogue prints one. */
export const weaponModeName = (weapon: string, mode: string) => (same(mode).startsWith(same(weapon)) ? mode : `➤ ${weapon} - ${mode}`)

/**
 * Every name a datasheet may print a weapon's profile by: its wargear's, its mode's and the two together, each also with
 * its phase, as a Stikka (melee) beside a Stikka (ranged).
 */
function weaponKeys(wargear: string | undefined, mode: string, modes: number, melee: boolean) {
  const names = wargear ? [wargear, ...(bsdataSpellings.get(wargear) ?? [])] : []
  const own = same(mode)
  const keys = modes > 1 ? [own, ...names.flatMap((name) => (own.startsWith(name) ? [] : [`${name}${own}`]))] : [own, ...names]
  return [...new Set(keys.flatMap((key) => [key, `${key}${melee ? 'melee' : 'ranged'}`]))]
}

/**
 * Whether a datasheet of this name may read a VS Data unit's records: a Legends datasheet only its own Legends unit's,
 * never a current unit VS Data names alike, as the current Captain on Bike's for its Legends namesake.
 */
export const readsVsUnit = (datasheetName: string, unit: { data: { legends?: boolean } } | undefined) =>
  nonMatchedPlayKind(datasheetName) !== 'legends' || Boolean(unit?.data.legends)

/**
 * The rules version's VS Data stat lines for every datasheet the frozen units map joins to a unit VS Data has, and for
 * every unit VS Data defines and prices by its own `vs:` entry ID, with weapon keywords spelled by `glossary`
 * (`spelledKeyword`). A unit VS Data marks unavailable has none; battles read a
 * Legends or Crucible datasheet's only through it (`battleFromDatasheet`). A datasheet only another rules version's keys
 * map is held for each of `books` its unit's faction is (`retiredUnitKeys`).
 */
export function vsProfilesIndex(
  definitions: VsDataDefinitions,
  units: Readonly<Record<string, string>>,
  edition: string | null,
  glossary: readonly string[],
  nameOf: (entryId: string) => string | undefined,
  books: Readonly<Record<string, string>> = {},
): VsProfilesIndex {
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
    // A weapon's modes are counted in each phase, so one with a ranged and a melee profile prints its own name in both.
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
      return {
        keys: weaponKeys(wargear && same(wargear), name, count, data.range === 'melee'),
        melee: data.range === 'melee',
        values,
        id,
        // VS Data names a mode alone, and a weapon's one profile in each phase by the phase, so they take the weapon's name
        // as the catalogue prints them, a mode's as the marked `➤ Weapon - mode` that mode grouping and rules naming the
        // weapon read.
        name: !wargear ? name : count > 1 ? weaponModeName(wargear, name) : (profiles.get(data.wargear!) ?? 1) > 1 ? wargear : name,
        ...(data.wargear ? { wargear: data.wargear } : {}),
        ...(data.onlyAgainst?.length ? { onlyAgainst: data.onlyAgainst } : {}),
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
    const kind = name && nonMatchedPlayKind(name)
    const found =
      definition && name && readsVsUnit(name, definition) && !definitions.unavailable.has(unit) ? (lines[unit] ?? linesOf(unit)) : undefined
    if (found && (found.unit.length || found.weapons.length)) {
      joined[entryId] = unit
      lines[unit] = found
      // A Legends or Crucible datasheet's battles read the lines it prints, which keep the catalogue's for a profile no
      // line stands for, as a Legends variant VS Data prints as one.
      if (kind || definition?.data.legends) battleFromDatasheet[entryId] = true
    } else if (entryId.includes('/')) joined[entryId] = null
  }
  // A datasheet no name of this rules version stands for reads as the unit its own version's key maps it to.
  for (const [key, saved] of retiredUnitKeys(definitions, units, edition, books)) {
    const unit = definitions.current(saved)
    const found = lines[unit] ?? linesOf(unit)
    if (found.unit.length || found.weapons.length) [joined[key], lines[unit]] = [unit, found]
  }
  // A unit no datasheet stands for is fielded by its own ID (`VS_ONLY_ENTRY`), whose lines `vsUnitOf` reads as VS Data
  // prints them, a Legends unit's too, since no printed datasheet stands for it.
  for (const { id, data } of definitions.all('unit')) {
    if (Object.hasOwn(lines, id) || definitions.unavailable.has(id) || !definitions.modelsOf(id).length) continue
    if (!unitCostRows(definitions.points, data.faction, id)?.length) continue
    const found = linesOf(id)
    if (found.unit.length || found.weapons.length) lines[id] = found
  }
  return { units: joined, lines, ...(Object.keys(battleFromDatasheet).length ? { battleFromDatasheet } : {}) }
}

/**
 * The VS Data unit a datasheet's stat lines may be read from without its printed profiles: none for one battles read only
 * through those (`battleFromDatasheet`, or `agreeing` in a download saved before it).
 * A unit only VS Data defines, held as `vs:<unit>`, is that unit where the index holds its lines.
 */
export function vsUnitOf(index: VsProfilesIndex | undefined, catalogueId: string, entryId: string) {
  if (isVsOnlyEntry(entryId)) {
    const unit = entryId.slice(VS_ONLY_ENTRY.length)
    return index && Object.hasOwn(index.lines, unit) ? unit : undefined
  }
  const throughDatasheet = index?.battleFromDatasheet ?? index?.agreeing
  return inBook(throughDatasheet, catalogueId, entryId) ? undefined : inBook(index?.units, catalogueId, entryId)
}
