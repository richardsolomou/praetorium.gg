import { distance } from 'fastest-levenshtein'
import { vsDataRecordOfBsdata } from './vsData'
import {
  joinsArmyByRule,
  vsArmyRules,
  vsDetachmentPlayedStratagems,
  vsDetachmentRecord,
  vsDetachmentStratagems,
  vsPrintedArmyRules,
} from './detachmentRecords'
import { alliedSource, outsideArmyFaction, vsOnlyUnitOf, vsUnitName } from './vsDataOffers'
import { foughtList, type FoughtList } from './rosterDetachments'
import { attachmentErrors } from '../core/attach'
import { feelNoPainRoll } from '../core/combatProfiles'
import { uniqueBy } from '../core/collections'
import { compareText } from '../core/text'
import { currentStratagemId } from '../core/legacyStratagemIds'
import { attachedUnit, attachedUnits, attachmentHost } from '../core/attachedUnits'
import { hasTextTokens } from '../core/sourceText'
import type { OverwatchHit, TextFacts } from '../core/textFacts'
import { abilityRecordFacts, vsHeldRuleFactsOf, vsRecordFactsOf, type VsRuleKey } from './vsDataLegality'
import { actsOutsideCombat } from './vsDataEffects'
import { FEEL_NO_PAIN_FACTS, recordedPhases, UNREAD_COMBAT, withUnreadPlacements } from './vsDataCombat'
import { COMBAT_PHASES, SNAP_SHOOTING } from '../core/combat'
import { matchesKeywordSelector } from '../core/keywords'
import { titleCaseAbility } from './catalogueAbilityGrants'
import { recordedCombatText, type CombatFacts } from '../core/combatReading'
import {
  type CombatRule,
  type CombatRuleJudge,
  type CombatTarget,
  combatRuleChoices,
  combatRuleProjected,
  judgedCombatRule,
  woundsRemainingRange,
} from '../core/combatRules'
import { allowancesWhile, type BattleChoiceAllowance, type BattleChoicePick, type StratagemChoicePick } from '../core/battleChoices'
import { datasheetCharacteristicKind, datasheetProfileKind, weaponPhase } from '../core/datasheetStructure'
import type { RosterPick } from '../core/roster'
import {
  type DatasheetContext,
  withDetachmentGrants,
  withVsLeaderGrants,
  withVsShownCharacteristics,
  withVsWargearGrants,
} from './catalogue'
import { carriedWargear, type CombatCarrier } from '../core/combatLoadout'
import { onVsLines, vsCarriersOnBearerLines, vsCharacteristicGrants, vsDataFiring, vsGivenWeaponProfile } from './vsCarrierProfiles'
import type { Datasheet } from '../contracts/catalogue'
import type { LoadedCatalogue } from './catalogueIndex'
import { detachmentKeywordsIn, unmetKeywordsAt, withoutUnmet } from './fieldedKeywords'
import { describeDatasheetAbilities, grantedArmyRuleOf } from './datasheetDescriptions'
import { routeSlug } from '../core/slug'
import { abilitySummaryRecords } from './abilitySummaryRecords'
import { buildRosterPick, leadsInList, placedUnits, rosterDatasheetContext } from './rosterDatasheetContext'
import { vsDefinitionsOf, vsOwnSelections, vsPickKeywords, vsPickModelKeywords, vsUnitIdOf } from './vsDataBuild'
import { vsLinkedAbilities } from '../core/vsDataRoster'
import { vsOnlyCarriers, vsOnlyEntryNamed, vsOnlyJoiners, vsOnlyLines, vsOnlySaves, vsOnlySheet } from './vsOnlySheet'
import { withCustomLines } from './customLines'
import { customAbilityRules } from '../core/customAbilityRules'
import { withSaves } from './vsDataSaves'
import { vsFirstPickOf } from './vsDataPicks'
import { withWeaponUpgrade } from './weaponUpgrade'
import { isVsOnlyEntry, VS_ONLY_ENTRY } from './vsDataPoints'
import { vsAbilityId, type VsBuiltUnit } from '../core/vsDataBuild'
import { attachmentIndexFor } from './vsBookAttachments'
import { attachmentErrorsAt } from './pricing'
import type { LoadedRules } from './rules'
import { vsSpelledKey, vsWeaponKey } from './wargearSpellings'
import { isWeaponProfile, loadoutSheet, namespaceCarriers, namespaceSheet } from '../core/combatLoadouts'
import { attachedProfilePrefix } from '../core/combatScenario'
import { byId, remember } from '../core/collections'
import { normalizeCombatKeyword, WEAPON_ABILITY_KINDS } from '../core/combatKeywords'
import { rulesNamed } from './catalogueRules'

type Holder = { id: string; sheet: string }
type RosterProjectionCache = {
  /** Valid for projections of the same `prepared` roster alone. */
  supportSources: Map<number, ReturnType<typeof vsOnlySource>>
  /**
   * Keywords follow the unit's build, the list's Detachments and whether a Warlord stands in it, so
   * projections that change only units' wargear share them too.
   */
  keywords: WeakMap<VsBuiltUnit, string[] | null>
  /**
   * The army's, its Detachments' and Stratagems' rules, by what the judging reads of a unit, then
   * by rule.
   */
  judged: Map<string, Map<string, { by: CombatFacts; rule: CombatRule | null }>>
}

export const rosterProjectionCache = (): RosterProjectionCache => ({
  supportSources: new Map(),
  keywords: new WeakMap(),
  judged: new Map(),
})

type Projection = NonNullable<ReturnType<typeof rosterDatasheetContext>> & RosterProjectionCache

const weaponAbilityRulesByCatalogue = new WeakMap<LoadedCatalogue, ReturnType<typeof rulesNamed>>()
/** The same for every unit of a catalogue. */
export const weaponAbilityRulesIn = (loaded: LoadedCatalogue) =>
  remember(weaponAbilityRulesByCatalogue, loaded, () => rulesNamed(loaded, WEAPON_ABILITY_KINDS))

/**
 * A rule's option can give a weapon ability its weapons lack, so every weapon ability's rule comes
 * with it.
 */
export function datasheetCombatant(...[loaded, rules, data, ...rest]: Parameters<typeof rosterCombatant>): DatasheetCombatant | null {
  const read = datasheetReadOf(loaded, rosterCombatant(loaded, rules, data, ...rest))
  // Only a datasheet offers a Stratagem's pick for its target, so a battle's freeze, which reads
  // the fought combatant, holds none.
  const stratagemPicks = read && rules ? stratagemChoicePicksOf(loaded, rules, foughtList(loaded, data)) : []
  return read && stratagemPicks.length ? { ...read, stratagemChoicePicks: stratagemPicks } : read
}

/** For a list already holding only the Detachments it buys, as `foughtCombatant` reads. */
export function foughtDatasheetCombatant(...[loaded, ...rest]: Parameters<typeof foughtCombatant>): DatasheetCombatant | null {
  return datasheetReadOf(loaded, foughtCombatant(loaded, ...rest))
}

type DatasheetCombatant = NonNullable<ReturnType<typeof foughtCombatant>> & {
  weaponAbilityRules?: ReturnType<typeof rulesNamed>
  battleChoiceAllowances: BattleChoiceAllowance[]
  /** Absent where none, as in a device's frozen answer from before it was read. */
  battleChoicePicks?: BattleChoicePick[]
  stratagemChoicePicks?: StratagemChoicePick[]
}
const datasheetReadOf = (loaded: LoadedCatalogue, combatant: ReturnType<typeof foughtCombatant>): DatasheetCombatant | null => {
  if (!combatant) return null
  return {
    ...readableCombatant(combatant),
    weaponAbilityRules: weaponAbilityRulesIn(loaded),
    battleChoiceAllowances: battleChoiceAllowancesFor(combatant, loaded),
    ...choicePicksOf(combatant, loaded),
  }
}

/**
 * Every read of a combatant carries these, since the simulator's catalogue read stands in for a
 * battle's freeze offline and before the freeze is in.
 */
export const choicePicksOf = (combatant: { selected: Datasheet }, loaded: Pick<LoadedCatalogue, 'vsRoster'>) => {
  const picks = battleChoicePicksFor(combatant, loaded)
  return picks.length ? { battleChoicePicks: picks } : {}
}

/**
 * Only a pick going to the one unit the Stratagem targets, as Adaptive Strategy's; other reads hold
 * a unit's or the army's.
 */
