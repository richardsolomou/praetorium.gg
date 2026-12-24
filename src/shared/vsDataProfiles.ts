import type { DatasheetCharacteristicKind } from '../core/datasheet'
import type { Definition, InvulnerableSave, UnitProfileData, VsDataDefinitions, WeaponProfileData } from '../core/vsDataConstruction'
import { nonMatchedPlayKind } from '../core/name'
import { combatKeyword } from '../core/combatKeywords'
import { diceExpression } from '../core/combat'
import { combatInteger } from '../core/combatProfiles'
import { splitWeaponKeywords } from '../core/ruleReference'
import { modelsNamed, same, words } from './vsDataModelNames'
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
  keys: string[]
  /** Names beyond `keys` a profile reads the line by only where no line takes it by those (`weaponAliases`). */
  aliases?: string[]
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
   * The datasheets, keyed as `units` is, whose lines stood only where they agreed with the catalogue's printed profiles
   * (`vsStatLinesOf`), and which battles read only through them (`vsUnitOf`). No longer filled: a download saved before
   * `battleFromDatasheet` still holds it, and reads as it did.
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

/**
 * Reviewed spellings a datasheet prints a weapon by that only profile matching reads, BSData's by VS Data's, both as
 * `wargearKey`s. They stay out of `SPELLINGS`, which imports, the builder and exports also read, where they would turn a
 * catalogue pick into a VS pick or silence a warning.
 */
const PROFILE_SPELLINGS: Readonly<Record<string, string>> = {
  'close-combat-weapon': 'weapons-team-close-combat-weapons',
  'icarus-autocannons': 'twin-icarus-autocannon',
  'novitiate-autopistol': 'autopistol',
}

/** Spellings of each VS Data wargear name in `tables`, by `same`, for a datasheet that prints the weapon BSData's way. */
const spellingsOf = (...tables: Readonly<Record<string, string | string[]>>[]) => {
  const found = new Map<string, string[]>()
  for (const [bsdata, vsData] of tables.flatMap((table) => Object.entries(table)))
    for (const spelling of [vsData].flat()) found.set(same(spelling), [...(found.get(same(spelling)) ?? []), same(bsdata)])
  return found
}
const bsdataSpellings = spellingsOf(SPELLINGS)
const aliasSpellings = spellingsOf(SPELLINGS, PROFILE_SPELLINGS)

/** Reviewed spellings of a weapon's mode the catalogue prints apart from VS Data, by VS Data's, both as `same`. */
const MODE_SPELLINGS: Readonly<Record<string, string>> = {
  dualblade: 'dualblades',
  necrotoxinmissiles: 'neurotoxinmissiles',
  overcharge: 'overcharged',
  supercharge: 'supercharged',
}

/** One of a weapon's several modes in a phase by its weapon's name, as the catalogue prints one. */
export const weaponModeName = (weapon: string, mode: string) => (same(mode).startsWith(same(weapon)) ? mode : `➤ ${weapon} - ${mode}`)

/** A weapon's name without the leading article either source may print, as The Executioner's Axe. */
const withoutArticle = (name: string) => name.replace(/^[\s➤]*the\s+/i, '')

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
 * The names beyond `weaponKeys` a datasheet may print a weapon's profile by, which a profile reads only where no line
 * takes it by those (`aliasOf`): each without a leading article, a wargear or mode as the catalogue spells it
 * (`PROFILE_SPELLINGS`, `MODE_SPELLINGS`), and a single mode by its wargear and mode together. A mode named for its
 * phase, as a Flamestorm Gauntlets' Ranged beside its Close Quarters, is also the weapon alone; and of a weapon's modes
 * VS Data names only by the weapon, one against `onlyAgainst` targets is its Hunter mode and any other its Standard, as
 * the catalogue prints a Chainfist's.
 */
