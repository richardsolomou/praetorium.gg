import { choiceRuleKey, combatChoiceRule } from '../core/choiceRule'
import { distance } from 'fastest-levenshtein'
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
import type { OverwatchHit, TextFacts } from '../core/textFacts'
import { abilityRecordFacts, vsRecordFactsOf, type VsRuleKey } from './vsDataLegality'
import { actsOutsideCombat } from './vsDataEffects'
import { FEEL_NO_PAIN_FACTS, recordedPhases, UNREAD_COMBAT, withUnreadPlacements } from './vsDataCombat'
import { COMBAT_PHASES, LEGACY_SNAP_SHOOTING, type SnapShootingProfile } from '../core/combat'
import { matchesKeywordSelector } from '../core/keywords'
import { grantLocalKey, titleCaseAbility } from './catalogueAbilityGrants'
import { bearerOnlyIn, NO_READING, recordedCombatText, type CombatFacts } from '../core/combatReading'
import { combatTextKey } from '../core/combatRuleText'
import {
  type CombatRule,
  type CombatRuleJudge,
  type CombatTarget,
  combatRuleChoices,
  combatRuleProjected,
  judgedCombatRule,
  damageStateOf,
  withCombatChoiceAllowances,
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
import { heldWeaponAbilities } from '../core/weaponModes'
import {
  fieldedWeaponModes,
  onVsLines,
  vsCarriersOnBearerLines,
  vsCharacteristicGrants,
  vsDataFiring,
  vsGivenWeaponProfile,
} from './vsCarrierProfiles'
import type { Datasheet } from '../contracts/catalogue'
import type { LoadedCatalogue } from './catalogueIndex'
import { detachmentKeywordsIn, unmetKeywordsAt, withoutUnmet } from './fieldedKeywords'
import { describeDatasheetAbilities, grantedArmyRuleOf } from './datasheetDescriptions'
import { routeSlug } from '../core/slug'
import { abilitySummaryRecords } from './abilitySummaryRecords'
import { buildRosterPick, leadsInList, placedUnits, rosterDatasheetContext } from './rosterDatasheetContext'
import { vsDefinitionsOf, vsOwnSelections, vsPickKeywords, vsPickModelKeywords } from './vsDataBuild'
import { vsLinkedAbilities, type VsRoster } from '../core/vsDataRoster'
import { vsOnlyCarriers, vsOnlyEntryNamed, vsOnlyJoiners, vsOnlyLines, vsOnlySaves, vsOnlySheet, vsReleaseOf } from './vsOnlySheet'
import { withCustomLines } from './customLines'
import { customAbilityRules } from '../core/customAbilityRules'
import { withSaves } from './vsDataSaves'
import { vsFirstPickOf } from './vsDataPicks'
import { weaponEnhancementBearer, withWeaponUpgrade, type WeaponBearerContext } from './weaponUpgrade'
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
  /** Absent where none, as in a device's frozen answer from before it was read. */
  battleChoicePicks?: BattleChoicePick[]
  stratagemChoicePicks?: StratagemChoicePick[]
}
const datasheetReadOf = (loaded: LoadedCatalogue, combatant: ReturnType<typeof foughtCombatant>): DatasheetCombatant | null => {
  if (!combatant) return null
  return {
    ...combatant,
    weaponAbilityRules: weaponAbilityRulesIn(loaded),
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
type SheetAbility = Datasheet['abilities'][number]
const wordedFeelNoPain = (ability: SheetAbility) =>
  ability.kind === 'core' &&
  !ability.grantLocalId &&
  !ability.core?.models &&
  (ability.conditionalFeelNoPain ||
    (ability.core ? ability.core.ability === 'feel-no-pain' : /^feel\s+no\s+pain\b/.test(normalizeCombatKeyword(ability.name))))

function calculatesFeelNoPain(ability: SheetAbility, rules: readonly CombatRule[]) {
  const { conditionalFeelNoPain: grant, grantSources } = ability
  if (!grant || !grantSources?.length) return false
  return grantSources.every(({ record, pickIndex }) => {
    const key = `ability:${record}`
    const effects = rules
      .filter((rule) => (rule.choiceRuleRecord ?? `ability:${rule.vsDataId}`) === key && rule.ownerPick === pickIndex)
      .flatMap((rule) => combatRuleChoices(rule).flatMap((choice) => choice.effects.filter(({ role }) => role === 'defender')))
    return grant.against?.length
      ? grant.against.every((against) =>
          effects.some(
            (effect) => (against === 'psychic-attacks' ? effect.psychicFeelNoPain : effect.mortalFeelNoPain) === grant.threshold,
          ),
        )
      : effects.some(({ feelNoPain }) => feelNoPain === grant.threshold)
  })
}

/**
 * As a second Order: each allowance from the unit's or its leaders' own records, matched to the
 * category of options it widens.
 */
function battleChoiceAllowancesFor(
  combatant: { selected: Datasheet; rules: CombatRule[]; companions: { selected: Datasheet; rules: CombatRule[] }[] },
  loaded: Pick<LoadedCatalogue, 'vsRoster'>,
): BattleChoiceAllowance[] {
  const stated = [combatant.selected, ...combatant.companions.map((member) => member.selected)].flatMap((sheet) =>
    [...sheet.abilities, ...(sheet.enhancements ?? [])].flatMap(
      (ability) => abilityRecordFacts(loaded, ability, sheet.id)?.battleChoiceAllowances ?? [],
    ),
  )
  if (!stated.length) return []
  const offered = uniqueBy(
    [...combatant.rules, ...combatant.companions.flatMap((member) => member.rules)].map(combatChoiceRule),
    choiceRuleKey,
  ).map((target) => {
    const facts = target.ruleRecord ? vsRecordFactsOf(loaded, target.ruleRecord as VsRuleKey) : undefined
    return { target, options: (facts?.offeredOptions ?? []).map((options) => options.toLowerCase()) }
  })
  return allowancesWhile(stated, combatant.companions.length > 0).map((allowance) => {
    const targets = offered
      .filter(({ target, options }) =>
        allowance.menuTargets
          ? allowance.menuTargets.some(({ ruleRecord }) => target.ruleRecord === ruleRecord)
          : options.includes(allowance.options.toLowerCase()),
      )
      .map(({ target }) => target)
    return { ...allowance, rules: targets.map(({ rule }) => rule), targets }
  })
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
 * Fields the weapon a bought Enhancement gives to its bearer, unless the model already carries it.
 */
export function withEnhancementWeapons(
  loaded: Pick<LoadedCatalogue, 'vsRoster' | 'keywords'>,
  pick: RosterPick,
  armed: { sheet: Datasheet; carriers: CombatCarrier[] },
  context?: WeaponBearerContext,
): { sheet: Datasheet; carriers: CombatCarrier[] } {
  const enhancement = pick.vs?.enhancement
  if (!enhancement) return armed
  const typed = vsRecordFactsOf(loaded, `ability:${enhancement}`)?.givenWeapon
  if (!typed) return armed
  const bearer = weaponEnhancementBearer(enhancement, armed.carriers, context)
  if (bearer < 0) return armed
  // VS Data may spell a weapon it arms the bearer with otherwise, as Thief of Secrets for BSData's
  // The Thief of Secrets.
  const held = new Set(armed.carriers[bearer]?.weapons.map((weapon) => vsWeaponKey(weapon.name)))
  if (held.has(vsSpelledKey(typed.weapon, held))) return armed
  const profile = vsGivenWeaponProfile(`given:${enhancement}`, typed, loaded.keywords ?? [])
  const weapon = { name: typed.weapon, count: 1, profileIds: [profile.id] }
  const carriers = armed.carriers.map((carrier, at) => (at === bearer ? { ...carrier, weapons: [...carrier.weapons, weapon] } : carrier))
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
 * Crucible weapon modes in catalogue snapshots before VS Data v1.15.0 use printed ability names.
 * Stored and downloaded construction carries the numeric version from its release manifest.
 * Keep this while players can still field those snapshots.
 */
function legacyPrintedModeAvailable(loaded: LoadedCatalogue, unit: string, held: Datasheet['abilities']) {
  const version = /^(\d+)\.(\d+)\.\d+$/.exec(loaded.vsRoster?.construction.release ?? '')
  if (!version) return undefined
  const major = Number(version[1])
  if (major > 1 || (major === 1 && Number(version[2]) >= 15)) return undefined
  const decided = decidedBy(loaded, unit)
  return (profile: SheetProfile) => {
    const ability = profile.name.match(/\(([^)]+)\)\s*$/)?.[1]
    return !ability || !decided({ name: ability }) || held.some((entry) => sameAbility(entry.name, ability))
  }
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
  const profiles = byId(fielded.sheet.profiles)
  const modeAt = (weapon: CarriedWeapon, id: string) => {
    const modes = order.modes(weapon.wargear?.[0] ?? '')
    const at = modes.indexOf(profiles.get(id)?.baseProfile ?? id)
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
  roster: VsRoster,
) {
  const { entryId, custom } = pick
  const lines = built && vsOnlyLines(loaded, catalogueId, entryId, built.unit.unit, custom)
  if (!sheet || !lines) return { sheet, carriers }
  // A custom unit fights on its changed stats, wherever its lines are read (`withCustomLines`).
  const index = withCustomLines(loaded.vsProfiles, custom)
  // Its panel reads its lines by its unit's own entry (`vs:<unit>`) too, where a Legends or
  // Crucible datasheet's entry keeps to the printed datasheet (`battleFromDatasheet`).
  const linesEntry = `${VS_ONLY_ENTRY}${built.unit.unit}`
  const fired = vsDataFiring(index, catalogueId, linesEntry, carriers, loaded.vsRoster?.facts)
  const bearer = pick.vs?.enhancement ? { definitions: vsDefinitionsOf(vsReleaseOf(loaded, built)), roster, unit: built.unit } : undefined
  const armed = withEnhancementWeapons(
    loaded,
    pick,
    {
      sheet: loadoutSheet(sheet, fired.weapons, fired.carriers),
      carriers: vsCarriersOnBearerLines(fired.carriers, sheet.profiles),
    },
    bearer,
  )
  const onLines = onVsLines(index, catalogueId, linesEntry, armed, vsCharacteristicGrants(loaded))
  const { sheet: own } = onLines
  const armedCarriers = fieldedWeaponModes(
    own.profiles.filter(isWeaponProfile),
    onLines.carriers,
    heldWeaponAbilities(own.abilities),
    legacyPrintedModeAvailable(loaded, built.unit.unit, own.abilities),
  )
  const printed = inPrintedOrder({ sheet: own, carriers: armedCarriers }, vsPrintedOrder(loaded, built.unit.unit))
  const lined = withWeaponUpgrade(loaded, pick.vs?.enhancement, printed, bearer)
  // Each model stands on its own line (`vsOnlyCarriers`).
  return { ...lined, carriers: vsOnlyCarriers(lines, lined.carriers, lined.sheet.profiles) }
}

type AbilityNamed = Pick<Datasheet['abilities'][number], 'name'> & Partial<Pick<Datasheet['abilities'][number], 'id' | 'vsDataId'>>

/**
 * For an ability VS Data links to the unit, the catalogue's default is no fallback where a choice
 * leaves it off.
 */
function decidedBy(loaded: LoadedCatalogue, unit: string) {
  const definitions = vsDefinitionsOf(loaded)
  const links = loaded.vsRoster?.abilities
  const linked = definitions ? vsLinkedAbilities(definitions, unit) : new Set<string>()
  let names: string[] | undefined
  return (ability: AbilityNamed) => {
    if (ability.vsDataId && linked.has(ability.vsDataId)) return true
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
    context.vsRoster,
  )
  const described = describeDatasheetAbilities(loaded, selectedPick.catalogueId ?? data.catalogueId, fielded.sheet, rules)
  if (!described) return null
  const sheet: Datasheet = { ...withVsKeywords(loaded, data, context, data.pickIndex, described), combatPickIndex: data.pickIndex }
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
        context.vsRoster,
      )
      const read = describeDatasheetAbilities(loaded, pick.catalogueId ?? data.catalogueId, member.sheet, rules)
      if (!read) return unavailable()
      const selected: Datasheet = { ...withVsKeywords(loaded, data, context, pickIndex, read), combatPickIndex: pickIndex }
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
  const combatant = vsOnlySaved(loaded, data.catalogueId, selectedPick, selectedUnit?.vs, {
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
  const battleChoiceAllowances = battleChoiceAllowancesFor(combatant, loaded)
  return {
    ...combatant,
    rules: withCombatChoiceAllowances(combatant.rules, battleChoiceAllowances),
    companions: combatant.companions.map((member) => ({
      ...member,
      rules: withCombatChoiceAllowances(member.rules, battleChoiceAllowances),
    })),
    battleChoiceAllowances,
  }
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
  // Each pick reads what its VS Data pick holds, as the list's price check does.
  const selections = data.picks.map((pick, index) => {
    const vs = context.vsUnits[index]
    return vs && vsOwnSelections(loaded, pick.entryId, vs)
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

const DAEMONIC_ALLEGIANCE_RULES = new Set([
  'ability:chaos-daemons.daemon-prince-of-chaos.daemonic-allegiance',
  'ability:chaos-daemons.daemon-prince-of-chaos-with-wings.daemonic-allegiance',
  'ability:chaos-space-marines.heretic-astartes-daemon-prince.daemonic-allegiance',
  'ability:chaos-space-marines.heretic-astartes-daemon-prince-with-wings.daemonic-allegiance',
])

function withAllegianceDefault(rule: CombatRule, allegiance: string | undefined): CombatRule {
  const reading = rule.reading
  const compiled = reading?.compiled
  if (!allegiance || !reading || !compiled || !DAEMONIC_ALLEGIANCE_RULES.has(rule.choiceRuleRecord ?? '')) return rule
  // The list resolves the allegiance by ID. The published combat alternatives name it as an option.
  const chosen = compiled.choices.findIndex(
    (choice) =>
      choice.option !== undefined &&
      combatTextKey(choice.option) === combatTextKey(allegiance) &&
      choice.conditionParts?.every(({ kind }) => kind === 'option'),
  )
  return chosen < 0 ? rule : { ...rule, reading: { ...reading, compiled: { ...compiled, defaultChoice: chosen + 1 } } }
}

const targeted = new WeakMap<CombatTarget, CombatFacts>()
/** The same object at each read, as a unit's rules are kept by it. */
const forTarget = (combat: CombatFacts, target: CombatTarget) =>
  remember(targeted, target, () => ({ ...combat, judging: { ...combat.judging, target } }))

const FIRE_OVERWATCH = 'core.fire-overwatch'
const LEGACY_OVERWATCH_TARGET = { excluded: ['titanic'], allowed: [] }

/** The best Hit roll its members' abilities always give, then each better one under a condition the player confirms. */
function overwatchCombat(
  profile: SnapShootingProfile,
  target: CombatTarget,
  hits: readonly (OverwatchHit & { by: string })[],
): CombatFacts {
  const always = Math.min(profile.hitsOn, ...hits.flatMap(({ hitsOn, when, more }) => (when || more ? [] : [hitsOn])))
  const label = (hitsOn: number) => (hitsOn === 6 ? 'Hits on 6s' : `Hits on ${hitsOn}+`)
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
    effects: [
      {
        role: 'attacker' as const,
        phases: ['ranged' as const],
        options: { snapShooting: choice.hitsOn, snapShootingRange: profile.range },
      },
    ],
  }))
  return {
    judging: { target },
    readings: UNREAD_COMBAT.readings,
    leaves: [{ compiled: { choices, defaultChoice: 0 }, legacy: [], legacyDefault: 0, roles: ['attacker'] }],
  }
}

/** VS Data's shared record of each core ability, as `ability:core.stealth`. */
const CORE_RECORD = 'ability:core.'
type RuleRead = [rule: CombatRule, judge: Pick<CombatRuleJudge, 'origin' | 'attached' | 'printedOn'>, vsFacts?: TextFacts]
/**
 * The VS Data record of a datasheet's ability. Every sheet is built from VS Data, which names each
 * ability's record by its id, so a copy is matched by that id alone, never by a name alike.
 */
const recordOf = (ability: Pick<Datasheet['abilities'][number], 'vsDataId' | 'core'>): VsRuleKey | undefined =>
  ability.vsDataId
    ? `ability:${ability.vsDataId}`
    : ability.core?.ability === 'damaged' && ability.core.record?.kind === 'core-ability'
      ? 'core-ability:damaged'
      : undefined

function sharedDamagedFacts(wounds: number, label: string, facts: TextFacts | undefined): TextFacts | undefined {
  const modifier = facts?.damagedHitModifier
  if (modifier === undefined) return facts
  const choice = {
    label,
    woundsRemaining: { min: 1, max: wounds, only: true as const },
    effects: [{ role: 'attacker' as const, phases: [...COMBAT_PHASES], options: { hitModifier: modifier } }],
  }
  return {
    ...facts,
    combat: {
      ...UNREAD_COMBAT,
      leaves: [{ compiled: { choices: [choice], defaultChoice: 0 }, legacy: [], legacyDefault: 0, roles: ['attacker'] }],
    },
  }
}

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
  const conditionalDefences = new Map<string, SheetAbility>()
  const { attached, others, unitKeywords } = neighbours
  const supportKeywords: CombatRuleJudge['supportKeywords'][number][] = [{ keywords: sheet.keywords }]
  const selectedUnit = context.unitSelections.find((unit) => unit.pickIndex === data.pickIndex)
  const models = selectedUnit?.models
  const build = selectedUnit?.vs
  const allegiance = build?.unit.allegiance
    ? vsDefinitionsOf(vsReleaseOf(loaded, build))?.get('allegiance', build.unit.allegiance)?.name
    : undefined
  // A choice of the unit's own rules can need some wargear, which each line's carried pieces
  // settle.
  const vsCarriers = context.vsUnits[data.pickIndex!]?.carriers
  const carried = vsCarriers && carriedWargear(vsCarriers)
  /** `vsFacts` stand for an ability the catalogue prints no text for. */
  const judgedOf = (...[rule, judge, vsFacts]: RuleRead): CombatRule | null => {
    // An Attached unit has every keyword of its units (core rule `keywords-in-attached-units`), but
    // its models gain none (`partialKeywords`), so an effect for every model with a keyword, and an
    // Order, still read this member's own.
    const keywords = judge.origin === 'army' ? sheet.keywords : unitKeywords
    const partialKeywords = [
      ...(sheet.modelKeywords ?? []).flatMap((group) => group.keywords),
      ...keywords.filter((keyword) => !sheet.keywords.includes(keyword)),
    ]
    const targets = vsFacts?.choicePicks?.filter(({ ruleRecord }) => ruleRecord !== undefined)
    const placed: CombatRule = {
      ...rule,
      ...(targets?.length ? { choiceTargets: targets.map(({ rule: name, ruleRecord }) => ({ rule: name, ruleRecord })) } : {}),
      ...(vsFacts?.recordsUnitOption ? { recordsUnitOption: true } : {}),
      ...(vsFacts?.requiresOption ? { requiresOption: vsFacts.requiresOption } : {}),
      appliedDefences: (['save', 'invulnerable-save', 'toughness'] as const).filter(
        (kind) =>
          modelProfiles.length &&
          modelProfiles.every((profile) =>
            profile.values.some((value) => datasheetCharacteristicKind(value.name) === kind && combatRuleProjected(rule, value)),
          ),
      ),
      models,
      ...(partialKeywords.length ? { partialKeywords } : {}),
      ...(carried && judge.origin === 'own' ? { carried } : {}),
    }
    // `supportKeywords` fills as the roster is read, so it is passed by reference.
    const placement: CombatRuleJudge = { ...judge, keywords, unitKeywords, supportKeywords }
    const recorded = vsFacts?.combat
    // A rule no record states combat for does something unknown, which the simulator lists as not
    // calculated. Only its explicit grants contribute effects.
    if (recorded === undefined) return { ...placed, keywords: sheet.keywords, unrecorded: true, reading: NO_READING }
    const judged = judgedCombatRule(
      recorded === UNRECORDED_COMBAT ? { ...placed, unrecorded: true } : placed,
      placement,
      recordedCombatText(recorded, judge.origin === 'support'),
    )
    if (!judged) return null
    const ownBearer =
      judge.origin === 'own' &&
      rule.choiceRuleRecord &&
      (recorded?.judging.reachesAttached || recorded?.judging.recipient) &&
      bearerOnlyIn(recorded)
    const read = ownBearer ? { ...judged, ownBearer: true as const } : judged
    return namedForItsRange(judge.origin === 'own' ? withAllegianceDefault(read, allegiance) : read)
  }
  let listed: ReturnType<Projection['judged']['get']>
  const add = (...read: RuleRead) => {
    const [rule, { origin }, facts] = read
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
  // A rule with no name of its own to read by shows the first record its words print, whoever's it
  // is, so `abilitySummaryRecords` names the one that reads it as its own.
  const summaryRecordOf = abilitySummaryRecords(loaded, rules, data)
  /**
   * A chip starred beside its condition stands for no record: its granting rule applies it while
   * the condition holds, where a record read by the chip's name would apply it always.
   */
  const legacyNamedRecordOf = (ability: (typeof sheet.abilities)[number]): VsRuleKey | undefined => {
    if (ability.condition && ability.name.endsWith('*')) return undefined
    const armyRule = grantedArmyRuleOf(loaded, selectedPick.catalogueId ?? data.catalogueId, ability)
    if (armyRule) return `ability:${armyRule}`
    return ability.kind === 'core' ? `ability:core.${routeSlug(ability.name.replace(/\*$/, ''))}` : undefined
  }
  const namedRecordOf = (ability: (typeof sheet.abilities)[number]): VsRuleKey | undefined => {
    if (ability.grantLocalId) return undefined
    if (ability.grantRecord)
      return !ability.condition && (ability.factionAbility || ability.grantRecord.startsWith('core.'))
        ? `ability:${ability.grantRecord}`
        : undefined
    return legacyNamedRecordOf(ability)
  }
  const summaryOf = (ability: Pick<(typeof sheet.abilities)[number], 'id' | 'name' | 'vsDataId' | 'kind'>, pick: RosterPick) => {
    const own = summaryRecordOf(ability, pick)
    return own ? { summaryVsDataId: own } : {}
  }
  const linkedSlotsRead = new Set<VsRuleKey>()
  for (const ability of [...sheet.abilities, ...(sheet.enhancements ?? [])]) {
    // A linked weapon ability's definition only explains what the unit's own rules and weapons give
    // (`weaponRule`).
    if (ability.weaponRule) continue
    const record = recordOf(ability)
    if (ability.core?.record?.kind === 'ability' && record) {
      if (linkedSlotsRead.has(record)) continue
      linkedSlotsRead.add(record)
    }
    const stated = record ? vsRecordFactsOf(loaded, record) : undefined
    const facts =
      record === 'core-ability:damaged' && ability.core?.ability === 'damaged'
        ? sharedDamagedFacts(ability.core.wounds, ability.name, stated)
        : stated
    // A datasheet's copy of an army rule holds only under the Army Faction its record names, as a War
    // Dog's Harbingers of Dread in a Chaos Knights list; copies a Detachment grants regardless link
    // no record, so they are unaffected.
    if (outsideArmyFaction(loaded, data.catalogueId, facts)) continue
    // Carriers hold wargear abilities by this id; a typed core ability prints no words, so it reads
    // by VS Data's shared record, except a Feel No Pain, which has none.
    const core =
      ability.core?.ability ??
      (ability.kind === 'core' && ability.id.startsWith('core-ability:') ? ability.id.slice('core-ability:'.length) : undefined)
    const typedCore = !record && !ability.description && core ? vsRecordFactsOf(loaded, `ability:core.${core}`) : undefined
    const namedRecord = !record && !ability.description && !typedCore && !ability.conditionalFeelNoPain ? namedRecordOf(ability) : undefined
    const choiceRecord = record ?? namedRecord
    const coreRecord = typedCore ? `${CORE_RECORD}${core}` : choiceRecord
    const vsFacts = record ? (facts ?? {}) : (typedCore ?? (namedRecord ? vsRecordFactsOf(loaded, namedRecord) : undefined))
    // VS Data's shared Feel No Pain record names the rule but states no combat.
    const named = ability.description || vsFacts?.combat || !wordedFeelNoPain(ability) ? undefined : FEEL_NO_PAIN_FACTS
    if (!ability.description && !vsFacts && !named) continue
    if (named && ability.conditionalFeelNoPain) conditionalDefences.set(`unit:${ability.id}`, ability)
    const grants = named ? [] : (vsFacts?.abilityGrants?.grants ?? [])
    add(
      {
        id: `unit:${ability.id}`,
        ownerPick: data.pickIndex!,
        name: ability.name,
        source: sheet.name,
        description: ability.description ?? '',
        scope: 'unit',
        ...(choiceRecord ? { choiceRuleRecord: choiceRecord } : {}),
        ...(coreRecord?.startsWith(CORE_RECORD) ? { coreAbility: coreRecord.slice(CORE_RECORD.length) } : {}),
        ...summaryOf(ability, selectedPick),
        ...(ability.kind === 'upgrade' && ability.source ? { appliedAs: [ability.source] } : {}),
        // VS carriers hold wargear abilities by the sheet's id, so its bearer-only effects reach its
        // bearers alone.
        ...(ability.kind === 'wargear' ? { heldBy: ability.id } : {}),
        // A Feel No Pain is applied by its typed roll or its name (`feelNoPainRoll`), and one
        // limited to some models or to the leader reaches those models alone.
        included:
          (!ability.core?.models && feelNoPainRoll(ability) !== null) ||
          grants.some(
            (grant) =>
              !grant.localId &&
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
      named ?? (ability.vsDataId ? ownRecordFacts(facts) : vsFacts),
    )
  }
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
    candidates.push({ ...rule, ownerPick: data.pickIndex!, keywords: sheet.keywords, models })
  for (const { unit, vs, source } of others) {
    if (source) supportKeywords.push({ keywords: source.keywords, ...(sourcePicks ? { pick: unit.pickIndex } : {}) })
    const leads = attached.includes(unit.pickIndex)
    // Bearer-only effects stay with the custom member (`withBearerEffects`).
    if (leads && source)
      for (const rule of customAbilityRules(data.picks[unit.pickIndex]!.custom, source.name, ownerOf(unit.pickIndex), true))
        candidates.push({
          ...rule,
          ownerPick: unit.pickIndex,
          sharedByMember: true,
          keywords: sheet.keywords,
          models,
          ...(sourcePicks ? { sourcePicks: [unit.pickIndex] } : {}),
        })
    for (const ability of [...(source?.abilities ?? []), ...(source?.enhancements ?? [])]) {
      if (ability.kind === 'core' || ability.kind === 'faction') continue
      const record = recordOf(ability)
      const stated = vs && record ? vsRecordFactsOf(loaded, record) : undefined
      const vsFacts = stated?.combat ? stated : undefined
      if (!ability.description && !vsFacts) continue
      add(
        {
          id: `roster:${ability.id}`,
          ownerPick: unit.pickIndex,
          ...(leads ? { sharedByMember: true } : {}),
          name: ability.name,
          source: source!.name,
          description: ability.description ?? '',
          scope: 'nearby',
          ...(record ? { choiceRuleRecord: record } : {}),
          ...summaryOf(ability, data.picks[unit.pickIndex]!),
          ...(ability.kind === 'upgrade' && ability.source ? { appliedAs: [ability.source] } : {}),
          ...(sourcePicks ? { sourcePicks: [unit.pickIndex] } : {}),
        },
        // A leader's rule asks of the unit they make, as whether it holds a Cult Demagogue, which
        // the led unit's sheet holds no keyword for.
        { origin: 'support', attached: leads },
        vsFacts,
      )
    }
  }
  if (rules) addListedRules(loaded, rules, { data, sheet, neighbours, candidates, add })
  const read = candidates.filter((rule) => {
    const chip = conditionalDefences.get(rule.id)
    return !chip || !calculatesFeelNoPain(chip, candidates)
  })
  // A freeze keeps every unit's judged copy, as a read keeps one by its ID only once the fallen
  // units' copies are left out (`frozenCombatants`).
  return sourcePicks ? read : [...byId(read).values()]
}

/** Adds the army, Detachment and Stratagem rules the unit can use, after its own and its neighbours'. */
function addListedRules(
  loaded: LoadedCatalogue,
  rules: LoadedRules,
  {
    data,
    sheet,
    neighbours,
    candidates,
    add,
  }: {
    data: RosterData
    sheet: Datasheet
    neighbours: ReturnType<typeof rosterNeighbours>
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
  const grantsHeld = (id: string, facts: TextFacts) =>
    facts.noCombat &&
    facts.fightBlocks?.join() === 'grants' &&
    !facts.unreadEffects &&
    !facts.pickedGrants &&
    Boolean(facts.abilityGrants?.grants.length) &&
    facts.abilityGrants!.grants.every((grant) => {
      if (grant.localId) {
        const key = grantLocalKey(vsAbilityId(id), grant)
        return sheet.abilities.some((ability) => ability.grantLocalId === key)
      }
      const given = 'written' in grant ? grant.written : grant.name
      return 'keyword' in grant && grant.keyword
        ? sheet.keywords.some((keyword) => same(keyword, given))
        : sheet.abilities.some((ability) => !ability.grantLocalId && same(ability.name, given))
    })
  // A Stratagem is left out only by VS Data's own word (`noCombat`), so one that slows or exposes
  // an enemy stays listed as not calculated.
  const recorded = (
    id: string,
    facts: TextFacts | undefined,
    leftOut = actsOutsideCombat,
  ): (TextFacts & { combat: CombatFacts }) | null => {
    if (!facts) return { combat: UNRECORDED_COMBAT }
    if (leftOut(facts) || grantsHeld(id, facts)) return null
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
        attached.includes(unit.pickIndex) && (source?.abilities ?? []).some((ability) => recordOf(ability) === `ability:${id}`),
    )
  // An army rule never reaches an ally, as Inquisitor Draxus leading Skitarii takes no Doctrina
  // Imperatives, unless an army rule gives the unit the army's Faction keyword, as Cults of the
  // Dark Gods does.
  const armyRules = vsArmyRules(loaded, data.catalogueId)
  // Titans get Super-heavy Walker from their datasheets. Keep the simulator's existing rule key
  // when the datasheet declares it, as saved battles can hold the army rule ID.
  const walker = 'shared.super-heavy-walker'
  const unitRecord = sheet.vsUnitId ? vsDefinitionsOf(loaded)?.get('unit', sheet.vsUnitId) : undefined
  if (unitRecord?.data.armyRules?.includes(walker) && !armyRules.some(({ id }) => id === walker)) {
    armyRules.push({ id: walker, name: loaded.vsRoster?.abilities?.names[walker] ?? walker })
  }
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
    const facts = recorded(rule.id, factsOf(rule.id))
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
      facts,
    )
  }
  const written = options.flatMap((option) => vsDetachmentStratagems(loaded, rules, option.id))
  const overwatch = overwatchOf(loaded, sheet, selectedPick, data.picks, neighbours, factsOf(FIRE_OVERWATCH))
  const stratagemFacts = (id: string) => {
    const facts = factsOf(id)
    // The unit-specific reading already carries the card's target.
    return id === FIRE_OVERWATCH && overwatch ? { combat: overwatch, stratagemCombat: facts?.stratagemCombat } : facts
  }
  // A core Stratagem whose record writes no combat block, as Rapid Ingress's, takes no part,
  // since every list holds it.
  const core = rules.core.flatMap((stratagem) => {
    const vsDataId = currentStratagemId(stratagem.key)
    return stratagemFacts(vsDataId)?.combat ? [{ ...stratagem, id: stratagem.key, vsDataId }] : []
  })
  for (const stratagem of [...written, ...core]) {
    const recordedFacts = recorded(
      stratagem.vsDataId,
      stratagemFacts(stratagem.vsDataId),
      (facts) => Boolean(facts.noCombat) && actsOutsideCombat(facts),
    )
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
        ...(stratagem.limit || recordedFacts.stratagemCombat
          ? { stratagem: { limit: stratagem.limit, ...recordedFacts.stratagemCombat } }
          : {}),
      },
      { origin: 'listed' },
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
      const facts = recorded(rule.id, factsOf(rule.id))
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
  card: TextFacts | undefined,
) {
  if (!sheet.profiles.some((profile) => weaponPhase(profile.type) === 'ranged')) return undefined
  const mode = card?.snapShootingRule
  // Older compact releases dropped the link and the core rule's parameters.
  const profile = mode === undefined ? LEGACY_SNAP_SHOOTING : mode && vsRecordFactsOf(loaded, mode)?.snapShootingProfile
  const target = card?.stratagemTarget ?? (mode === undefined ? LEGACY_OVERWATCH_TARGET : undefined)
  if (!target) return UNREAD_COMBAT
  if (!profile) return forTarget(UNREAD_COMBAT, target)
  const held = [
    { abilities: [...sheet.abilities, ...(sheet.enhancements ?? [])], pick: selectedPick },
    ...others.flatMap(({ unit, source }) =>
      source && attached.includes(unit.pickIndex)
        ? [{ abilities: [...source.abilities, ...source.enhancements], pick: picks[unit.pickIndex]! }]
        : [],
    ),
  ].flatMap(({ abilities, pick }) =>
    abilities.flatMap((ability) => {
      const record = recordOf(ability)
      return record ? [{ by: ability.name, record, led: pick.attachedTo !== undefined }] : []
    }),
  )
  return overwatchCombat(
    profile,
    target,
    held
      .flatMap(({ by, record, led }) =>
        (vsRecordFactsOf(loaded, record)?.overwatchHits ?? [])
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
    combatRuleChoices(rule).flatMap((choice) => {
      const range = damageStateOf(choice)
      return range ? [`${range.min}-${range.max}`] : []
    }),
  )
  const [range] = ranges
  if (ranges.size !== 1 || range === `${printed[1]}-${printed[2]}`) return rule
  return { ...rule, name: `${rule.name.slice(0, printed.index)}${range}${printed[3]}` }
}