function stratagemChoicePicksOf(
  loaded: LoadedCatalogue,
  rules: LoadedRules,
  list: FoughtList<{ detachmentIds: string[] }>,
): StratagemChoicePick[] {
  return uniqueBy(
    list.detachmentIds.flatMap((id) =>
      (vsDetachmentPlayedStratagems(loaded, rules, id)?.stratagems ?? []).flatMap((stratagem) =>
        (vsRecordFactsOf(loaded, `ability:${currentStratagemId(stratagem.key)}`)?.choicePicks ?? []).flatMap((pick) =>
          pick.to === 'target' ? [{ ...pick, source: stratagem.name, stratagem: stratagem.key, stratagemLimit: stratagem.limit }] : [],
        ),
      ),
    ),
    (pick) => JSON.stringify(pick),
  )
}

/**
 * A core Feel No Pain, which no record states (`FEEL_NO_PAIN_FACTS`), is listed for the defender by
 * its typed ability or its name, starred or not.
 */
const wordedFeelNoPain = (ability: Pick<Datasheet['abilities'][number], 'id' | 'kind' | 'name' | 'core'>) =>
  ability.kind === 'core' && (ability.core?.ability === 'feel-no-pain' || /^feel\s+no\s+pain\b/.test(normalizeCombatKeyword(ability.name)))

/**
 * A device holds no source's words, so a rule named by its words' token takes part only where its
 * reading is recorded.
 */
export function readableCombatant<T extends { rules: CombatRule[]; companions: { rules: CombatRule[] }[] }>(combatant: T): T {
  const readable = (rules: CombatRule[]) => rules.filter((rule) => rule.reading || !hasTextTokens(rule.description))
  return {
    ...combatant,
    rules: readable(combatant.rules),
    companions: combatant.companions.map((member) => ({ ...member, rules: readable(member.rules) })),
  }
}

/**
 * As a second Order: each allowance from the unit's or its leaders' own records, matched to the
 * rules it widens by name.
 */
function battleChoiceAllowancesFor(
  combatant: { selected: Datasheet; rules: CombatRule[]; companions: { selected: Datasheet }[] },
  loaded: Pick<LoadedCatalogue, 'vsRoster'>,
): BattleChoiceAllowance[] {
  const stated = [combatant.selected, ...combatant.companions.map((member) => member.selected)].flatMap((sheet) =>
    [...sheet.abilities, ...(sheet.enhancements ?? [])].flatMap(
      (ability) => abilityRecordFacts(loaded, ability, sheet.id)?.battleChoiceAllowances ?? [],
    ),
  )
  const offered = combatant.rules.map((rule) => ({
    name: rule.name,
    options: ((rule.vsDataId && vsRecordFactsOf(loaded, `ability:${rule.vsDataId}`)?.offeredOptions) || []).map((options) =>
      options.toLowerCase(),
    ),
  }))
  return allowancesWhile(stated, combatant.companions.length > 0).map((allowance) => ({
    ...allowance,
    rules: offered.filter((rule) => rule.options.includes(allowance.options.toLowerCase())).map((rule) => rule.name),
  }))
}

/**
 * Only the unit's own: a leader's pick for its unit is the attached unit's one pick, so each
 * member's combatant holding it would read as several.
 */
function battleChoicePicksFor(combatant: { selected: Datasheet }, loaded: Pick<LoadedCatalogue, 'vsRoster'>): BattleChoicePick[] {
  const sheet = combatant.selected
  return uniqueBy(
    [...sheet.abilities, ...(sheet.enhancements ?? [])].flatMap((ability) =>
      (abilityRecordFacts(loaded, ability, sheet.id)?.choicePicks ?? []).map((pick) => ({ ...pick, source: ability.name })),
    ),
    (pick) => JSON.stringify(pick),
  )
}

/**
 * VS Data's Enhancement records carry no wargear, so the unit's first model is armed with
 * `givenWeapon` unless a carrier already holds a weapon of that name.
 */
export function withEnhancementWeapons(
  loaded: Pick<LoadedCatalogue, 'vsRoster' | 'keywords'>,
  pick: RosterPick,
  armed: { sheet: Datasheet; carriers: CombatCarrier[] },
): { sheet: Datasheet; carriers: CombatCarrier[] } {
  const enhancement = pick.vs?.enhancement
  if (!enhancement) return armed
  const first = armed.carriers.findIndex((carrier) => !carrier.unitWide)
  const typed = vsRecordFactsOf(loaded, `ability:${enhancement}`)?.givenWeapon
  if (!typed || first < 0) return armed
  // VS Data may spell a weapon it arms the bearer with otherwise, as Thief of Secrets for BSData's
  // The Thief of Secrets.
  const held = new Set(armed.carriers[first]?.weapons.map((weapon) => vsWeaponKey(weapon.name)))
  if (held.has(vsSpelledKey(typed.weapon, held))) return armed
  const profile = vsGivenWeaponProfile(`given:${enhancement}`, typed, loaded.keywords ?? [])
  const weapon = { name: typed.weapon, count: 1, profileIds: [profile.id] }
  const carriers = armed.carriers.map((carrier, at) => (at === first ? { ...carrier, weapons: [...carrier.weapons, weapon] } : carrier))
  return { sheet: loadoutSheet(armed.sheet, [...armed.sheet.profiles.filter(isWeaponProfile), profile], carriers), carriers }
}

/**
 * Sources mark a mode by a dash or brackets ("Plasma pistol (Supercharge)"), name a Hunter mode by
 * its targets or not, and case their letters apart.
 */
const printedName = (name: string) =>
  name
    .replace(/^[^\p{L}\p{N}]+/u, '')
    .replace(/\s*\(([^)]+)\)\s*$/, ' - $1')
    .replace(/\s*[-–—]\s+/g, ' - ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/(?: - hunter)?(?: - | )hunter: ?[^-]*$/, ' - hunter')

/**
 * Without its mode, articles or plurals, as "The Axe of Morkai" and "➤ Axe Morkai - Strike" name
 * one weapon.
 */
const weaponWords = (name: string) =>
  printedName(name)
    .replace(/ - .*$/, '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word && !['the', 'of', 'a', 'an'].includes(word))
    .map((word) => word.replace(/s$/, ''))
    .toSorted((left, right) => left.localeCompare(right))
    .join(' ')

/**
 * Without its bracketed marks or plurals, as "Bomb Squig (Once per turn, twice per battle, per
 * unit)" and "Bomb Squigs".
 */
const abilityName = (name: string) =>
  name
    .replace(/(\s*[([][^)\]]*[)\]])+\s*$/, '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .map((word) => word.replace(/s$/, ''))
    .join('')

/**
 * Alike by `abilityName`, a letter or two apart ("Aqullon Optics", "Aquilon Optics"), or `loosely`,
 * one part of the other.
 */
const sameAbility = (left: string, right: string, loosely = false) => {
  const [mine, other] = [abilityName(left), abilityName(right)]
  if (!mine || !other) return false
  return distance(mine, other) <= 2 || (loosely && (mine.includes(other) || other.includes(mine)))
}

type SheetProfile = Datasheet['profiles'][number]
type CarriedWeapon = CombatCarrier['weapons'][number]

/**
 * VS Data gives a weapon the line it prints for an ability in brackets, as "Power fist (Martial
 * Zealot)", whichever abilities a choice leaves the model, so it fires only while the model holds a
 * `decided` one.
 */
function asPrinted(
  fielded: { sheet: Datasheet; carriers: CombatCarrier[] },
  decided: (ability: AbilityNamed) => boolean,
  order: VsPrintedOrder,
) {
  const ownById = new Map(fielded.sheet.profiles.filter(isWeaponProfile).map((profile) => [profile.id, profile]))
  const linedFires = (id: string) => {
    const ability = ownById.get(id)?.name.match(/\(([^)]+)\)\s*$/)?.[1]
    return !ability || !decided({ name: ability }) || fielded.sheet.abilities.some((held) => sameAbility(held.name, ability))
  }
  const carriers = fielded.carriers.map((carrier) => ({
    ...carrier,
    weapons: carrier.weapons.map((weapon) =>
      weapon.profileIds ? { ...weapon, profileIds: weapon.profileIds.filter(linedFires) } : weapon,
    ),
  }))
  return inPrintedOrder({ ...fielded, carriers }, order)
}

/**
 * A profile VS Data prints no line for comes after the modes of the weapon it stands for, and a
 * weapon it orders none of comes last.
 */