function weaponAliases(wargear: string | undefined, mode: string, modes: number, melee: boolean, hunter: boolean) {
  const phase = melee ? 'melee' : 'ranged'
  const bare = wargear && same(withoutArticle(wargear))
  const names = bare ? [bare, ...(aliasSpellings.get(same(wargear)) ?? [])] : []
  const own = same(withoutArticle(mode))
  const spelled = Object.hasOwn(MODE_SPELLINGS, own) ? [MODE_SPELLINGS[own]!] : []
  const both = names.flatMap((name) => [own, ...spelled].flatMap((as) => (as.startsWith(name) ? [] : [`${name}${as}`])))
  const keys =
    modes > 1
      ? [
          own,
          ...spelled,
          ...both,
          ...(own === phase ? names : []),
          ...(names.includes(own) ? [`${own}${hunter ? 'hunter' : 'standard'}`] : []),
        ]
      : [own, ...spelled, ...names, ...both]
  const exact = new Set(weaponKeys(wargear && same(wargear), mode, modes, melee))
  return [...new Set(keys.flatMap((key) => [key, `${key}${phase}`]))].filter((key) => !exact.has(key))
}

const HUNTER = /\s*\(?\s*hunter\s*:[^)]*\)?\s*$/i

/**
 * A printed weapon profile's name as `weaponKeys` writes them: without a leading article, or the reference mark or bracketed ability the
 * catalogue adds, and a Hunter profile's targets read as its Hunter mode.
 */
const printedWeaponKey = (name: string) =>
  same(
    withoutArticle(name)
      .replace(/\(ref\.? only\)/i, '')
      .replace(/\[[^\]]*\]/g, '')
      .replace(HUNTER, ' hunter'),
  ).replace(/(hunter)+$/, 'hunter')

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
        aliases: weaponAliases(wargear, name, count, data.range === 'melee', !!data.onlyAgainst?.length),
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
 * through those (`battleFromDatasheet`, or `agreeing` in a download saved before it), which only `vsStatLinesOf` reads.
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

const sameValues = (lines: readonly { values: VsStatValues }[]) =>
  lines.length > 0 && lines.every((line) => JSON.stringify(line.values) === JSON.stringify(lines[0]!.values))

/** A datasheet profile as the catalogue prints it, by characteristic kind. */
export type PrintedProfile = { name: string; type: string; values: Partial<Record<DatasheetCharacteristicKind, string>> }

/** Whether a datasheet profile names a VS Data weapon line, by any name `weaponKeys` gives it in the profile's phase. */
export const namesWeaponLine = (line: WeaponLine, profile: { name: string; type: string }) =>
  line.melee === (profile.type === 'Melee Weapons') && line.keys.includes(printedWeaponKey(profile.name))

/** The one VS Data line a profile names, before the datasheet's other profiles are weighed. */
function candidateOf(
  lines: VsProfilesIndex['lines'][string],
  datasheetName: string,
  profile: PrintedProfile,
  claimed: ReadonlySet<UnitLine>,
): UnitLine | WeaponLine | null {
  if (profile.type === 'Unit') {
    const alike = lines.unit.filter((line) => same(line.name) === same(profile.name))
    if (alike.length) return sameValues(alike) ? alike[0]! : null
    // A model's line another profile is named for is that profile's, never one the carrier rule reaches by shared words.
    const own = lines.unit.filter((line) => !claimed.has(line))
    const models = modelsNamed(
      lines.models.map((name) => ({ id: name, name })),
      words(datasheetName),
      profile.name,
    )
    // A line for every model fits a profile naming one of them or the datasheet, never a model VS Data does not have.
    if (own.length === 1 && !own[0]!.models) return models?.length || same(profile.name) === same(datasheetName) ? own[0]! : null
    const holding = models?.length ? own.filter((line) => models.every((model) => line.models?.includes(model))) : []
    return sameValues(holding) ? holding[0]! : null
  }
  const melee = profile.type === 'Melee Weapons'
  if (!melee && profile.type !== 'Ranged Weapons') return null
  const found = lines.weapons.filter((line) => namesWeaponLine(line, profile))
  return sameValues(found) ? found[0]! : null
}

/**
 * The one VS Data line a profile `candidateOf` gives none names by an alias: a weapon's (`weaponAliases`), or, for a
 * datasheet with one line for every model, a model profile named by the datasheet's words alone, as Wyches names Ynnari
 * Wyches. A name two lines answer to names neither, and a profile a name already names, however many lines, takes none.
 */