function inPrintedOrder(fielded: { sheet: Datasheet; carriers: CombatCarrier[] }, order: VsPrintedOrder) {
  const weaponAt = (weapon: CarriedWeapon) => {
    const at = order.weapons.indexOf(weapon.wargear?.[0] ?? '')
    return at < 0 ? order.weapons.length : at
  }
  const modeAt = (weapon: CarriedWeapon, id: string) => {
    const modes = order.modes(weapon.wargear?.[0] ?? '')
    const at = modes.indexOf(id)
    return at < 0 ? modes.length + (weapon.profileIds ?? []).indexOf(id) : at
  }
  const carriers = fielded.carriers.map((carrier) => ({
    ...carrier,
    weapons: carrier.weapons
      .toSorted((left, right) => weaponAt(left) - weaponAt(right))
      .map((weapon) =>
        weapon.profileIds
          ? { ...weapon, profileIds: weapon.profileIds.toSorted((left, right) => modeAt(weapon, left) - modeAt(weapon, right)) }
          : weapon,
      ),
  }))
  const place = new Map<string, readonly [number, number]>()
  for (const carrier of carriers)
    for (const weapon of carrier.weapons)
      for (const id of weapon.profileIds ?? []) if (!place.has(id)) place.set(id, [weaponAt(weapon), modeAt(weapon, id)])
  const placeOf = (profile: SheetProfile) => place.get(profile.id) ?? [Infinity, Infinity]
  const ordered = fielded.sheet.profiles.filter(isWeaponProfile).toSorted((left, right) => {
    const [[weapon, mode], [otherWeapon, otherMode]] = [placeOf(left), placeOf(right)]
    return weapon - otherWeapon || mode - otherMode
  })
  return {
    sheet: loadoutSheet(
      { ...fielded.sheet, profiles: fielded.sheet.profiles.filter((profile) => !isWeaponProfile(profile)) },
      ordered,
      carriers,
    ),
    carriers,
  }
}

/**
 * By the words of each weapon's name (`weaponWords`); `carried` is every wargear its models start
 * with or can take.
 */
type VsPrintedOrder = {
  weapons: readonly string[]
  modes: (wargear: string) => readonly string[]
  named: ReadonlySet<string>
  wargear: ReadonlyMap<string, string>
}

const vsPrintedOrder = (loaded: LoadedCatalogue, unit: string): VsPrintedOrder => {
  const definitions = vsDefinitionsOf(loaded)
  const weapons = definitions?.get('unit', unit)?.data.weapons ?? []
  const wordsOf = (ids: readonly string[]) =>
    ids.flatMap((id) => {
      const name = definitions?.get('wargear', id)?.name
      return name ? [[weaponWords(name), id] as const] : []
    })
  const held = (definitions?.modelsOf(unit) ?? []).flatMap((model) => Object.keys(model.data.wargear))
  return {
    weapons,
    modes: (wargear) => definitions?.get('wargear', wargear)?.data.profiles ?? [],
    named: new Set(wordsOf(weapons).map(([words]) => words)),
    wargear: new Map([...wordsOf(held), ...wordsOf(weapons)]),
  }
}

/**
 * The datasheet counts each weapon from the carriers VS Data fields, not from its printed defaults.
 */
function vsFielding(
  loaded: LoadedCatalogue,
  catalogueId: string,
  pick: RosterPick,
  built: VsBuiltUnit | undefined,
  sheet: Datasheet | null,
  carriers: CombatCarrier[],
) {
  const { entryId, custom } = pick
  const lines = built && vsOnlyLines(loaded, catalogueId, entryId, built.unit.unit, custom)
  if (!sheet || !lines) return { sheet, carriers }
  // A custom unit fights on its changed stats, wherever its lines are read (`withCustomLines`).
  const index = withCustomLines(loaded.vsProfiles, custom)
  // Its panel reads its lines by its unit's own entry (`vs:<unit>`) too, where a Legends or
  // Crucible datasheet's entry keeps to the printed datasheet (`battleFromDatasheet`).
  const linesEntry = `${VS_ONLY_ENTRY}${built.unit.unit}`
  const fired = vsDataFiring(index, catalogueId, linesEntry, carriers)
  const armed = withEnhancementWeapons(loaded, pick, {
    sheet: loadoutSheet(sheet, fired.weapons, fired.carriers),
    carriers: vsCarriersOnBearerLines(fired.carriers, sheet.profiles),
  })
  const onLines = onVsLines(index, catalogueId, linesEntry, armed, vsCharacteristicGrants(loaded))
  const printed = asPrinted(onLines, decidedBy(loaded, built.unit.unit, entryId), vsPrintedOrder(loaded, built.unit.unit))
  const lined = withWeaponUpgrade(loaded, pick.vs?.enhancement, printed)
  // Each model stands on its own line (`vsOnlyCarriers`).
  return { ...lined, carriers: vsOnlyCarriers(lines, lined.carriers, lined.sheet.profiles) }
}

type AbilityNamed = Pick<Datasheet['abilities'][number], 'name'> & Partial<Pick<Datasheet['abilities'][number], 'id' | 'vsDataId'>>

/**
 * For an ability VS Data links to the unit, the catalogue's default is no fallback where a choice
 * leaves it off.
 */
function decidedBy(loaded: LoadedCatalogue, unit: string, entryId: string) {
  const definitions = vsDefinitionsOf(loaded)
  const links = loaded.vsRoster?.abilities
  const linked = definitions ? vsLinkedAbilities(definitions, unit) : new Set<string>()
  let names: string[] | undefined
  return (ability: AbilityNamed) => {
    const record =
      ability.vsDataId ?? (ability.id && links && vsDataRecordOfBsdata(links.records, ability.id, entryId)?.replace(/^ability:/, ''))
    if (record && linked.has(record)) return true
    names ??= [...linked].map((id) => links?.names[id] ?? id)
    return names.some((name) => sameAbility(name, ability.name))
  }
}

function combatSheetIn(
  loaded: LoadedCatalogue,
  catalogueId: string,
  pick: RosterPick,
  vs: VsBuiltUnit | undefined,
  context: DatasheetContext | undefined,
) {
  const own = vsOnlySheet(loaded, catalogueId, pick.entryId, vs?.unit, pick.custom)
  if (!own) return null
  const sheet = vs ? withVsWargearGrants(loaded, vs.unit, own) : own
  if (!context) return sheet
  // Detachment grants reach the models VS Data fields it with (`detachmentGrantsIn`).
  const fielding = vs ? { ...context, vsUnit: vs.unit } : context
  const granted = withVsLeaderGrants(loaded, catalogueId, fielding, withDetachmentGrants(loaded, catalogueId, fielding, sheet))
  return withVsShownCharacteristics(loaded, catalogueId, fielding, granted, pick.custom)
}

function withVsKeywords(
  loaded: LoadedCatalogue,
  data: Parameters<typeof rosterDatasheetContext>[1],
  context: Projection,
  pickIndex: number,
  sheet: Datasheet,
): Datasheet {
  const built = placedUnits(context.unitSelections).find((unit) => unit.pickIndex === pickIndex)?.vs
  const keywords = vsKeywordsAt(loaded, data, context, pickIndex)
  if (!built) {
    // Only its unit keywords are changed (#2852); its model keywords stay as the catalogue reads
    // them.
    const fielded = detachmentKeywordsIn(loaded, data)(withoutUnmet(sheet.keywords, unmetKeywordsAt(loaded, data, context, pickIndex)))
    return fielded === sheet.keywords ? sheet : { ...sheet, keywords: fielded }
  }
  if (!keywords) return sheet
  const { modelKeywords: _catalogue, ...rest } = sheet
  const modelKeywords = vsPickModelKeywords(loaded, built)
  // A keyword its wargear grants is the unit's from any model that bears it, which VS Data's
  // keywords count only where the unit fields one model (`withKeywordChanges`).
  const held = new Set(keywords.map((keyword) => keyword.toUpperCase()))
  const granted = (sheet.grantedKeywords ?? []).flatMap(({ keyword }) => (held.has(keyword.toUpperCase()) ? [] : [keyword]))
  return { ...rest, keywords: [...keywords, ...granted], ...(modelKeywords.length ? { modelKeywords } : {}) }
}

function vsKeywordsAt(
  loaded: LoadedCatalogue,
  data: Parameters<typeof rosterDatasheetContext>[1],
  context: Pick<Projection, 'unitSelections' | 'keywords'>,
  pickIndex: number,
) {
  const placed = placedUnits(context.unitSelections)
  const vsOf = (index: number) => placed.find((unit) => unit.pickIndex === index)?.vs
  const built = vsOf(pickIndex)
  if (!built) return null
  return remember(context.keywords, built, () =>
    vsPickKeywords(
      loaded,
      // A list's keywords hang on its Detachments and units, never on its points, so the battle
      // size is not read.
      { catalogueId: data.catalogueId, detachmentIds: data.detachmentIds, limit: 0 },
      data.picks.map((pick, index) => ({ entryId: pick.entryId, vs: vsOf(index) })),
      pickIndex,
    ),
  )
}

type RosterData = Parameters<typeof rosterDatasheetContext>[1] & { inactivePicks?: number[] }
type CombatantOptions = {
  /** Only the simulator offers the units that could join; a loadout search skips them. */
  attachmentChoices?: boolean
  cache?: RosterProjectionCache
  /** A freeze needs each rule marked with the picks that bring it (`CombatRule['sourcePicks']`). */
  sourcePicks?: boolean
}

/**
 * Selections prepared for a list holding a Detachment it does not buy are built again, so a caller
 * fielding many units of one list takes `foughtCombatant` with selections from the fought list.
 */
export function rosterCombatant(
  loaded: LoadedCatalogue,
  rules: LoadedRules | null,
  data: RosterData,
  prepared?: Parameters<typeof rosterDatasheetContext>[2],
  options?: CombatantOptions,
) {
  const fought = foughtList(loaded, data)
  return foughtCombatant(loaded, rules, fought, fought === data ? prepared : undefined, options)
}

/**
 * The list must already hold only the Detachments it buys, with any selections prepared from it.
 */
export function foughtCombatant(
  loaded: LoadedCatalogue,
  rules: LoadedRules | null,
  data: FoughtList<RosterData>,
  prepared?: Parameters<typeof rosterDatasheetContext>[2],
  { attachmentChoices = true, cache = rosterProjectionCache(), sourcePicks = false }: CombatantOptions = {},
) {
  data = {
    ...data,
    picks: data.picks.map((pick, index) => (data.inactivePicks?.includes(index) ? { ...pick, attachedTo: undefined } : pick)),
  }
  const projected = rosterDatasheetContext(loaded, data, prepared)
  const context: Projection | undefined = projected && {
    ...projected,
    ...cache,
    companions: projected.companions.filter((selectionIndex) =>
      projected.unitSelections.some((unit) => unit.selectionIndex === selectionIndex && !data.inactivePicks?.includes(unit.pickIndex)),
    ),
  }
  if (!context || data.pickIndex === null) return null
  const selectedPick = data.picks[data.pickIndex]
  if (!selectedPick) return null
  const selectedUnit = context.unitSelections.find((unit) => unit.pickIndex === data.pickIndex)
  const fielded = vsFielding(
    loaded,
    data.catalogueId,
    selectedPick,
    selectedUnit?.vs,
    combatSheetIn(loaded, data.catalogueId, selectedPick, selectedUnit!.vs, { ...context, forCombat: true }),
    selectedUnit!.carriers,
  )
  const described = describeDatasheetAbilities(loaded, selectedPick.catalogueId ?? data.catalogueId, fielded.sheet, rules)
  if (!described) return null
  const sheet = withVsKeywords(loaded, data, context, data.pickIndex, described)
  const neighbours = rosterNeighbours(loaded, data, context, sheet)
  const members = [data.pickIndex, ...attachedUnit(data.picks, data.pickIndex)].filter((index) => !data.inactivePicks?.includes(index))
  // `unloaded` marks a member whose datasheet is missing, which no estimate can stand in for,
  // unlike a rule the pairing breaks.
  const projectionErrors: { entryId: string; entryName: string; message: string; unloaded: true }[] = []
  const companions = members
    .filter((index) => index !== data.pickIndex)
    .flatMap((pickIndex) => {
      const pick = data.picks[pickIndex]!
      const unit = placedUnits(context.unitSelections).find((candidate) => candidate.pickIndex === pickIndex)
      const unavailable = () => {
        const known = vsOnlyUnitOf(loaded, data.catalogueId, pick.entryId)
        projectionErrors.push({
          entryId: pick.entryId,
          entryName: known ? vsUnitName(known) : 'Unknown unit',
          message: 'attached unit could not be loaded',
          unloaded: true,
        })
        return []
      }
      if (!unit) return unavailable()
      let leading: boolean | undefined
      const memberContext = {
        ...context,
        unitSelectionIndex: unit.selectionIndex,
        companions: placedUnits(context.unitSelections)
          .filter((candidate) => members.includes(candidate.pickIndex) && candidate.pickIndex !== pickIndex)
          .map((candidate) => candidate.selectionIndex),
        // Each member leads by its own role, not the selected pick's.
        leads: () => (leading ??= leadsInList(loaded, data, context, pickIndex)),
      }
      const member = vsFielding(
        loaded,
        data.catalogueId,
        pick,
        unit.vs,
        combatSheetIn(loaded, data.catalogueId, pick, unit.vs, { ...memberContext, forCombat: true }),
        unit.carriers,
      )
      const read = describeDatasheetAbilities(loaded, pick.catalogueId ?? data.catalogueId, member.sheet, rules)
      if (!read) return unavailable()
      const selected = withVsKeywords(loaded, data, context, pickIndex, read)
      const prefix = attachedProfilePrefix(pickIndex)
      const carriers = member.carriers
      return [
        vsOnlySaved(loaded, data.catalogueId, pick, unit.vs, {
          pickIndex,
          models: unit.models,
          selected: namespaceSheet(selected, prefix),
          carriers: namespaceCarriers(carriers, prefix),
          rules: rosterCombatRules(loaded, rules, { ...data, pickIndex }, memberContext, selected, undefined, sourcePicks),
        }),
      ]
    })
  const { attachmentOptions, attachmentReplacements }: ReturnType<typeof attachmentChoicesOf> = attachmentChoices
    ? attachmentChoicesOf(loaded, data, context, sheet, members, companions)
    : { attachmentOptions: [], attachmentReplacements: {} }
  return vsOnlySaved(loaded, data.catalogueId, selectedPick, selectedUnit?.vs, {
    selected: sheet,
    /**
     * VS picks' sheets leave to their rules what those rules change; a unit the catalogue builds in
     * whole or part prints it on its sheet.
     */
    vsOnly: members.every((index) => placedUnits(context.unitSelections).some((unit) => unit.pickIndex === index && unit.vs)),
    models: selectedUnit!.models,
    carriers: fielded.carriers,
    rules: rosterCombatRules(loaded, rules, data, context, sheet, neighbours, sourcePicks),
    companions,
    attachmentOptions,
    attachmentReplacements,
    attachmentErrors: [
      ...projectionErrors,
      // By place in the list, as copies of a datasheet differ.
      ...attachmentErrorsAt(
        loaded,
        { catalogueId: data.catalogueId, detachmentIds: data.detachmentIds, units: data.picks },
        context.vsUnits,
        (index) => vsKeywordsAt(loaded, data, context, index),
        members,
      ).map(({ position: _position, kind: _kind, ...error }) => error),
    ],
  })
}