function aliasOf(lines: VsProfilesIndex['lines'][string], datasheetName: string, profile: PrintedProfile, claimed: ReadonlySet<UnitLine>) {
  if (profile.type === 'Unit') {
    const own = lines.unit.filter((line) => !claimed.has(line))
    const sheet = words(datasheetName)
    return own.length === 1 && !own[0]!.models && [...words(profile.name)].every((word) => sheet.has(word)) ? own[0]! : null
  }
  if (lines.weapons.some((line) => namesWeaponLine(line, profile))) return null
  const key = printedWeaponKey(profile.name)
  const found = lines.weapons.filter((line) => line.melee === (profile.type === 'Melee Weapons') && line.aliases?.includes(key))
  return found.length === 1 ? found[0]! : null
}

const STAT_PROFILES = new Set(['Unit', 'Ranged Weapons', 'Melee Weapons'])
const SKILLS = new Set<string>(['ballistic-skill', 'weapon-skill'])

const numbered = (value: string) => Number.isFinite(Number.parseInt(value, 10))
/** How the readers take each characteristic: combat's own dice and integer readers, and a leading number elsewhere. */
const READERS: Partial<Record<DatasheetCharacteristicKind, (value: string) => unknown>> = {
  attacks: diceExpression,
  damage: diceExpression,
  strength: combatInteger,
  'armour-penetration': combatInteger,
  'ballistic-skill': combatInteger,
  'weapon-skill': combatInteger,
  toughness: combatInteger,
  save: combatInteger,
  wounds: combatInteger,
  'invulnerable-save': combatInteger,
}
const reads = (kind: DatasheetCharacteristicKind, value: string) => {
  const read = READERS[kind]
  return read ? read(value) !== null : numbered(value)
}
/**
 * Whether the battle readers take every value a VS Data line gives a profile as they take the catalogue's, else the
 * profile keeps the catalogue's line whole: a value they read on the catalogue's line they read on VS Data's too, by
 * combat's own dice and integer readers (so a dash never reads as a Move of 0"), and combat parses each weapon ability,
 * once each, as it parses a weapon's.
 */
function readable(profile: PrintedProfile, values: VsStatValues) {
  return (Object.entries(values) as [DatasheetCharacteristicKind, string][]).every(([kind, value]) => {
    if (kind === 'keywords') {
      // Combat refuses an ability it can't parse, and a second of one kind against the same targets (two Anti- against
      // different keywords are two abilities).
      const abilities = splitWeaponKeywords(value).map((keyword) => combatKeyword(keyword))
      const keys = abilities.map((ability) => ability && `${ability.kind}:${JSON.stringify(ability.target ?? null)}`)
      return abilities.every((ability, at) => ability !== null && (ability.kind === 'close-quarters' || keys.indexOf(keys[at]!) === at))
    }
    const printed = profile.values[kind]
    return printed === undefined || !reads(kind, printed) || reads(kind, value)
  })
}

/** A value as a datasheet means it: case and the order of weapon keywords do not matter, and N/A reads as a dash. */
export const comparableValue = (text: string) =>
  text
    .toLowerCase()
    .split(/,\s*/)
    .map((part) => part.trim())
    .toSorted()
    .join(', ')
    .replace(/^(-|n\/a)$/, '-')

/**
 * Whether a datasheet's lines agree with what the catalogue prints: every unit and weapon profile finds its line, and
 * every value that line prints is the profile's (`comparableValue`), but the skill of a weapon's other phase. Lines for
 * weapons the datasheet does not print, as a Crucible specialism's, are never read for it.
 */
function agrees(profiles: readonly PrintedProfile[], found: readonly (VsStatValues | null)[]) {
  const none = (text: string | undefined) => comparableValue(text ?? '') || '-'
  return profiles.every((profile, at) => {
    if (!STAT_PROFILES.has(profile.type)) return true
    const line = found[at]
    return (
      line &&
      Object.entries(line).every(
        ([kind, value]) =>
          none(profile.values[kind as DatasheetCharacteristicKind]) === none(value) ||
          (profile.type !== 'Unit' && SKILLS.has(kind) && !(kind in profile.values)),
      )
    )
  })
}