/** The units that could join the attached unit `members` make, and those that could take each joiner's place. */
function attachmentChoicesOf(
  loaded: LoadedCatalogue,
  data: FoughtList<RosterData>,
  context: Projection,
  sheet: Datasheet,
  members: readonly number[],
  companions: readonly { pickIndex: number; selected: Datasheet }[],
) {
  const selectedPick = data.picks[data.pickIndex!]!
  // A VS pick reads its carried wargear, as the list's price check does, because its catalogue tree
  // holds only the choices a catalogue entry mirrors.
  const selections = data.picks.map((pick, index) => {
    const vs = context.vsUnits[index]
    const own = vs && vsOwnSelections(loaded, pick.entryId, vs)
    if (own) return own
    const unit = placedUnits(context.unitSelections).find((candidate) => candidate.pickIndex === index)
    return unit ? context.selections[unit.selectionIndex] : undefined
  })
  const keywords = data.picks.map((_, index) => vsKeywordsAt(loaded, data, context, index) ?? undefined)
  const unitIdsOf = (picks: readonly { entryId: string }[]) => picks.map((pick) => loaded.vs?.saved.unit(data.catalogueId, pick.entryId))
  const unitNamesOf = (picks: readonly { entryId: string }[]) =>
    picks.map((pick) => {
      const unit = vsOnlyUnitOf(loaded, data.catalogueId, pick.entryId)
      return unit && vsUnitName(unit)
    })
  const hostIndex = attachmentHost(data.picks, data.pickIndex!)
  const hostPick = data.picks[hostIndex]!
  const hostSheet = hostIndex === data.pickIndex ? sheet : companions.find((member) => member.pickIndex === hostIndex)?.selected
  // A joiner joins by its first VS pick and is checked by its own selections alone
  // (`vsOwnSelections`), so a condition on its wargear is judged on what that pick carries.
  const vsOnlyPick = (entryId: string) => {
    const vs = vsFirstPickOf(loaded, data, entryId)
    return vs ? { vs } : {}
  }
  const candidateSelection = (entryId: string, built: NonNullable<ReturnType<typeof buildRosterPick>>) =>
    vsOwnSelections(loaded, entryId, built.vs)
  // VS Data's records name joiners the host's sheet doesn't, some for hosts they don't name either,
  // as an X-101 joins a unit a Tech-Priest leads, which the check below judges.
  const vsJoiners = hostSheet ? vsOnlyJoiners(loaded, data.catalogueId, hostSheet.name, true) : []
  // A character whose role the army decides, as Cato Sicarius leading or supporting, is offered
  // once.
  const optionsFor = (replaceIndex?: number) =>
    uniqueBy(
      [
        ...(hostSheet?.leaders ?? []).map((member) => ({ ...member, kind: 'leader' as const })),
        ...(hostSheet?.supporters ?? []).map((member) => ({ ...member, kind: 'support' as const })),
        ...vsJoiners.map((member) => ({ ...member, kind: member.kind ?? ('leader' as const) })),
      ],
      (member) => member.entryId ?? member.name,
    ).flatMap((member) => {
      if (!member.entryId || data.picks.some((pick, index) => index !== replaceIndex && pick.entryId === member.entryId)) return []
      const candidate = {
        entryId: member.entryId,
        catalogueId: hostPick.catalogueId ?? data.catalogueId,
        attachedTo: hostIndex,
        ...vsOnlyPick(member.entryId),
      }
      const built = buildRosterPick(loaded, data.catalogueId, context.detachments, candidate)
      if (!built) return []
      const proposed =
        replaceIndex === undefined
          ? [...data.picks, candidate]
          : data.picks.map((pick, index) => (index === replaceIndex ? candidate : pick))
      const proposedSelections =
        replaceIndex === undefined
          ? [...selections, candidateSelection(candidate.entryId, built)]
          : selections.map((selection, index) => (index === replaceIndex ? candidateSelection(candidate.entryId, built) : selection))
      const groupIds = new Set(proposed.flatMap((pick, index) => (attachmentHost(proposed, index) === hostIndex ? [pick.entryId] : [])))
      if (
        attachmentErrors(
          proposed,
          attachmentIndexFor(loaded, data.catalogueId),
          proposedSelections,
          keywords,
          data.detachmentIds,
          unitNamesOf(proposed),
          unitIdsOf(proposed),
        ).some((error) => groupIds.has(error.entryId))
      )
        return []
      return [
        {
          entryId: candidate.entryId,
          catalogueId: candidate.catalogueId,
          ...(candidate.vs ? { vs: candidate.vs } : {}),
          factionSlug: member.route?.catalogueId,
          name: member.name,
          nonMatchedPlay: member.nonMatchedPlay,
          kind: member.kind,
        },
      ]
    })
  const bodyguardOptions = () =>
    data.picks.length === 1
      ? uniqueBy(sheet.attachments, (member) => member.entryId ?? member.name).flatMap((member) => {
          // A host no catalogue datasheet prints is a unit only VS Data defines, named as the
          // record names it.
          const entryId = member.entryId ?? vsOnlyEntryNamed(loaded, data.catalogueId, member.name)
          if (!entryId) return []
          const candidate = { entryId, catalogueId: hostPick.catalogueId ?? data.catalogueId, ...vsOnlyPick(entryId) }
          const built = buildRosterPick(loaded, data.catalogueId, context.detachments, candidate)
          if (
            !built ||
            attachmentErrors(
              [candidate, { ...selectedPick, attachedTo: 0 }],
              attachmentIndexFor(loaded, data.catalogueId),
              [candidateSelection(candidate.entryId, built), selections[0]],
              [],
              data.detachmentIds,
              unitNamesOf([candidate, selectedPick]),
              unitIdsOf([candidate, selectedPick]),
            ).length
          )
            return []
          return [
            {
              ...candidate,
              factionSlug: member.route?.catalogueId,
              name: member.name,
              nonMatchedPlay: member.nonMatchedPlay,
              kind: 'bodyguard' as const,
            },
          ]
        })
      : []
  return {
    attachmentOptions: selectedPick.attachedTo === undefined && data.picks.length < 8 ? [...optionsFor(), ...bodyguardOptions()] : [],
    attachmentReplacements: Object.fromEntries(
      members.filter((index) => data.picks[index]?.attachedTo === hostIndex).map((index) => [index, optionsFor(index)]),
    ),
  }
}

function vsOnlySaved<T extends Parameters<typeof withSaves>[0]>(
  loaded: LoadedCatalogue,
  catalogueId: string,
  pick: RosterPick,
  vs: VsBuiltUnit | undefined,
  member: T,
) {
  const lines = isVsOnlyEntry(pick.entryId) || vs ? vsOnlyLines(loaded, catalogueId, pick.entryId, vs?.unit.unit, pick.custom) : undefined
  return lines ? withSaves(member, vsOnlySaves(lines)) : member
}

function vsOnlySource(loaded: LoadedCatalogue, catalogueId: string, pick: RosterPick, vs: VsBuiltUnit | undefined) {
  const sheet = vsOnlySheet(loaded, catalogueId, pick.entryId, vs?.unit)
  return sheet && { name: sheet.name, abilities: sheet.abilities, enhancements: sheet.enhancements ?? [], keywords: sheet.keywords }
}

function rosterNeighbours(loaded: LoadedCatalogue, data: RosterData, context: Projection, sheet: Datasheet) {
  const attached = attachedUnit(data.picks, data.pickIndex!).filter((index) => !data.inactivePicks?.includes(index))
  const fielded = placedUnits(context.unitSelections)
  const vsOnly = (pickIndex: number) =>
    [pickIndex, ...attachedUnit(data.picks, pickIndex)].every((index) => fielded.some((unit) => unit.pickIndex === index && unit.vs))
  const others = fielded.flatMap((unit) => {
    if (unit.pickIndex === data.pickIndex || data.inactivePicks?.includes(unit.pickIndex)) return []
    const pick = data.picks[unit.pickIndex]!
    const vs = vsOnly(unit.pickIndex)
    const own = vsOnlyLines(loaded, data.catalogueId, pick.entryId, unit.vs.unit.unit)
    const source = remember(context.supportSources, unit.selectionIndex, () => vsOnlySource(loaded, data.catalogueId, pick, unit.vs))
    // A VS pick with no sheet to read still stands with the unit it joins by its keywords.
    const keywords = vsKeywordsAt(loaded, data, context, unit.pickIndex)
    const read = source ?? (keywords ? { name: pick.entryId, abilities: [], enhancements: [], keywords } : null)
    // A unit only VS Data defines has no catalogue words, so its rules read by VS Data's facts even
    // beside catalogue units, as a Ministorum Priest's Holy Hatred reaches the squad it leads.
    return [
      {
        unit,
        sheet: pick.entryId,
        vs: vs || isVsOnlyEntry(pick.entryId) || Boolean(own),
        source: read && keywords ? { ...read, keywords } : read,
      },
    ]
  })
  const unitKeywords = [
    ...new Set([
      ...sheet.keywords,
      ...others.flatMap(({ unit, source }) => (attached.includes(unit.pickIndex) ? (source?.keywords ?? []) : [])),
    ]),
  ]
  return { attached, others, unitKeywords }
}

/**
 * Reads as `UNREAD_COMBAT` does but is its own object, so a data gap (`CombatRule.unrecorded`) is
 * told apart from a block VS Data holds back.
 */
const UNRECORDED_COMBAT: CombatFacts = { ...UNREAD_COMBAT }
/** A data gap, unless the record states in another block what the simulator leaves out. */
const unstatedCombat = (facts: TextFacts) => (facts.uncalculated || facts.statesElsewhere ? UNREAD_COMBAT : UNRECORDED_COMBAT)

/**
 * One VS Data never wrote combat for is listed as not calculated, while `noCombat`, facts placing
 * it outside a fight and a `weaponUpgrade` keep it out.
 */
const ownRecordFacts = (facts: TextFacts | undefined): TextFacts =>
  !facts
    ? { combat: UNRECORDED_COMBAT }
    : !facts.combat && !facts.noCombat && !facts.weaponUpgrade && !actsOutsideCombat(facts)
      ? { ...facts, combat: unstatedCombat(facts) }
      : facts

const targeted = new WeakMap<CombatTarget, CombatFacts>()
/** The same object at each read, as a unit's rules are kept by it. */
const forTarget = (combat: CombatFacts, target: CombatTarget) =>
  remember(targeted, target, () => ({ ...combat, judging: { ...combat.judging, target } }))

/** Fire Overwatch shoots as Snap Shooting (Core Rules 15.08 and 15.09). */
const FIRE_OVERWATCH = 'core.fire-overwatch'

/**
 * The best Hit roll its members' abilities always give, then each better one under a condition the
 * player confirms; TITANIC is the record's `excludedKeywords`, which a rules version does not
 * compact.
 */
function overwatchCombat(hits: readonly (OverwatchHit & { by: string })[]): CombatFacts {
  const always = Math.min(SNAP_SHOOTING.hitsOn, ...hits.flatMap(({ hitsOn, when, more }) => (when || more ? [] : [hitsOn])))
  const label = (hitsOn: number) => (hitsOn === SNAP_SHOOTING.hitsOn ? 'Hits on 6s' : `Hits on ${hitsOn}+`)
  const choices = uniqueBy(
    [
      { hitsOn: always, label: label(always) },
      ...hits
        .filter(({ hitsOn, when, more }) => (when || more) && hitsOn < always)
        .map(({ hitsOn, when, by }) => ({ hitsOn, label: `${when ?? `With ${by}`} · ${label(hitsOn).toLowerCase()}` })),
    ],
    (choice) => choice.label,
  ).map((choice) => ({
    label: choice.label,
    effects: [{ role: 'attacker' as const, phases: ['ranged' as const], options: { snapShooting: choice.hitsOn } }],
  }))
  return {
    judging: { target: { excluded: ['TITANIC'], allowed: [] } },
    readings: UNREAD_COMBAT.readings,
    leaves: [{ compiled: { choices, defaultChoice: 0 }, legacy: [], legacyDefault: 0, roles: ['attacker'] }],
  }
}

type RuleRead = [rule: CombatRule, judge: Pick<CombatRuleJudge, 'origin' | 'attached' | 'printedOn'>, holder?: Holder, vsFacts?: TextFacts]
/** The VS Data record of a datasheet's ability, the selected unit's datasheet unless `entryId` names another. */
type RecordOf = (ability: Pick<Datasheet['abilities'][number], 'id' | 'vsDataId'>, entryId?: string) => string | undefined

function rosterCombatRules(
  loaded: LoadedCatalogue,
  rules: LoadedRules | null,
  data: RosterData,
  context: Projection,
  sheet: Datasheet,
  neighbours = rosterNeighbours(loaded, data, context, sheet),
  sourcePicks = false,
) {
  const selectedPick = data.picks[data.pickIndex!]!
  const modelProfiles = sheet.profiles.filter((profile) => datasheetProfileKind(profile.type) === 'unit')
  const candidates: CombatRule[] = []
  const { attached, others, unitKeywords } = neighbours
  const supportKeywords: CombatRuleJudge['supportKeywords'][number][] = [{ keywords: sheet.keywords }]
  const models = context.unitSelections.find((unit) => unit.pickIndex === data.pickIndex)?.models
  // A choice of the unit's own rules can need some wargear, which each line's carried pieces
  // settle.
  const vsCarriers = context.vsUnits[data.pickIndex!]?.carriers
  const carried = vsCarriers && carriedWargear(vsCarriers)
  /**
   * A record stating no combat block, as an Enhancement's conditional save, is no word that the
   * rule takes no part, so it stays listed as not calculated.
   */
  const recordedCombat = (holder?: Holder) => (holder && vsHeldRuleFactsOf(loaded, holder.id, holder.sheet)?.combat) ?? undefined
  /**
   * `holder` is the datasheet rule the description is, as identical words on another datasheet may
   * read apart; `vsFacts` stand for an ability the catalogue prints no text for.
   */
  const judgedOf = (...[rule, judge, holder, vsFacts]: RuleRead): CombatRule | null => {
    // An Attached unit has every keyword of its units (core rule `keywords-in-attached-units`), but
    // its models gain none (`partialKeywords`), so an effect for every model with a keyword, and an
    // Order, still read this member's own.
    const keywords = judge.origin === 'army' ? sheet.keywords : unitKeywords
    const partialKeywords = [
      ...(sheet.modelKeywords ?? []).flatMap((group) => group.keywords),
      ...keywords.filter((keyword) => !sheet.keywords.includes(keyword)),
    ]
    const placed: CombatRule = {
      ...rule,
      appliedDefences: (['save', 'invulnerable-save', 'toughness'] as const).filter(
        (kind) =>
          modelProfiles.length &&
          modelProfiles.every((profile) =>
            profile.values.some((value) => datasheetCharacteristicKind(value.name) === kind && combatRuleProjected(rule, value.modifiers)),
          ),
      ),
      models,
      ...(partialKeywords.length ? { partialKeywords } : {}),
      ...(carried && judge.origin === 'own' ? { carried } : {}),
    }
    // `supportKeywords` fills as the roster is read, so it is passed by reference.
    const placement: CombatRuleJudge = { ...judge, keywords, unitKeywords, supportKeywords }
    const recorded = vsFacts ? vsFacts.combat : recordedCombat(holder)
    // A token or VS Data ability without combat facts does something unknown, which the simulator
    // lists as not calculated.
    if (recorded === undefined && (vsFacts || hasTextTokens(rule.description))) {
      return { ...placed, keywords: sheet.keywords, unrecorded: true }
    }
    const judged = judgedCombatRule(
      recorded === UNRECORDED_COMBAT ? { ...placed, unrecorded: true } : placed,
      placement,
      recorded === undefined ? undefined : recordedCombatText(recorded),
    )
    return judged && namedForItsRange(judged)
  }
  let listed: ReturnType<Projection['judged']['get']>
  const add = (...read: RuleRead) => {
    const [rule, { origin }, , facts] = read
    const by = origin === 'listed' ? facts?.combat : undefined
    // These rules read nothing of a unit but what this key holds, which a loadout seldom changes,
    // and are added last, once `supportKeywords` holds every unit's.
    if (by)
      listed ??= remember(
        context.judged,
        JSON.stringify([sheet.keywords, sheet.modelKeywords, unitKeywords, supportKeywords, models, modelProfiles]),
        () => new Map(),
      )
    const held = by && listed!.get(rule.id)
    const judged = held?.by === by && held ? held.rule : judgedOf(...read)
    if (by) listed!.set(rule.id, { by, rule: judged })
    if (judged) candidates.push(judged)
  }
  // A copy is matched by identity alone, its VS Data id or the record its profile is verified as
  // (`vsDataRecordOfBsdata`), never by a name alike.
  const aliases = loaded.vsRoster?.abilities?.records
  const recordOf: RecordOf = (ability, entryId = selectedPick.entryId) =>
    ability.vsDataId ? `ability:${ability.vsDataId}` : aliases && vsDataRecordOfBsdata(aliases, ability.id, entryId)
  // A rule with no name of its own to read by shows the first record its words print, whoever's it
  // is, so `abilitySummaryRecords` names the one that reads it as its own.
  const summaryRecordOf = abilitySummaryRecords(loaded, rules, data)
  /**
   * A chip starred beside its condition stands for no record: its granting rule applies it while
   * the condition holds, where a record read by the chip's name would apply it always.
   */
  const namedRecordFacts = (ability: (typeof sheet.abilities)[number]) => {
    if (ability.condition && ability.name.endsWith('*')) return undefined
    const armyRule = grantedArmyRuleOf(loaded, selectedPick.catalogueId ?? data.catalogueId, ability)
    if (armyRule) return vsRecordFactsOf(loaded, `ability:${armyRule}`)
    return ability.kind === 'core' ? vsRecordFactsOf(loaded, `ability:core.${routeSlug(ability.name.replace(/\*$/, ''))}`) : undefined
  }
  const summaryOf = (ability: Pick<(typeof sheet.abilities)[number], 'id' | 'name' | 'vsDataId' | 'kind'>, pick: RosterPick) => {
    const own = summaryRecordOf(ability, pick)
    return own ? { summaryVsDataId: own } : {}
  }
  // A datasheet's copy of an army rule holds only under the Army Faction its record names, as a War
  // Dog's Harbingers of Dread in a Chaos Knights list; copies a Detachment grants regardless link
  // no record, so they are unaffected.
  const heldOutsideArmyFaction = (ability: (typeof sheet.abilities)[number]) => {
    const record = recordOf(ability)
    return Boolean(record && outsideArmyFaction(loaded, data.catalogueId, vsRecordFactsOf(loaded, record as VsRuleKey)))
  }
  // VS carriers hold wargear abilities by VS Data's id, so a printed one is named by its record for
  // its bearer-only effects to reach its bearers alone; a pick the catalogue built keeps the
  // catalogue's id.
  const builtByVs = Boolean(placedUnits(context.unitSelections).find((unit) => unit.pickIndex === data.pickIndex)?.vs)
  const heldById = (ability: (typeof sheet.abilities)[number]) => {
    const record = builtByVs && !ability.vsDataId ? recordOf(ability) : undefined
    return record?.startsWith('ability:') ? vsAbilityId(record.slice('ability:'.length)) : ability.id
  }
  for (const ability of [...sheet.abilities, ...(sheet.enhancements ?? [])]) {
    // A linked weapon ability's definition only explains what the unit's own rules and weapons give
    // (`weaponRule`).
    if (ability.weaponRule || heldOutsideArmyFaction(ability)) continue
    // Carriers hold wargear abilities by this id; a typed core ability prints no words, so it reads
    // by VS Data's shared record, except a Feel No Pain, which has none.
    const core =
      ability.core?.ability ??
      (ability.kind === 'core' && ability.id.startsWith('core-ability:') ? ability.id.slice('core-ability:'.length) : undefined)
    const typedCore = !ability.vsDataId && !ability.description && core ? vsRecordFactsOf(loaded, `ability:core.${core}`) : undefined
    const stated = ability.vsDataId ? vsRecordFactsOf(loaded, `ability:${ability.vsDataId}`) : undefined
    const vsFacts = ability.vsDataId ? (stated ?? {}) : (typedCore ?? (ability.description ? undefined : namedRecordFacts(ability)))
    // A profile without words reads the record it is on its datasheet, and is left out where that
    // record states no combat.
    const held = ability.description || vsFacts ? undefined : vsHeldRuleFactsOf(loaded, ability.id, selectedPick.entryId)
    // VS Data's shared Feel No Pain record names the rule but states no combat.
    const named = ability.description || vsFacts?.combat || held?.combat || !wordedFeelNoPain(ability) ? undefined : FEEL_NO_PAIN_FACTS
    if (!ability.description && !vsFacts && !held?.combat && !named) continue
    const grants = named ? [] : ((vsFacts ?? held)?.abilityGrants?.grants ?? [])
    add(
      {
        id: `unit:${ability.id}`,
        name: ability.name,
        source: sheet.name,
        description: ability.description ?? '',
        scope: 'unit',
        ...summaryOf(ability, selectedPick),
        ...(ability.kind === 'upgrade' && ability.source ? { appliedAs: [ability.source] } : {}),
        ...(ability.kind === 'wargear' ? { heldBy: heldById(ability) } : {}),
        // A Feel No Pain is applied by its typed roll or its name (`feelNoPainRoll`), and one
        // limited to some models or to the leader reaches those models alone.
        included:
          feelNoPainRoll(ability) !== null ||
          grants.some(
            (grant) =>
              !('condition' in grant && grant.condition) &&
              !grant.option &&
              (grant.recipient === 'models' || grant.recipient === 'leader') &&
              feelNoPainRoll({
                kind: 'core',
                name: grant.recipient === 'models' ? grant.name : titleCaseAbility(grant.written),
                ...(grant.core ? { core: grant.core } : {}),
              }) !== null,
          ),
      },
      {
        origin: 'own',
        attached: selectedPick.attachedTo !== undefined,
        ...(ability.kind === 'faction' ? { printedOn: sheet.keywords } : {}),
      },
      { id: ability.id, sheet: selectedPick.entryId },
      named ?? (ability.vsDataId ? ownRecordFacts(stated) : vsFacts),
    )
  }
  if (aliases && vsUnitIdOf(loaded, selectedPick.catalogueId ?? data.catalogueId, selectedPick.entryId))
    dropRetiredSwitches(candidates, sheet, recordOf)
  // Members are named by datasheet and copy, not by place, since the simulator keeps a switch by
  // its rule's ID while units are fielded alone, join, leave or fall.
  const members = attachedUnits(
    data.picks.map(({ attachedTo }, key) => ({ key, attachedTo })),
    data.pickIndex!,
  ).map(({ key }) => key)
  const ownerOf = (pickIndex: number) => {
    const { entryId } = data.picks[pickIndex]!
    const before = members.slice(0, Math.max(0, members.indexOf(pickIndex)))
    return `${entryId}#${before.filter((index) => data.picks[index]!.entryId === entryId).length}`
  }
  for (const rule of customAbilityRules(selectedPick.custom, sheet.name, ownerOf(data.pickIndex!)))
    candidates.push({ ...rule, keywords: sheet.keywords, models })
  for (const { unit, vs, source } of others) {
    if (source) supportKeywords.push({ keywords: source.keywords, ...(sourcePicks ? { pick: unit.pickIndex } : {}) })
    const leads = attached.includes(unit.pickIndex)
    // Bearer-only effects stay with the custom member (`withBearerEffects`).
    if (leads && source)
      for (const rule of customAbilityRules(data.picks[unit.pickIndex]!.custom, source.name, ownerOf(unit.pickIndex), true))
        candidates.push({ ...rule, keywords: sheet.keywords, models, ...(sourcePicks ? { sourcePicks: [unit.pickIndex] } : {}) })
    for (const ability of [...(source?.abilities ?? []), ...(source?.enhancements ?? [])]) {
      if (ability.kind === 'core' || ability.kind === 'faction') continue
      const stated = vs && ability.vsDataId ? vsRecordFactsOf(loaded, `ability:${ability.vsDataId}`) : undefined
      const vsFacts = stated?.combat ? stated : undefined
      const held = ability.description || vsFacts ? undefined : vsHeldRuleFactsOf(loaded, ability.id, data.picks[unit.pickIndex]!.entryId)
      if (!ability.description && !vsFacts && !held?.combat) continue
      add(
        {
          id: `roster:${ability.id}`,
          name: ability.name,
          source: source!.name,
          description: ability.description ?? '',
          scope: 'nearby',
          ...summaryOf(ability, data.picks[unit.pickIndex]!),
          ...(ability.kind === 'upgrade' && ability.source ? { appliedAs: [ability.source] } : {}),
          ...(sourcePicks ? { sourcePicks: [unit.pickIndex] } : {}),
        },
        // A leader's rule asks of the unit they make, as whether it holds a Cult Demagogue, which
        // the led unit's sheet holds no keyword for.
        { origin: 'support', attached: leads },
        { id: ability.id, sheet: data.picks[unit.pickIndex]!.entryId },
        vsFacts,
      )
    }
  }
  if (rules) addListedRules(loaded, rules, { data, sheet, neighbours, recordOf, candidates, add })
  // A freeze keeps every unit's judged copy, as a read keeps one by its ID only once the fallen
  // units' copies are left out (`frozenCombatants`).
  return sourcePicks ? candidates : [...byId(candidates).values()]
}