/** The VS Data line each printed profile stands for (`candidateOf`), or null where VS Data prints no lines for the datasheet. */
function linesFound(
  index: VsProfilesIndex | undefined,
  catalogueId: string,
  entryId: string,
  datasheetName: string,
  profiles: readonly PrintedProfile[],
) {
  const unit = inBook(index?.units, catalogueId, entryId)
  const lines = unit ? index?.lines[unit] : undefined
  if (!lines) return null
  const claimed = new Set(
    profiles.flatMap((profile) =>
      profile.type === 'Unit' ? lines.unit.filter((line) => line.models && same(line.name) === same(profile.name)) : [],
    ),
  )
  const found = profiles.map((profile) => candidateOf(lines, datasheetName, profile, claimed))
  // An alias reads only for a profile no name takes, and only a line no other profile reads, so it never moves a join.
  const aliased = profiles.map((profile, at) =>
    found[at] || !STAT_PROFILES.has(profile.type) ? null : aliasOf(lines, datasheetName, profile, claimed),
  )
  return found.map(
    (line, at) =>
      line ??
      (aliased[at] && !found.includes(aliased[at]) && aliased.filter((other) => other === aliased[at]).length === 1 ? aliased[at] : null),
  )
}

/**
 * The VS Data line each printed Unit profile takes (`vsStatLinesOf`): the models it stands for, by ID, `'every'` for a
 * line every model of the unit stands on, whether it prints an invulnerable save, and the values it prints, which the
 * profile may not take where the catalogue prints its models apart; null for a profile that takes none.
 */
export function vsStatLineModelsOf(
  index: VsProfilesIndex | undefined,
  catalogueId: string,
  entryId: string,
  datasheetName: string,
  profiles: readonly PrintedProfile[],
): ({ models: readonly string[] | 'every' | null; saved: boolean; values: VsStatValues } | null)[] {
  const found = linesFound(index, catalogueId, entryId, datasheetName, profiles)
  return profiles.map((profile, at) => {
    const line = profile.type === 'Unit' ? found?.[at] : null
    // A line the readers can't take stands for no models and gives no save, as `vsStatLinesOf` gives it no values.
    if (!line || !('saves' in line) || !readable(profile, line.values)) return null
    return { models: line.modelIds ?? (line.models ? null : 'every'), saved: line.saves.length > 0, values: line.values }
  })
}

/**
 * The VS Data stat line each of a datasheet's profiles stands for, or null where VS Data has none for its datasheet or
 * the profile names no single one: a model's by its name, else by the models the carrier rule reads it as
 * (`modelsNamed`), and a weapon's by any name `weaponKeys` gives it in the same phase; candidates printing the same
 * values are one answer. Profiles the catalogue prints differently that would take one line, as a Terminator with a storm
 * shield beside one without, keep the catalogue's, since VS Data tells them apart elsewhere than in its stat lines. A
 * datasheet whose lines stand only where they agree with it (`agreeing`) keeps all the catalogue's where they do not.
 */
export function vsStatLinesOf(
  index: VsProfilesIndex | undefined,
  catalogueId: string,
  entryId: string,
  datasheetName: string,
  profiles: readonly PrintedProfile[],
): (VsStatValues | null)[] {
  const found = linesFound(index, catalogueId, entryId, datasheetName, profiles)
  if (!found) return profiles.map(() => null)
  const printed = (at: number, line: { values: VsStatValues }) =>
    JSON.stringify(Object.keys(line.values).map((kind) => profiles[at]!.values[kind as DatasheetCharacteristicKind] ?? null))
  const values = found.map((line, at) => {
    if (!line || !readable(profiles[at]!, line.values)) return null
    const sharing = found.flatMap((other, step) => (other === line ? [step] : []))
    return sharing.every((step) => printed(step, line) === printed(at, line)) ? line.values : null
  })
  return inBook(index?.agreeing, catalogueId, entryId) && !agrees(profiles, values) ? profiles.map(() => null) : values
}