/**
 * A profile with a switch but no VS Data record is a retired rule, as Lion El'Jonson's The
 * Watchers since MFM 1.7, unlike a Knight's printed save, which offers no switch.
 */
function dropRetiredSwitches(candidates: CombatRule[], sheet: Datasheet, recordOf: RecordOf) {
  const retired = new Set(
    sheet.abilities
      .filter(
        (ability) =>
          ability.kind === 'datasheet' &&
          !recordOf(ability) &&
          candidates.some((rule) => rule.id === `unit:${ability.id}` && combatRuleChoices(rule).length > 0),
      )
      .map((ability) => ability.id),
  )
  if (!retired.size) return
  // A granted ability's ID lists its granting rules' IDs, then JSON of how it is qualified; a VS
  // Data source's ID holds a colon too, so it never matches a retired one.
  const grantedOnlyByRetired = (id: string) =>
    id.startsWith('unit:granted:') &&
    id
      .slice('unit:granted:'.length)
      .split(':[')[0]!
      .split(':')
      .every((source) => retired.has(source))
  const kept = candidates.filter(
    (rule) => !(rule.id.startsWith('unit:') && retired.has(rule.id.slice('unit:'.length))) && !grantedOnlyByRetired(rule.id),
  )
  candidates.splice(0, candidates.length, ...kept)
}

/** Adds the army, Detachment and Stratagem rules the unit can use, after its own and its neighbours'. */
function addListedRules(
  loaded: LoadedCatalogue,
  rules: LoadedRules,
  {
    data,
    sheet,
    neighbours,
    recordOf,
    candidates,
    add,
  }: {
    data: RosterData
    sheet: Datasheet
    neighbours: ReturnType<typeof rosterNeighbours>
    recordOf: RecordOf
    candidates: readonly CombatRule[]
    add: (...read: RuleRead) => void
  },
) {
  const { attached, others } = neighbours
  const selectedPick = data.picks[data.pickIndex!]!
  const options = loaded.detachments.get(data.catalogueId)?.options.filter((option) => data.detachmentIds.includes(option.id)) ?? []
  // Every army, Detachment and Stratagem rule reads its record's combat alone: one wholly outside
  // a fight is left out, one never written is a data gap (`UNRECORDED_COMBAT`), and one held back
  // reads `UNREAD_COMBAT`.
  const factsOf = (id: string): TextFacts | undefined => vsRecordFactsOf(loaded, `ability:${id}`)
  // A rule that fights only by what it grants is applied on the sheet already holding that, as
  // Heralds of the Throne's Fights First.
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
  const grantsHeld = (facts: TextFacts) =>
    facts.noCombat &&
    facts.fightBlocks?.join() === 'grants' &&
    !facts.unreadEffects &&
    !facts.pickedGrants &&
    Boolean(facts.abilityGrants?.grants.length) &&
    facts.abilityGrants!.grants.every((grant) => {
      const given = 'written' in grant ? grant.written : grant.name
      return 'keyword' in grant && grant.keyword
        ? sheet.keywords.some((keyword) => same(keyword, given))
        : sheet.abilities.some((ability) => same(ability.name, given))
    })
  // A Stratagem is left out only by VS Data's own word (`noCombat`), so one that slows or exposes
  // an enemy stays listed as not calculated.
  const recorded = (facts: TextFacts | undefined, leftOut = actsOutsideCombat): (TextFacts & { combat: CombatFacts }) | null => {
    if (!facts) return { combat: UNRECORDED_COMBAT }
    if (leftOut(facts) || grantsHeld(facts)) return null
    const combat = facts.combat ? withUnreadPlacements(facts.combat) : facts.noCombat ? UNREAD_COMBAT : unstatedCombat(facts)
    return { ...facts, combat: facts.stratagemTarget ? forTarget(combat, facts.stratagemTarget) : combat }
  }
  // A unit's own copy stands in for a record only where the record states a combat block, which
  // the copy then reads.
  const readsOnSheet = (id: string) =>
    Boolean(factsOf(id)?.combat) &&
    sheet.abilities.some(
      (ability) =>
        recordOf(ability) === `ability:${id}` &&
        candidates.some((rule) => rule.id === `unit:${ability.id}` && (rule.reading?.compiled || rule.reading?.legacy.length)),
    )
  // Another member's copy can reach the whole attached unit, so the army's copy on this member
  // would count it twice.
  const heldByAttached = (id: string) =>
    Boolean(factsOf(id)?.combat) &&
    others.some(
      ({ unit, source }) =>
        attached.includes(unit.pickIndex) &&
        (source?.abilities ?? []).some((ability) => recordOf(ability, data.picks[unit.pickIndex]!.entryId) === `ability:${id}`),
    )
  // An army rule never reaches an ally, as Inquisitor Draxus leading Skitarii takes no Doctrina
  // Imperatives, unless an army rule gives the unit the army's Faction keyword, as Cults of the
  // Dark Gods does.
  const armyRules = vsArmyRules(loaded, data.catalogueId)
  const allied =
    Boolean(alliedSource(loaded, data.catalogueId, selectedPick.entryId)) && !joinsArmyByRule(loaded, data.catalogueId, sheet.keywords)
  // A rule reaching units only through what datasheets print, as T'au Drones, would repeat on
  // every unit what the wargear's own record says; one that reads any effect is kept.
  const printed = vsPrintedArmyRules(loaded)
  const readsOnlyThroughSheets = (id: string) => {
    const facts = factsOf(id)
    return Boolean(
      printed &&
      !printed.has(id) &&
      facts?.combat &&
      !facts.unreadEffects &&
      facts.combat.leaves.every((leaf) => !leaf.compiled && !leaf.legacy.length && leaf.shown === undefined),
    )
  }
  for (const rule of allied ? [] : armyRules) {
    if (readsOnlyThroughSheets(rule.id)) continue
    const facts = recorded(factsOf(rule.id))
    if (!facts) continue
    // Orders reach any unit an officer chooses, so every unit fields the army's rule and
    // officers' own copies step aside, while a unit or member printing any other army rule reads
    // it there.
    const orders = Boolean(facts.combat?.judging.orders)
    if (!orders && (readsOnSheet(rule.id) || heldByAttached(rule.id))) continue
    add(
      {
        id: `army:${rule.id}`,
        name: rule.name,
        source: 'Army rule',
        description: '',
        scope: orders ? 'unit' : 'detachment',
        vsDataId: rule.id,
      },
      { origin: orders ? 'army' : 'listed' },
      undefined,
      facts,
    )
  }
  const written = options.flatMap((option) => vsDetachmentStratagems(loaded, rules, option.id))
  const overwatch = overwatchOf(loaded, sheet, selectedPick, data.picks, neighbours, recordOf)
  const stratagemFacts = (id: string) => (id === FIRE_OVERWATCH && overwatch ? { combat: overwatch } : factsOf(id))
  // A core Stratagem whose record writes no combat block, as Rapid Ingress's, takes no part,
  // since every list holds it.
  const core = rules.core.flatMap((stratagem) => {
    const vsDataId = currentStratagemId(stratagem.key)
    return stratagemFacts(vsDataId)?.combat ? [{ id: stratagem.key, name: stratagem.name, cp: stratagem.cp, vsDataId }] : []
  })
  for (const stratagem of [...written, ...core]) {
    const recordedFacts = recorded(stratagemFacts(stratagem.vsDataId), (facts) => Boolean(facts.noCombat) && actsOutsideCombat(facts))
    if (recordedFacts === null) continue
    // A Stratagem fights in the phases its effects reach, whatever phase its card is used in, as
    // Black Crusade, used in the Movement phase; one that states no effect is listed in both.
    const reached = recordedPhases(recordedFacts.combat)
    add(
      {
        id: `stratagem:${stratagem.id}`,
        name: stratagem.name,
        source: stratagem.cp === null ? 'Stratagem' : `${stratagem.cp} CP`,
        description: '',
        scope: 'stratagem',
        phases: reached.length ? reached : [...COMBAT_PHASES],
        vsDataId: stratagem.vsDataId,
      },
      { origin: 'listed' },
      undefined,
      recordedFacts,
    )
  }
  for (const option of options) {
    // The catalogue projects a detachment rule's always-on part under the detachment's name.
    const appliedAs = [option.name]
    // VS Data keeps an effect an aura and its granting rule share on the aura's record alone, so
    // neither counts it twice.
    for (const rule of vsDetachmentRecord(loaded, rules, option.id)?.rules ?? []) {
      // A rule held under another Army Faction, as Brood Brothers Auxilia's, does nothing in this
      // list (`vsDetachmentRules`).
      if (outsideArmyFaction(loaded, data.catalogueId, factsOf(rule.id))) continue
      const facts = recorded(factsOf(rule.id))
      if (facts)
        add(
          {
            id: `detachment:${option.id}:${rule.name}`,
            name: rule.name,
            source: option.name,
            description: '',
            scope: 'detachment',
            appliedAs,
            vsDataId: rule.id,
          },
          { origin: 'listed' },
          undefined,
          facts,
        )
    }
  }
}

/**
 * What Fire Overwatch does is read from the abilities of the whole Attached unit, each member of
 * which offers the same choices.
 */
function overwatchOf(
  loaded: LoadedCatalogue,
  sheet: Datasheet,
  selectedPick: RosterPick,
  picks: readonly RosterPick[],
  { attached, others, unitKeywords }: ReturnType<typeof rosterNeighbours>,
  recordOf: RecordOf,
) {
  if (!sheet.profiles.some((profile) => weaponPhase(profile.type) === 'ranged')) return undefined
  const held = [
    { abilities: [...sheet.abilities, ...(sheet.enhancements ?? [])], pick: selectedPick },
    ...others.flatMap(({ unit, source }) =>
      source && attached.includes(unit.pickIndex)
        ? [{ abilities: [...source.abilities, ...source.enhancements], pick: picks[unit.pickIndex]! }]
        : [],
    ),
  ].flatMap(({ abilities, pick }) =>
    abilities.flatMap((ability) => {
      const record = recordOf(ability, pick.entryId)
      return record ? [{ by: ability.name, record, led: pick.attachedTo !== undefined }] : []
    }),
  )
  return overwatchCombat(
    held
      .flatMap(({ by, record, led }) =>
        (vsRecordFactsOf(loaded, record as VsRuleKey)?.overwatchHits ?? [])
          .filter(
            (hit) =>
              (!hit.led || led) && (!hit.keywords || hit.keywords.some((selector) => matchesKeywordSelector(selector, unitKeywords))),
          )
          .map((hit) => ({ ...hit, by })),
      )
      .toSorted((a, b) => b.hitsOn - a.hitsOn || compareText(a.by, b.by)),
  )
}

/**
 * The simulator names a rule as it calculates it, as Be'lakor's record reads its printed "1-6
 * wounds remaining" for 1-7.
 */
function namedForItsRange(rule: CombatRule): CombatRule {
  const printed = /(\d+)[-–](\d+)( wounds remaining)$/i.exec(rule.name)
  if (!printed) return rule
  const ranges = new Set(
    combatRuleChoices(rule).flatMap(({ label }) => {
      const range = woundsRemainingRange(label)
      return range ? [`${range.min}-${range.max}`] : []
    }),
  )
  const [range] = ranges
  if (ranges.size !== 1 || range === `${printed[1]}-${printed[2]}`) return rule
  return { ...rule, name: `${rule.name.slice(0, printed.index)}${range}${printed[3]}` }
}
