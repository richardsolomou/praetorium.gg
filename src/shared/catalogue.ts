import { boughtDetachmentIds } from './rosterDetachments'
import type { CharacteristicChange, PickedGrant, StatChange, TextFacts, UnitKeywordPath, WeaponChange } from '../core/textFacts'
import { datasheetCharacteristicKind, isWrittenInvulnerableSave, withInvulnerableColumn } from '../core/datasheetStructure'
import { abilityKey } from './vsDataAbilities'
import { routeSlug } from '../core/slug'
import { joinKey } from '../core/text'
import { normalizedName, normalizedNameVariants, withoutFactionPrefix } from '../core/name'
import { adjustedCharacteristic } from '../core/combatRules'
import { combatTextKey } from '../core/combatRuleCompiler'
import { combatKeyword, combatKeywordKind, combatKeywordPhraseMatches } from '../core/combatKeywords'
import { countBy, remember, uniqueBy } from '../core/collections'
import type { Selection } from '../core/roster'
import { wargearKey } from '../core/wargearNames'
import { carrierModelProfiles, type CombatCarrier } from '../core/combatLoadout'
import type { ModelLine } from '../core/battle'
import { modelKindLines, modelLineDrafts, unitHeldWargearIn, unitTakenWargearIn } from '../core/modelLines'
import { grantedOutright, readText, type TextFactsByKey } from '../core/textFacts'
import { MODEL_LINES_MAX } from '../core/commands'
import { splitWeaponKeywords } from '../core/ruleReference'
import { reminderKey } from '../core/reminders'
import { matchesKeywordSelector, normalizeKeywordSelector } from '../core/keywords'
import { type LoadedCatalogue } from './catalogueIndex'
import { deploymentAbilities, heldPerModel, onBearers, parsedAbilityGrants } from './catalogueAbilityGrants'
import { grantedDeployment, type GrantedAbility } from './rosterDeployment'
import type { Datasheet } from '../contracts/catalogue'
import { type VsStatValues } from './vsDataProfiles'
import { vsDefinitionsOf, vsUnitIdOf } from './vsDataBuild'
import { vsDataBook, vsRecordFactsOf } from './vsDataLegality'
import { joinsArmyByRule, vsArmyRules } from './detachmentRecords'
import { actingArmyRules, outsideArmyFaction } from './vsDataOffers'
import { inBook } from './vsDataPoints'
import { vsDataRecordOfBsdata } from './vsData'
import type { CoreAbility, VsDataDefinitions } from '../core/vsDataConstruction'
import {
  type BearerShare,
  borneByEveryModel,
  changesByCopies,
  keywordsOf as vsKeywordsOf,
  modelCounts as vsModelCounts,
  type VsRoster,
  type VsRosterUnit,
  vsAbilityBearers,
  vsAbilityShare,
  vsCarriedAbilities,
  vsHeldAbilities,
  vsLinkedAbilities,
} from '../core/vsDataRoster'
import { vsAbilityId, vsBearerLineId, vsHeldCopies } from '../core/vsDataBuild'
import { bearerOnlyIn } from '../core/combatReading'
import { plainQuotes } from '../core/text'
import { compositionLines, unitSize } from './vsDataUnitLines'

export function toughnessOf(profiles: readonly { type: string; values: readonly { name: string; value: string }[] }[]): number | null {
  const values = profiles
    .filter((profile) => profile.type.toLowerCase() === 'unit')
    .flatMap((profile) => profile.values)
    .filter((value) => ['t', 'toughness'].includes(value.name.trim().toLowerCase()))
    .map((value) => Number.parseInt(value.value, 10))
    .filter(Number.isFinite)
  return values.length ? Math.max(...values) : null
}

/**
 * What one model of a datasheet can take, where every model of it takes the same.
 *
 * Null where the profiles disagree, which is a squad built from a sergeant and his
 * veterans: a unit is tracked as one row, so there is no honest single answer and
 * naming one would be wrong for most of the models in it. Null too where nothing
 * states a wounds characteristic at all, and the two are the same answer to whoever
 * is asking — the unit is counted in models instead.
 */
export function woundsOf(profiles: readonly { type: string; values: readonly { name: string; value: string }[] }[]): number | null {
  const values = new Set(
    profiles
      .filter((profile) => profile.type.toLowerCase() === 'unit')
      .flatMap((profile) => profile.values)
      .filter((value) => ['w', 'wounds'].includes(value.name.trim().toLowerCase()))
      .map((value) => Number.parseInt(value.value, 10))
      .filter((value) => Number.isFinite(value) && value > 0),
  )
  return values.size === 1 ? [...values][0]! : null
}

/** The wargear a datasheet's options say the unit has rather than a model, by `wargearKey`. */
function unitHeldWargear(sheet: Datasheet | null, facts: TextFactsByKey | undefined, wargear: readonly { name: string }[]) {
  const held = wargear.map((piece) => piece.name)
  const named = (sheet?.wargearOptions ?? []).flatMap((option) =>
    readText(
      option,
      facts,
      (words) => [...unitHeldWargearIn(words), ...unitTakenWargearIn(words, held)],
      (recorded) => recorded.unitHeldWargear ?? [],
    ),
  )
  return new Set(named.map((name) => wargearKey(name)))
}

/**
 * A unit's models by what they are and carry, which a battle names its casualties by.
 *
 * Nothing for a unit of one kind, and nothing where the lines would not add up to the
 * unit, since a line the player cannot match to a model on the table is worse than
 * counting the unit as a whole. A line's wounds are named only where the unit has
 * no single number for them, such as a Nob among Boyz.
 */
export function modelLinesOf(
  carriers: readonly CombatCarrier[],
  wargear: readonly { name: string; count: number }[],
  models: number,
  sheet: Datasheet | null,
  facts?: TextFactsByKey,
  /** Name each line's wounds even where the sheet's lines agree, as where the catalogue's lines a unit stood on differ. */
  named = false,
): ModelLine[] | undefined {
  const lines = modelLineDrafts(carriers, wargear, unitHeldWargear(sheet, facts, wargear))
  if (lines.length < 2 || lines.length > MODEL_LINES_MAX || lines.reduce((total, line) => total + line.models, 0) !== models)
    return undefined
  const profiles = sheet?.profiles.filter((profile) => profile.type.toLowerCase() === 'unit') ?? []
  const mixed = named || woundsOf(profiles) === null
  return lines.map(({ carriers: [first], ...line }) => {
    const wounds = mixed ? woundsOf(carrierModelProfiles(carriers[first!]!, profiles).map((at) => profiles[at]!)) : null
    return { ...line, ...(wounds === null ? {} : { wounds }) }
  })
}

/**
 * A unit's models by kind as a list writes them down (`modelKindLines`), with what each line carries. Nothing where the
 * lines would not add up to the unit, which the list then writes as wargear it holds.
 */
export function modelKindLinesOf(
  carriers: readonly CombatCarrier[],
  wargear: readonly { name: string; count: number }[],
  models: number,
  sheet: Datasheet | null,
  facts?: TextFactsByKey,
) {
  const lines = modelKindLines(carriers, wargear, unitHeldWargear(sheet, facts, wargear))
  return lines.length && lines.reduce((total, line) => total + line.models, 0) === models ? lines : undefined
}

/** The wounds every model a unit fields has on its sheet: null where they differ, or where a model names no profile. */
export function fieldedWoundsOf(carriers: readonly CombatCarrier[], sheet: Datasheet): number | null {
  const profiles = sheet.profiles.filter((profile) => profile.type.toLowerCase() === 'unit')
  const fielded = carriers.map((carrier) => carrierModelProfiles(carrier, profiles))
  if (fielded.some((at) => !at.length)) return null
  return woundsOf([...new Set(fielded.flat())].map((at) => profiles[at]!))
}

export type DatasheetContext = {
  selections: readonly Selection[]
  unitSelectionIndex?: number
  /** The units that count as this one, by position: a character and what it leads. */
  companions?: readonly number[]
  /** The bodyguard unit among them, by position, which its Leaders join. */
  host?: number
  /**
   * Whether the unit joins that bodyguard unit as a Leader, by the role the list's check gives it in this army: read only
   * where a leader's grant asks, since the role can turn on the unit's keywords in the list.
   */
  leads?: () => boolean
  /**
   * The other units of its attached unit, by their keywords and names, and which is the bodyguard unit, where the caller
   * reads them, as pricing does, in place of `companions`' trees: a unit with no catalogue tree stands only here.
   */
  attachedUnits?: () => readonly { keywords: readonly string[]; names: readonly string[]; host: boolean }[]
  /** The pick's VS Data unit where `vsAtSelection` gives none, as pricing reads it, whose fielded models a grant to some models asks. */
  vsUnit?: VsRosterUnit
  /**
   * The VS Data of the release that built the pick, a saved rules version's where it is kept there, which its fielded
   * models are read in, as its `unitKeywords` are; the list's where absent.
   */
  vsDefinitions?: VsDataDefinitions
  /** The unit's keywords by name, as a pick with no catalogue tree holds them. */
  unitKeywords?: readonly string[]
  /** Each VS pick's VS Data unit by its place in `selections`, whose links decide the abilities it holds (`vsHoldingAt`). */
  vsAtSelection?: Readonly<Record<number, VsRosterUnit>>
  /** The roster those picks stand in, whose faction, Detachments and Warlord decide the keywords each takes. */
  vsRoster?: VsRoster
  /**
   * The list's own book, where the sheet is read with another, as an allied pick's is: the list buys its Detachments, and
   * their rules hold under its Army Faction, by this book.
   */
  listCatalogueId?: string
  /**
   * A sheet the simulator fields, which leaves off the changes VS Data's shown readings make that it applies from the
   * same rules' combat readings (`vsShownChanges`), so a profile printing them would count them twice: every weapon
   * change and a Toughness or Wounds an effect gives, but for one under the option the pick's allegiance takes.
   */
  forCombat?: true
}

/**
 * Whether a pick and every character standing with it are VS picks, which read VS Data's changes alone. A pair one of
 * whose members the catalogue builds reads as the catalogue reads it, whole, until no saved list fields one.
 */
const vsOnlyAt = (context: Pick<DatasheetContext, 'vsAtSelection' | 'companions'>, at: number | undefined) =>
  at !== undefined &&
  Boolean(context.vsAtSelection?.[at]) &&
  (context.companions ?? []).every((companion) => Boolean(context.vsAtSelection?.[companion]))

type ContextualAbilityContext = Pick<
  DatasheetContext,
  | 'selections'
  | 'unitSelectionIndex'
  | 'companions'
  | 'host'
  | 'leads'
  | 'attachedUnits'
  | 'listCatalogueId'
  | 'unitKeywords'
  | 'vsAtSelection'
  | 'vsRoster'
  | 'vsUnit'
  | 'vsDefinitions'
>

/**
 * The names of the abilities a unit holds in its list: its datasheet's own, linked rules and ability profiles alike,
 * unless `ownRules` is false, which keeps only the rules it links because of the list, and those its other selections'
 * profiles and the units leading it give it.
 */
export function contextualAbilityNamesIn(
  loaded: LoadedCatalogue,
  catalogueId: string,
  entryId: string,
  context: ContextualAbilityContext,
  options: { ownRules?: boolean } = {},
): string[] {
  return [...new Set(contextualAbilitiesIn(loaded, catalogueId, entryId, context, options).map(({ name }) => name))]
}

/**
 * The abilities a unit holds in its list (`contextualAbilityNamesIn`), each granted one with the core ability VS Data
 * types for it, as a leader's Deep Strike, so deployment reads its value rather than its name.
 */
export function contextualAbilitiesIn(
  loaded: LoadedCatalogue,
  catalogueId: string,
  entryId: string,
  context: ContextualAbilityContext,
  { ownRules = true }: { ownRules?: boolean } = {},
): GrantedAbility[] {
  // Each pick holds its Detachment's grants by the keywords the list fields it with where the caller gives them, as
  // pricing does: those its Detachments give it included, and a VS pick's as VS Data fields its models.
  const detachmentGrants = () => detachmentDeploymentGrantsIn(loaded, catalogueId, context, context.unitKeywords)
  const distinct = (abilities: readonly GrantedAbility[]) => uniqueBy(abilities, (ability) => JSON.stringify([ability.name, ability.core]))
  // A VS pick has no tree to walk for its own rules: it holds what VS Data's records give it, what it is granted by them
  // at the place it stands in by its own ID (`rosterSelectionOf`), as a leader's rule grants its bodyguard, and what its
  // Detachments give it.
  const removed = new Set(removedAbilitiesIn(loaded, context).map(abilityKey))
  // A unit only VS picks make is granted what VS Data's records say, as its sheet shows (`walk`).
  const vsOnly = vsOnlyAt(context, context.unitSelectionIndex)
  // With no tree, a VS pick holds its own rules by VS Data's records, by the names its sheet prints them under
  // (`vsOnlySheet`), as an Inquisitor's Authority of the Inquisition, which lets it embark with the unit it leads.
  const picked = context.unitSelectionIndex === undefined ? undefined : context.vsAtSelection?.[context.unitSelectionIndex]
  const vsDefinitions = ownRules && picked ? (context.vsDefinitions ?? vsDefinitionsOf(loaded)) : null
  const vsOwn = vsDefinitions ? [...vsHeldAbilities(vsDefinitions, picked!)].map((id) => loaded.vsRoster?.abilities?.names[id] ?? id) : []
  return distinct([
    ...vsOwn.filter((name) => !removed.has(abilityKey(name))).map((name) => ({ name })),
    ...(vsOnly
      ? grantedAbilitiesInAttachedUnit(
          context.unitSelectionIndex,
          context.companions ?? [],
          (at) => vsHoldingAt(loaded, context, at),
          () => vsKeywordNamesAt(loaded, context),
          (at) => vsReferencesAt(loaded, context, at),
        )
      : []),
    // A Detachment's grant counts only where it holds outright: one under a condition is no deployment ability yet.
    ...detachmentGrants().filter(({ name }) => !removed.has(abilityKey(name))),
  ])
}

/**
 * The abilities a VS pick's Enhancement gives the bearer's own unit outright by VS Data's facts, as Mistweave's
 * Infiltrators, which its catalogue tree names only by the Enhancement's name. Only a grant it gives outright counts
 * (`grantedOutright`).
 */
export function vsEnhancementGrantsOf(loaded: LoadedCatalogue, picked: VsRosterUnit): GrantedAbility[] {
  const grants = picked.enhancement ? vsRecordFactsOf(loaded, `ability:${picked.enhancement}`)?.abilityGrants?.grants : undefined
  return (grants ?? []).flatMap((grant) =>
    grantedOutright(grant) ? [{ name: grant.written, ...(grant.core ? { core: grant.core } : {}) }] : [],
  )
}

/**
 * What the wargear a VS pick carries gives its own unit outright by VS Data's facts, as a Marker Drone's Markerlight, which
 * its catalogue tree holds no profile for, and which pricing reads for its deployment abilities, as a Crucible
 * Craftworld Warleader's Cameleoline Cloak gives Infiltrators. Only a grant it gives outright counts (`grantedOutright`),
 * and an ability to its bearer only where every model bears it (`borneByEveryModel`): a Tomb Blade's Shadowloom gives
 * its unit Stealth only where each Tomb Blade carries one, while a keyword, as a Grenade Harness's GRENADES, is the unit's
 * from any model. An ability that holds model by model (`heldPerModel`), as Deadly Demise, shows for the models bearing
 * it where only some do, under the condition that names them (`onBearers`). A keyword is marked as one (`GrantedChip`).
 */
export function vsWargearGrantsOf(loaded: LoadedCatalogue, picked: VsRosterUnit): GrantedChip[] {
  const definitions = vsDefinitionsOf(loaded)
  if (!definitions) return []
  const names = loaded.vsRoster?.abilities?.names
  return [...vsCarriedAbilities(definitions, picked)].flatMap((ability) => {
    const share = vsAbilityShare(definitions, picked, ability)
    return (vsRecordFactsOf(loaded, `ability:${ability}`)?.abilityGrants?.grants ?? []).flatMap((grant) => {
      if (!grantedOutright(grant)) return []
      const partly = grant.recipient === 'bearer' && !grant.keyword && !borneByEveryModel(share)
      if (partly && !heldPerModel(grant.written)) return []
      return [
        {
          id: `granted:${vsAbilityId(ability)}:${abilityKey(grant.written)}`,
          name: grant.written,
          source: names?.[ability] ?? ability,
          description: null,
          kind: 'core' as const,
          ...(grant.core ? { core: grant.core } : {}),
          ...(partly ? { condition: onBearers(share) } : {}),
          ...(grant.keyword ? { keyword: true as const } : {}),
        },
      ]
    })
  })
}

/**
 * A granted ability's chip, marked where what the rule grants is a keyword, as a Marker Drone's MARKERLIGHT, which has no
 * ability text: the datasheet lists one its unit holds outright among its keywords instead (`splitGrantedKeywords`).
 */
type GrantedChip = Datasheet['abilities'][number] & { keyword?: true }

/**
 * Granted chips split into the abilities the sheet shows and the keywords its unit holds outright, each with the rules
 * giving it. A keyword granted under a condition or to some models stays a chip, as the keyword line names neither.
 */
function splitGrantedKeywords(chips: readonly GrantedChip[]): {
  abilities: Datasheet['abilities']
  keywords: Map<string, Set<string>>
} {
  const keywords = new Map<string, Set<string>>()
  const abilities = chips.flatMap(({ keyword, ...chip }) => {
    if (!keyword || chip.condition || chip.models) return [chip]
    keywords.set(chip.name, (keywords.get(chip.name) ?? new Set()).add(chip.source ?? chip.name))
    return []
  })
  return { abilities, keywords }
}

/**
 * The pre-battle picks a unit offers its army through its own abilities, wargear and Enhancements, each with the rule
 * that offers it, as Thunderhawk Insertion's Deep Strike for one GRAVIS, PHOBOS or TACTICUS unit.
 */
export function offeredPicksIn(
  loaded: LoadedCatalogue,
  catalogueId: string,
  entryId: string,
  context: Pick<DatasheetContext, 'selections' | 'unitSelectionIndex' | 'vsAtSelection'>,
): { rule: string; grant: PickedGrant }[] {
  const at = context.unitSelectionIndex
  // A VS pick has no profiles to walk: it offers what the abilities it holds offer, by VS Data's facts, at the place it
  // stands in by its own ID (`rosterSelectionOf`), as Marneus Calgar's Thunderhawk Insertion.
  const holding = at === undefined ? null : vsHoldingAt(loaded, context, at)
  const found = new Map<string, { rule: string; grant: PickedGrant }>()
  for (const { name, facts } of holding?.unshown() ?? [])
    for (const grant of facts?.pickedGrants ?? []) found.set(JSON.stringify([name, grant]), { rule: name, grant })
  return [...found.values()]
}

/** The datasheet's model counts as its VS Data unit fields them, or null where VS Data does not define it. */
export function vsCompositionOf(loaded: LoadedCatalogue, catalogueId: string, entryId: string) {
  const definitions = vsDefinitionsOf(loaded)
  const unitId = vsUnitIdOf(loaded, catalogueId, entryId)
  const unit = unitId ? definitions?.get('unit', unitId) : undefined
  if (!definitions || !unit) return null
  const name = (id: string) => definitions.get('model', id)?.name ?? id
  return compositionLines({
    sizes: unit.data.sizes,
    models: definitions.modelsOf(unit.id).map((model) => ({ name: model.name, min: model.data.min, max: model.data.max })),
    ...(unit.data.defaultModels
      ? { defaultModels: Object.entries(unit.data.defaultModels).map(([id, count]) => [name(id), count] as [string, number]) }
      : {}),
  })
}

/** How many models the datasheet's VS Data unit fields, as its composition lines count them, for pages that print no lines. */
export function vsModelCountOf(loaded: LoadedCatalogue, catalogueId: string, entryId: string) {
  const definitions = vsDefinitionsOf(loaded)
  const unitId = vsUnitIdOf(loaded, catalogueId, entryId)
  const unit = unitId ? definitions?.get('unit', unitId) : undefined
  if (!definitions || !unit) return {}
  const { size, most } = unitSize({ sizes: unit.data.sizes, models: definitions.modelsOf(unit.id).map((model) => model.data) })
  return most > 0 ? { modelCount: `${size} ${most === 1 ? 'model' : 'models'}` } : {}
}

/**
 * The sheet's abilities as its rules version's VS Data release has them where it replaces or adds one, VS Data being
 * the authority for rules and BSData for structure. An ability standing for a record the release retired another into
 * shows that successor's name, keyed by it (`vsDataId`): BSData's Grand Strategist on Imotekh, aliased on its retired
 * record, and Overlord's My Will Be Done, already joined to the new record, both read as Tactical Leader. Each shared
 * rule the release gives the datasheet's unit, and each army rule the unit carries, that no ability stands for or names
 * is added as a faction ability, as Strategic Commander or a World Eaters daemon's Pact of Blood, but an army rule that
 * does nothing in the book's list or only repeats one the sheet prints; and so is each of the unit's own records of a
 * rule it retires others into that none stands for: Tactical Leader on the Overlord with Translocation Shroud, whose My
 * Will Be Done VS Data keeps for an upgrade, so it stays as printed. Each rules version reads only its own release, so a
 * retired one keeps the errata its battles were played with, as its ability joins (`bsdataRecordsIn`) do.
 */
function vsReleasedAbilities(
  loaded: LoadedCatalogue,
  catalogueId: string,
  entryId: string,
  abilities: Datasheet['abilities'],
  removed: (name: string) => boolean,
): Datasheet['abilities'] {
  const roster = loaded.vsRoster
  const links = roster?.abilities
  if (!roster || !links) return abilities
  const successors = new Set(links.successors ?? [])
  const stood = new Set<string>()
  const renamed = abilities.map((ability) => {
    if (ability.kind === 'core') return ability
    const record = ability.vsDataId ?? vsDataAbilityIdOf(loaded, catalogueId, entryId, ability.id)
    if (record) stood.add(record)
    const name = record && successors.has(record) ? links.names[record] : undefined
    return name && record && abilityKey(name) !== abilityKey(ability.name) ? { ...ability, name, vsDataId: record } : ability
  })
  const unit = inBook(roster.units, catalogueId, entryId)
  const named = new Set(renamed.map((ability) => abilityKey(ability.name)))
  const addable = (id: string) => {
    const name = links.names[id]
    return name && !stood.has(id) && !named.has(abilityKey(name)) && !removed(name) ? name : null
  }
  // Only a successor's name marks an own record as one the release added: the others no ability joins are mostly
  // printed under other words, as a Transport or Damaged rule.
  const successorNames = new Set([...successors].map((id) => abilityKey(links.names[id] ?? '')))
  const own = (unit ? (vsDefinitionsOf(loaded)?.get('unit', unit)?.data.abilities ?? []) : []).flatMap((id): Datasheet['abilities'] => {
    const name = addable(id)
    return name && successorNames.has(abilityKey(name))
      ? [{ id: vsAbilityId(id), name, description: null, kind: 'datasheet', vsDataId: id }]
      : []
  })
  // The army rules its datasheet prints (vs-data#359) that act in the book's list (`actingArmyRules`), once, as a VS-only
  // sheet lists them (`vsOnlySheet`): not a Chaos Space Marines book's Berzerkers' Blessings of Khorne.
  const armyRules = actingArmyRules(loaded, catalogueId, (unit && vsDefinitionsOf(loaded)?.get('unit', unit)?.data.armyRules) || [], stood)
  const shared = [...new Set([...(unit ? (links.unitRules?.[unit] ?? []) : []), ...armyRules])].flatMap((id): Datasheet['abilities'] => {
    const name = addable(id)
    return name ? [{ id: vsAbilityId(id), name, description: null, kind: 'faction', vsDataId: id }] : []
  })
  return [...renamed, ...own, ...shared]
}

type Keywords = { keywords: string[]; modelKeywords: NonNullable<Datasheet['modelKeywords']> }

/** The keywords only some of a unit's models have, with the models that have each set. */
export function modelOnlyKeywords(models: readonly { name: string; keywords: string[] }[]): Keywords['modelKeywords'] {
  // Faction keywords are the unit's, though the data links them only on Marneus Calgar and not his Victrix Honour Guard.
  const everyModel = new Set(
    models
      .flatMap((model) => model.keywords)
      .filter((keyword) => /^faction:/iu.test(keyword) || models.every((model) => model.keywords.includes(keyword))),
  )
  const groups = new Map<string, { models: string[]; keywords: string[] }>()
  for (const model of models) {
    const keywords = model.keywords.filter((keyword) => !everyModel.has(keyword))
    if (!keywords.length) continue
    const key = keywords.join('\0')
    const group = groups.get(key) ?? { models: [], keywords }
    group.models.push(model.name)
    groups.set(key, group)
  }
  return [...groups.values()]
}

type GrantedWeaponAbility = { keyword: string; source: string; profileTypes: readonly string[] }
/**
 * A save on the models whose definitions are `originIds`, or, for one VS Data holds that no profile shows, on the profiles
 * named for its carriers (`models`); one only its bearers gain lists them (`bearers`), each kept off a line it shares.
 */
type GrantedInvulnerableSave = {
  value: string
  source: string
  originIds: readonly string[]
  models?: readonly string[]
  /** The VS Data models whose every one holds it, by ID, which lands it on the lines standing for them alone. */
  modelIds?: readonly string[]
  /** The catalogue's own lines for its bearers, by profile ID, where only some of a model's carry what brings it. */
  profileIds?: readonly string[]
  bearers?: readonly BearerGroup[]
}
type BearerGroup = { model: string; modelId?: string; bearers: number; models: number; copies?: number }

/**
 * The book's Detachment options a list buys (`boughtDetachmentIds`), whose VS Data rules alone give its units weapon
 * abilities, characteristics and saves, on a datasheet read from the list as it is stored too.
 */
const boughtOptionIds = (loaded: LoadedCatalogue, catalogueId: string) =>
  new Set(boughtDetachmentIds(loaded, catalogueId, loaded.detachments.get(catalogueId)?.options.map((option) => option.id) ?? []))

/**
 * Every rule VS Data says a Detachment of the list has, with its name and facts and whether its record holds it under
 * another Army Faction than the book's (`outsideArmyFaction`); null where VS Data names it none.
 */
function vsDetachmentRuleRecords(loaded: LoadedCatalogue, catalogueId: string, detachmentId: string) {
  const id = loaded.vsRoster?.detachments[detachmentId]
  const rules = id ? vsDefinitionsOf(loaded)?.get('detachment', id)?.data.rules : undefined
  if (!rules?.length) return null
  return rules.map((rule) => {
    const facts = vsRecordFactsOf(loaded, `ability:${rule}`)
    return {
      id: rule,
      name: loaded.vsRoster?.abilities?.names[rule] ?? rule,
      facts,
      outside: outsideArmyFaction(loaded, catalogueId, facts),
    }
  })
}

/**
 * The rules VS Data says a Detachment of the list has, with their names and facts; null where VS Data names it none. A
 * rule whose record holds it under another Army Faction than the book's (`outsideArmyFaction`) does nothing in this
 * list, so it is left out, though the Detachment still reads by VS Data alone.
 */
export function vsDetachmentRules(loaded: LoadedCatalogue, catalogueId: string, detachmentId: string) {
  return vsDetachmentRuleRecords(loaded, catalogueId, detachmentId)?.flatMap(({ outside, ...rule }) => (outside ? [] : [rule])) ?? null
}

const CHOSEN_ONLY = ' is chosen'

/** A unit as the grants of its list's Detachment rules reach it (`abilitiesFromDetachments`). */
type DetachmentGrantHolder = {
  /** Its keywords, its models' among them, as a rule's selectors match them. */
  keywords: readonly string[]
  /** Whether it stands in an attached unit with others. */
  attached: boolean
  /** The other units of its attached unit: their keywords and names, and which of them is the bodyguard unit. */
  companions: () => readonly DetachmentGrantCompanion[]
  /** Whether it joins its attached unit's bodyguard unit as a Leader, rather than being that unit or supporting it. */
  leads: () => boolean
}
type DetachmentGrantCompanion = { keywords: readonly string[]; names: readonly string[]; host: boolean }

const factionAbilitiesCache = new WeakMap<object, ReadonlySet<string>>()
/**
 * The VS Data abilities a datasheet holds as faction abilities: the shared rules VS Data gives units of their own, as
 * Strategic Commander (`vsReleasedAbilities`), and each faction's army rules, as Battle Focus.
 */
function vsFactionAbilities(loaded: LoadedCatalogue): ReadonlySet<string> {
  const roster = loaded.vsRoster
  if (!roster) return new Set()
  return remember(
    factionAbilitiesCache,
    roster,
    () =>
      new Set([
        ...Object.values(roster.abilities?.unitRules ?? {}).flat(),
        ...(vsDefinitionsOf(loaded)?.all('faction') ?? []).flatMap((faction) => faction.data.armyRules ?? []),
      ]),
  )
}

/**
 * The abilities the rules of the Detachments a list buys give a unit by VS Data's `grants`, as Heralds of the Throne's
 * Fights First reaches ADEPTUS CUSTODES units: a unit's grant reaches the units holding the keywords it names, any unit
 * where it names none, and an attached unit by the keywords of all its units, so a Leader takes what its bodyguard unit
 * is given; a models' grant reaches the unit's models holding its keyword; and a leader's grant reaches a Leader whose
 * bodyguard unit it names. A grant to units the player picks as the battle begins is deployment's own (`pickedGrants`),
 * so it gives none here. One that holds only under its rule's condition or option is starred with that condition, so
 * neither the simulator nor deployment reads it as held. Read by `listCatalogueId`, the list's book, whose Army Faction
 * its rules hold under (`vsDetachmentRules`).
 */
function abilitiesFromDetachments(
  loaded: LoadedCatalogue,
  listCatalogueId: string,
  selections: readonly Selection[],
  holder: () => DetachmentGrantHolder,
): Datasheet['abilities'] {
  const optionIds = boughtOptionIds(loaded, listCatalogueId)
  if (!optionIds.size) return []
  const granting = uniqueBy(
    boughtOptionsIn(selections, optionIds).flatMap((optionId) => vsDetachmentRules(loaded, listCatalogueId, optionId) ?? []),
    (rule) => rule.id,
  ).flatMap(({ id, name, facts }) => {
    // A rule's keyword grants, as BATTLELINE, sit beside its ability grants (`keyword`); the unit's keywords hold those.
    const grants = facts?.abilityGrants?.grants.filter((grant) => !('keyword' in grant && grant.keyword)) ?? []
    return grants.length ? [{ id, name, grants }] : []
  })
  if (!granting.length) return []
  // Reading the unit's keywords is a roster evaluation, so it waits for a rule that grants something, and those of the
  // units it stands with for a grant that asks for them.
  const { keywords, attached, companions, leads } = holder()
  let standing: readonly DetachmentGrantCompanion[] | undefined
  const others = () => (standing ??= attached ? companions() : [])
  const named = (recipients: readonly string[] | undefined, held: readonly string[]) =>
    !recipients?.length || matchesKeywordSelector(recipients.join(', '), held)
  const unitNamed = (recipients: readonly string[] | undefined) =>
    named(recipients, keywords) || (attached && named(recipients, [...keywords, ...others().flatMap((unit) => unit.keywords)]))
  const found = new Map<
    string,
    {
      name: string
      models?: string
      condition?: string
      conditional?: true
      option?: string
      sources: Set<string>
      ids: Set<string>
      records: Set<string | undefined>
      stated: Set<string | undefined>
      cores: Set<string | undefined>
    }
  >()
  for (const rule of granting) {
    const reaching = rule.grants.filter((grant) => {
      if (grant.recipient === 'bearer') return false
      if (grant.recipient === 'leader') return leads() && others().some((unit) => unit.host && named(grant.recipients, unit.keywords))
      if (grant.recipient === 'models' && !matchesKeywordSelector(grant.models, keywords)) return false
      return unitNamed(grant.recipients)
    })
    const beside = reaching.some((grant) => grant.attached || grant.target !== undefined) ? others() : []
    // A counterpart is the keywords of the unit it stands with, never the recipient's own or a datasheet's name, so an
    // unattached unit meets none and a companion named Tech-Priest without the keyword meets none either.
    const references = beside.flatMap((unit) => unit.keywords)
    // VS Data names each ability as printed (`named`), so a deployment ability it grants holds by that name alone, and a
    // name only containing one, as Localised Stealth Projectors, stays whole (`parseAbilityGrants`).
    for (const grant of parsedAbilityGrants({ matched: true, grants: reaching }, attached, [], true, references)) {
      const limited = Boolean(grant.condition || grant.option || grant.conditional)
      // By its whole name, so Protocol (Alpha) and Protocol (Beta) stay two abilities.
      const key = JSON.stringify([
        grant.name.trim().toLowerCase(),
        grant.models?.toLowerCase() ?? '',
        grant.condition ?? '',
        limited,
        grant.option,
      ])
      const granted = found.get(key) ?? {
        name: grant.name,
        models: grant.models,
        condition: grant.condition,
        conditional: grant.conditional,
        option: grant.option,
        sources: new Set(),
        ids: new Set(),
        records: new Set(),
        stated: new Set(),
        cores: new Set(),
      }
      granted.sources.add(rule.name)
      granted.ids.add(rule.id)
      granted.records.add(grant.record)
      granted.stated.add(grant.statedIn)
      granted.cores.add(grant.core && JSON.stringify(grant.core))
      found.set(key, granted)
    }
  }
  return [...found.values()].map(({ name, models, condition, conditional, option, sources, ids, records, stated: statedIn, cores }) => {
    const rules = [...sources].toSorted()
    // VS Data types no words for a further condition, so the chip names the rules whose summaries give it.
    const stated = [condition, option ? `while ${option}${CHOSEN_ONLY}` : conditional && `while ${rules.join(' or ')} applies`]
      .filter(Boolean)
      .join(' ')
    // One rule can give abilities of one name to the whole unit and to some models, or under a condition, each its own
    // chip, so the ID holds the name, models and condition whole, parentheticals included, as they are told apart.
    const scope = JSON.stringify([name, models ?? '', stated])
    // The ability's own record, where every rule giving it links the same one, so its holder's CP gain and its chip read it.
    const record = records.size === 1 ? [...records][0] : undefined
    // Where the ability has no record of its own, the rule whose summary states it, as Master of Wolves states Encircling
    // Jaws: for the chip's text alone, as that record's other facts are the granting rule's.
    const statedBy = !record && statedIn.size === 1 ? [...statedIn][0] : undefined
    const core = stated ? undefined : typedCore(cores)
    return {
      id: ['granted', ...[...ids].toSorted().map(vsAbilityId), abilityKey(name), scope].join(':'),
      name: stated && !name.endsWith('*') ? `${name}*` : name,
      source: rules.join(', '),
      description: null,
      kind: 'core' as const,
      ...(core ? { core } : {}),
      ...(record ? { grantRecord: record } : {}),
      ...(statedBy ? { grantStatedIn: statedBy } : {}),
      ...(record && vsFactionAbilities(loaded).has(record) ? { factionAbility: true as const } : {}),
      ...(models ? { models } : {}),
      ...(stated ? { condition: stated } : {}),
    }
  })
}

type DetachmentGrantContext = Pick<
  DatasheetContext,
  | 'selections'
  | 'unitSelectionIndex'
  | 'companions'
  | 'host'
  | 'leads'
  | 'attachedUnits'
  | 'listCatalogueId'
  | 'vsAtSelection'
  | 'vsRoster'
  | 'vsUnit'
  | 'vsDefinitions'
  | 'unitKeywords'
>

/** A keyword as a rule's selectors match it (`matchesKeywordSelector`). */
const selectorKeyword = (keyword: string) => normalizeKeywordSelector(withoutFactionPrefix(keyword))

/**
 * The keywords of each model a VS pick fields, by name: its unit's, as `unitKeywords` gives them where the list reads
 * them, and its own. A unit holds every keyword of its models, so one only a model's record gives counts for that model
 * alone, as a Tech-Priest's among troopers.
 */
function vsFieldedModelKeywords(
  definitions: VsDataDefinitions | null | undefined,
  picked: VsRosterUnit,
  unitKeywords?: readonly string[],
): string[][] {
  const record = definitions?.get('unit', picked.unit)
  if (!definitions || !record) return []
  // VS Data fields a model the pick leaves out at its minimum (`modelCounts`).
  const counts = vsModelCounts(definitions, picked)
  const fielded = definitions.modelsOf(picked.unit).filter((model) => (counts.get(model.id) ?? 0) > 0)
  const printed = new Set((record.data.keywords ?? []).map(selectorKeyword))
  const modelOnly = new Set(
    fielded.flatMap((model) => (model.data.keywords ?? []).map(selectorKeyword)).filter((keyword) => !printed.has(keyword)),
  )
  const unit = (unitKeywords ?? record.data.keywords ?? []).map(selectorKeyword).filter((keyword) => !modelOnly.has(keyword))
  return fielded.map((model) => [...unit, ...(model.data.keywords ?? []).map(selectorKeyword)])
}

/** A VS pick's keywords in its list, by name, its unit's and its fielded models', and its name, as an attached unit's are read. */
function vsCompanionOf(
  loaded: LoadedCatalogue,
  context: Pick<DatasheetContext, 'vsRoster'>,
  picked: VsRosterUnit,
  unitKeywords?: readonly string[],
  definitions = vsDefinitionsOf(loaded),
) {
  const record = definitions?.get('unit', picked.unit)
  if (!definitions || !record) return null
  const unit = unitKeywords ?? (context.vsRoster ? vsKeywordsOf(definitions, context.vsRoster, picked) : undefined)
  return {
    keywords: [...new Set(vsFieldedModelKeywords(definitions, picked, unit).flat())],
    names: [normalizeKeywordSelector(record.name)],
  }
}

/**
 * The abilities the list's Detachment rules give the unit a datasheet context reads (`abilitiesFromDetachments`): a VS
 * pick's by the keywords VS Data fields it with, its models' among them; another's by those its catalogue tree holds, or
 * by `keywords`, by name, where given, as a pick with no catalogue tree is read.
 */
function detachmentGrantsIn(loaded: LoadedCatalogue, catalogueId: string, context: DetachmentGrantContext, keywords?: readonly string[]) {
  const at = context.unitSelectionIndex
  const vsPick = (at === undefined ? undefined : context.vsAtSelection?.[at]) ?? context.vsUnit
  if (at === undefined && !keywords && !vsPick) return []
  const companionIndexes = context.companions ?? []
  const ownKeywords = () => {
    // VS Data's alone; where VS Data has no record of the unit, those given by name.
    const fielded = vsPick
      ? vsCompanionOf(loaded, context, vsPick, context.unitKeywords, context.vsDefinitions ?? vsDefinitionsOf(loaded))?.keywords
      : undefined
    return fielded ?? (keywords ?? []).map(selectorKeyword)
  }
  return abilitiesFromDetachments(loaded, context.listCatalogueId ?? catalogueId, context.selections, () => ({
    keywords: ownKeywords(),
    attached: companionIndexes.length > 0 || context.attachedUnits !== undefined,
    companions: () => {
      // The caller's reading, as pricing's, holds a unit with no catalogue tree too.
      if (context.attachedUnits)
        return context.attachedUnits().map((unit) => ({
          keywords: unit.keywords.map(selectorKeyword),
          names: unit.names.map(normalizeKeywordSelector),
          host: unit.host,
        }))
      return companionIndexes.map((companion) => {
        // A VS pick holds the keywords and names VS Data gives it.
        const picked = context.vsAtSelection?.[companion]
        const vs = picked ? vsCompanionOf(loaded, context, picked) : null
        return { keywords: vs?.keywords ?? [], names: vs?.names ?? [], host: companion === context.host }
      })
    },
    // A Leader joins the bodyguard unit by the role the list's check gives it in this army (`attachmentRoleInArmy`), so a
    // unit that supports there, as Cato Sicarius beside Marneus Calgar, leads nothing.
    leads: () => context.leads?.() === true,
  }))
}

/**
 * The abilities the list's Detachment rules give a unit outright, as deployment reads them, each with the core ability
 * VS Data types for it: none that holds only under its rule's condition, a models' grant only where every model the unit
 * fields holds its keyword, and of the untyped, only an ability deployment knows by its whole name, so Deep Strike
 * Protocols is none of Deep Strike.
 */
function detachmentDeploymentGrantsIn(
  loaded: LoadedCatalogue,
  catalogueId: string,
  context: DetachmentGrantContext,
  keywords?: readonly string[],
) {
  const at = context.unitSelectionIndex
  // A VS pick fields VS Data's models, which its catalogue tree, built at its default loadout, need not.
  const picked = (at === undefined ? undefined : context.vsAtSelection?.[at]) ?? context.vsUnit
  // Its unit's keywords as the list reads them: given, or as VS Data gives them in the roster.
  // Both read in the release that built the pick (`vsDefinitions`), as pricing reads its keywords.
  const pickDefinitions = () => context.vsDefinitions ?? vsDefinitionsOf(loaded)
  const unitKeywords = (vs: VsRosterUnit) => {
    const given = keywords ?? context.unitKeywords
    const definitions = given || !context.vsRoster ? null : pickDefinitions()
    return given ?? (definitions && context.vsRoster ? vsKeywordsOf(definitions, context.vsRoster, vs) : undefined)
  }
  let models: readonly (readonly string[])[] | undefined
  const modelKeywords = (vs: VsRosterUnit) => (models ??= vsFieldedModelKeywords(pickDefinitions(), vs, unitKeywords(vs)))
  // A pick with no VS Data unit, which no tree models, is its one model, which the grant reached by the unit's keywords.
  const everyModel = (keyword: string) =>
    picked
      ? modelKeywords(picked).length > 0 && modelKeywords(picked).every((held) => matchesKeywordSelector(keyword, held))
      : at !== undefined
  // Deployment reads an untyped ability by part of its name (`grantedDeployment`), so only a deployment ability's whole
  // name, as Scouts 6", reaches it: Deep Strike Protocols, Infiltrator Protocols and Scouts of the Chapter are none.
  const deploysByPart = (name: string) => grantedDeployment({ name }).length > 0 && !deploymentAbilities(name).length
  return detachmentGrantsIn(loaded, catalogueId, context, keywords).flatMap((ability): GrantedAbility[] =>
    ability.condition || (ability.models && !everyModel(ability.models)) || (!ability.core && deploysByPart(ability.name)) ? [] : [ability],
  )
}

/**
 * The sheet of a unit only VS Data defines (`vsOnlySheet`) with the abilities its list's Detachment rules give it, by the
 * keywords the sheet holds, as a datasheet's are given them.
 */
export function withDetachmentGrants(loaded: LoadedCatalogue, catalogueId: string, context: DatasheetContext, sheet: Datasheet): Datasheet {
  const granted = unheldGrants(detachmentGrantsIn(loaded, catalogueId, context, sheet.keywords), sheet.abilities)
  return granted.length ? { ...sheet, abilities: [...sheet.abilities, ...granted] } : sheet
}

/**
 * The sheet of a VS pick read from VS Data alone (`vsOnlySheet`) with what the wargear it carries gives its own unit
 * (`vsWargearGrantsOf`), as a datasheet's VS pick is given it: a Tri-lobe Vector Gifted with Infection its Deadly Demise.
 */
export function withVsWargearGrants(loaded: LoadedCatalogue, picked: VsRosterUnit, sheet: Datasheet): Datasheet {
  // A keyword its wargear gives the unit outright is the unit's, as a datasheet lists it (`splitGrantedKeywords`): an
  // assault launcher's EXPLOSIVES on one Centurion of three, which the roster's keywords then add (`withVsKeywords`).
  const { abilities, keywords } = splitGrantedKeywords(vsWargearGrantsOf(loaded, picked))
  const granted = unheldGrants(abilities, sheet.abilities)
  return withGrantedKeywords(granted.length ? { ...sheet, abilities: [...sheet.abilities, ...granted] } : sheet, keywords)
}

/** `sheet` with the keywords grants give its unit outright (`splitGrantedKeywords`), each it doesn't list already. */
function withGrantedKeywords(sheet: Datasheet, keywords: ReadonlyMap<string, ReadonlySet<string>>): Datasheet {
  const held = new Set((sheet.grantedKeywords ?? []).map(({ keyword }) => keyword.toUpperCase()))
  const grantedKeywords = [...keywords].flatMap(([keyword, sources]) =>
    held.has(keyword.toUpperCase()) ? [] : [{ keyword, sources: [...sources].toSorted() }],
  )
  return grantedKeywords.length ? { ...sheet, grantedKeywords: [...(sheet.grantedKeywords ?? []), ...grantedKeywords] } : sheet
}

/**
 * The sheet of a VS pick read from VS Data alone (`vsOnlySheet`) with the characteristics its stat lines take in its list,
 * as a datasheet's lines take them (`datasheetIn`): what its carried wargear always changes (`characteristicsInSelectedUnit`)
 * and what VS Data's shown readings change (`vsShownChanges`), as a Destroyer Ankh its bearer's unit's Move. A change only
 * some of a line's models bear prints on a line of their own for them, named for the piece, as a Tomb Blade's Shieldvanes.
 */
export function withVsShownCharacteristics(
  loaded: LoadedCatalogue,
  catalogueId: string,
  context: DatasheetContext,
  sheet: Datasheet,
): Datasheet {
  const at = context.unitSelectionIndex
  const picked = at === undefined ? undefined : context.vsAtSelection?.[at]
  const lines = sheet.vsUnitId ? loaded.vsProfiles?.lines[sheet.vsUnitId]?.unit : undefined
  const definitions = vsDefinitionsOf(loaded)
  if (!picked || !lines?.length || !definitions) return sheet
  const units = sheet.profiles.filter((profile) => profile.type === 'Unit')
  // Its keywords as a rule names them, without the mark a sheet prints its faction keywords under.
  const keywords = sheet.keywords.map((keyword) => keyword.replace(/^Faction: /, ''))
  const granted = [
    ...characteristicsInSelectedUnit(context, loaded, sheet.abilities),
    ...shownCharacteristics(
      vsShownChanges(loaded, context, catalogueId, keywords, sheet.modelKeywords),
      units.map((profile) => profile.name),
    ),
  ]
  // The invulnerable saves its list gives it beyond those its stat lines print, as an Enhancement's or an Upgrade's, which
  // the catalogue's sheet of a VS pick takes (`datasheetIn`) and VS Data's lines never print. The simulator applies them
  // from the rules' combat readings, which a player may turn off, so its sheet leaves them off.
  const saves = context.forCombat ? [] : invulnerableSavesInSelectedUnit(context, loaded, catalogueId)
  if (!granted.length && !saves.length) return sheet
  // A line naming its models takes a save that names its models by ID only where every one of them holds it, never by a
  // model's name it shares, so a piece some riders bear doesn't reach their Pack Leader on the line they share.
  const savesById = saves.map((save) => {
    if (!save.modelIds?.length) return save
    const { models: _named, ...byId } = save
    return byId
  })
  const models = definitions.modelsOf(picked.unit)
  // How many of each VS Data model the pick fields, an omitted one at its minimum, as its bearers are counted.
  const counts = vsModelCounts(definitions, picked)
  const fielded = (model: string) => counts.get(model) ?? 0
  const lineOf = new Map(lines.map((line) => [`vs:${line.id}`, line]))
  const profiles = sheet.profiles.flatMap((profile) => {
    const line = profile.type === 'Unit' ? lineOf.get(profile.id) : undefined
    if (!line) return [profile]
    // The VS Data models the line stands for: those it names, or every model of a unit with one line naming none.
    const ids = line.modelIds ?? (lines.length === 1 ? models.map((model) => model.id) : [])
    const names = models.filter((model) => ids.includes(model.id)).map((model) => model.name)
    const split = bearerSplitsOf(granted, { names: () => [profile.name, ...names], marked: () => true, models: ids, alone: true, fielded })
    const values = addGrantedInvulnerableSave(
      withGrantedCharacteristics(
        profile.values,
        granted.map((grant) => (split.grants.includes(grant) ? { ...grant, bearers: [], bearerIds: [] } : grant)),
        profile.name,
        '',
        { models: ids, values: line.values, alone: ids },
      ),
      [],
      ids.length ? savesById : saves,
      profile.name,
      { id: profile.id, vs: { models: ids, saved: line.saves.length > 0 } },
    )
    const apart = split.grants.flatMap((grant) => {
      const borne = {
        ...grant,
        bearers: [profile.name],
        bearerIds: [],
        displacedBy: [],
        changes: grant.changes.filter((change) => change.bearerOnly),
      }
      const changed = withGrantedCharacteristics(values, [borne], profile.name, '')
      if (!changed.some((value, index) => value !== values[index])) return []
      return [{ ...bearerLineOf(profile.id, profile.name, grant), type: 'Unit', values: changed }]
    })
    // The line itself goes where each of its models stands on one of the lines its bearers' counts of a piece print.
    return [...(split.covered && apart.length === split.grants.length ? [] : [{ ...profile, values }]), ...apart]
  })
  return { ...sheet, profiles }
}

/**
 * The sheet of a VS pick read from VS Data alone (`vsOnlySheet`) with what its list gives it beyond its stat lines, as a
 * datasheet's VS pick is given it (`datasheetIn`): the weapon abilities its Detachments, its own rules and its leaders
 * give (an Assault, a HUNTER), what VS Data's shown readings change on its weapons (Cold Fervour's Strength), and the
 * abilities its leaders and its wargear give its unit (a leader's Feel No Pain). `carriers` are its models as its build
 * fields them, which a change to some models' weapons reads.
 */
export function withVsListGrants(
  loaded: LoadedCatalogue,
  catalogueId: string,
  context: DatasheetContext,
  sheet: Datasheet,
  carriers: readonly CombatCarrier[],
): Datasheet {
  const at = context.unitSelectionIndex
  const picked = at === undefined ? undefined : context.vsAtSelection?.[at]
  if (at === undefined || !picked) return sheet
  const weaponGrants = [
    ...weaponAbilitiesInSelectedUnit(context, loaded),
    ...weaponAbilitiesInAttachedUnit(context, loaded),
  ]
  const keywords = sheet.keywords.map((keyword) => keyword.replace(/^Faction: /, ''))
  const shown = vsShownChanges(loaded, context, catalogueId, keywords, sheet.modelKeywords)
  const carriedBy = new Map<string, Set<string>>()
  for (const carrier of carriers)
    for (const weapon of carrier.weapons)
      for (const id of weapon.profileIds ?? []) carriedBy.set(id, new Set([...(carriedBy.get(id) ?? []), carrier.name]))
  // A weapon no model carries yet, as one an option offers, is any model's that could take it.
  const anyModel = new Set(sheet.profiles.filter((profile) => profile.type === 'Unit').map((profile) => profile.name))
  const profiles = sheet.profiles.map((profile) => {
    if (profile.type !== 'Ranged Weapons' && profile.type !== 'Melee Weapons') return profile
    const values = withShownWeaponChanges(
      addGrantedWeaponAbilities(profile.values, profile.type, weaponGrants),
      {
        type: profile.type,
        names: [profile.name, ...(profile.equipmentName ? [profile.equipmentName] : [])],
        carriers: carriedBy.get(profile.id) ?? anyModel,
      },
      shown,
    )
    return values === profile.values ? profile : { ...profile, values }
  })
  const removed = new Set(removedAbilitiesIn(loaded, context).map(abilityKey))
  // A keyword its wargear gives the unit outright is one of its keywords, not an ability, as `withVsWargearGrants` lists
  // it: a Marker Drone's MARKERLIGHT, which has no ability text for the sheet or its `.ros` export to print. So is one
  // the pick's own profiles grant (`leaderGrantsAt`), as the Marker Drone profile a Crisis Starscythe's VS pick holds.
  const { abilities, keywords: grantedKeywords } = splitGrantedKeywords([
    ...leaderGrantsAt(loaded, catalogueId, context, at),
    ...vsWargearGrantsOf(loaded, picked),
  ])
  const granted = abilities.filter((ability) => !removed.has(abilityKey(ability.name)))
  const added = unheldGrants(granted, sheet.abilities)
  return withGrantedKeywords(
    { ...sheet, profiles, ...(added.length ? { abilities: [...sheet.abilities, ...added] } : {}) },
    grantedKeywords,
  )
}

/**
 * The sheet a VS pick fights from with the abilities its leaders give its unit, as its sheet in the list shows them
 * (`withVsListGrants`): a leader's Core Stealth is the unit's own chip, which combat applies in the leader rule's place.
 */
export function withVsLeaderGrants(loaded: LoadedCatalogue, catalogueId: string, context: DatasheetContext, sheet: Datasheet): Datasheet {
  const at = context.unitSelectionIndex
  if (at === undefined || !context.vsAtSelection?.[at]) return sheet
  const removed = new Set(removedAbilitiesIn(loaded, context).map(abilityKey))
  const granted = leaderGrantsAt(loaded, catalogueId, context, at).filter((ability) => !removed.has(abilityKey(ability.name)))
  const added = unheldGrants(granted, sheet.abilities)
  return added.length ? { ...sheet, abilities: [...sheet.abilities, ...added] } : sheet
}

/** The abilities the leaders standing with a pick give its unit (`grantedAbilitiesInAttachedUnit`). */
const leaderGrantsAt = (loaded: LoadedCatalogue, catalogueId: string, context: DatasheetContext, at: number) =>
  vsOnlyAt(context, at)
    ? grantedAbilitiesInAttachedUnit(
        at,
        context.companions ?? [],
        (place) => vsHoldingAt(loaded, context, place),
        () => vsKeywordNamesAt(loaded, context, at),
        (place) => vsReferencesAt(loaded, context, place),
      )
    : []

/**
 * What a grant naming the unit its rule's bearer is attached to finds the VS pick at `at` by: its name and the keywords
 * VS Data prints for it and its fielded models (`vsCompanionOf`), as Lord of the Host's EMPEROR'S CHILDREN BATTLELINE.
 */
function vsReferencesAt(
  loaded: LoadedCatalogue,
  context: Pick<DatasheetContext, 'vsAtSelection' | 'vsRoster' | 'vsDefinitions'>,
  at: number,
): string[] {
  const picked = context.vsAtSelection?.[at]
  const companion = picked && vsCompanionOf(loaded, context, picked, undefined, context.vsDefinitions ?? vsDefinitionsOf(loaded))
  return companion ? [...companion.names, ...companion.keywords] : []
}

/** The keywords of the VS pick at `at`, the context's unit by default, by name, its fielded models' among them (`vsCompanionOf`). */
function vsKeywordNamesAt(
  loaded: LoadedCatalogue,
  context: Pick<DatasheetContext, 'unitSelectionIndex' | 'vsAtSelection' | 'vsRoster' | 'unitKeywords' | 'vsDefinitions'>,
  at = context.unitSelectionIndex,
) {
  const picked = at === undefined ? undefined : context.vsAtSelection?.[at]
  return picked
    ? vsCompanionOf(loaded, context, picked, context.unitKeywords, context.vsDefinitions ?? vsDefinitionsOf(loaded))?.keywords
    : undefined
}

/**
 * The grants a sheet holds no copy of already. A grant of an ability the unit holds outright, as the catalogue gives an
 * Emissaries Imperatus list's Custodes their Fights First, shows once, as the sheet's own copy, which combat finds the
 * rule applied by (`grantsHeld`); so does one the same as another grant of the unit's. A starred grant, which names its
 * own condition, keeps its chip beside an unstarred copy.
 */
function unheldGrants(granted: Datasheet['abilities'], held: Datasheet['abilities']): Datasheet['abilities'] {
  const holderOf = grantHolder(held)
  return granted.filter((ability) => !holderOf(ability))
}

/** The ability of `held` that already holds a grant (`unheldGrants`), if any. */
function grantHolder(held: Datasheet['abilities']) {
  // By its whole name, so a sheet's Protocol (Alpha) leaves a grant of Protocol (Beta) standing.
  const named = (name: string) => name.normalize('NFKC').replaceAll(/\s+/g, ' ').trim().toLowerCase()
  const key = (ability: Datasheet['abilities'][number]) =>
    JSON.stringify([named(ability.name), ability.models?.toLowerCase() ?? '', ability.condition ?? ''])
  const outright = new Map<string, Datasheet['abilities'][number]>()
  const same = new Map<string, Datasheet['abilities'][number]>()
  for (const ability of held) {
    if (!ability.models && !ability.condition && !ability.name.trim().endsWith('*') && !outright.has(named(ability.name)))
      outright.set(named(ability.name), ability)
    if (!same.has(key(ability))) same.set(key(ability), ability)
  }
  return (grant: Datasheet['abilities'][number]) => outright.get(named(grant.name)) ?? same.get(key(grant))
}

/**
 * What the abilities a VS pick holds, and those of the picks standing with it, grant its unit, by VS Data's facts for each
 * (`vsHoldingAt`). A pick finds the units a grant names by their VS Data names and keywords (`vsReferencesAt`), and reads
 * as a Character by VS Data's keywords, as a leader's Bodyguard grant needs.
 */
function grantedAbilitiesInAttachedUnit(
  unitSelectionIndex: number | undefined,
  companionIndexes: readonly number[],
  holdingAt: (at: number) => ReturnType<typeof vsHoldingAt>,
  /** The unit's keywords by name, as VS Data gives them. */
  selectedKeywordNames: () => readonly string[] | undefined,
  /** What a grant naming the unit at a place finds it by (`vsReferencesAt`). */
  vsReferencesOf: (at: number) => readonly string[],
): GrantedChip[] {
  if (unitSelectionIndex === undefined) return []
  const found = new Map<
    string,
    {
      name: string
      keyword?: true
      models?: string
      condition?: string
      conditional?: true
      option?: string
      bearers?: string
      sources: Set<string>
      ids: Set<string>
      texts: Set<string | undefined>
      cores: Set<string | undefined>
    }
  >()
  const selectedKeywords = new Set(selectedKeywordNames() ?? [])
  const character = selectedKeywords.has('character')
  const referencesAt = (at: number) => [...new Set(vsReferencesOf(at))]
  const selectedReferences = referencesAt(unitSelectionIndex)
  const companionReferences = companionIndexes.flatMap((at) => referencesAt(at))
  const take = (
    grants: ReturnType<typeof parsedAbilityGrants>,
    origin: 'self' | 'companion',
    rule: { id: string; name: string },
    // How many of the unit's models bear the wargear whose rule it is; none where the unit has it however many do.
    share = (): BearerShare | undefined => undefined,
  ) => {
    for (const grant of grants) {
      // A rule printed on the datasheet that grants itself, as a Detachment rule naming the units it is for, is shown already.
      if (origin === 'self' && abilityKey(grant.name) === abilityKey(rule.name)) continue
      if (grant.recipient === 'bearer' && origin !== 'self') continue
      // What only some models bear is no unit's ability, as Stealth holds only where every model has it (`borneByEveryModel`),
      // except a keyword, which reaches the unit from any model, and an ability that holds model by model, as Deadly
      // Demise, which shows for its bearers (`heldPerModel`).
      const held = grant.recipient === 'bearer' && !grant.keyword ? share() : undefined
      const bearers = held && !borneByEveryModel(held) ? onBearers(held) : undefined
      if (bearers && !heldPerModel(grant.name)) continue
      if (grant.recipient === 'leader' && (origin !== 'companion' || !character)) continue
      if (grant.recipient === 'models' && (origin !== 'companion' || !selectedKeywords.has(grant.models!.toLowerCase()))) continue
      const name = (grant.condition || grant.option) && !grant.name.endsWith('*') ? `${grant.name}*` : grant.name
      // By the name the chip shows, so a profile's text granting "feel no pain 4+*" and VS Data's record of the same rule
      // granting "Feel No Pain 4+", as a Broadside's Advanced Armour, make one chip.
      const key = `${name.toLowerCase()}:${grant.models?.toLowerCase() ?? ''}:${grant.condition?.toLowerCase() ?? ''}:${grant.conditional ?? ''}:${grant.option ?? ''}:${bearers ?? ''}`
      const granted = found.get(key) ?? {
        name,
        models: grant.models,
        condition: grant.condition,
        conditional: grant.conditional,
        option: grant.option,
        bearers,
        sources: new Set(),
        ids: new Set(),
        texts: new Set(),
        cores: new Set(),
      }
      // A keyword the unit's own rule gives it, which the sheet lists among its keywords where it holds outright.
      if (grant.keyword && origin === 'self' && (grant.recipient === 'unit' || grant.recipient === 'bearer')) granted.keyword = true
      granted.sources.add(rule.name)
      granted.ids.add(rule.id)
      granted.texts.add(grant.record ?? grant.statedIn)
      granted.cores.add(grant.core && JSON.stringify(grant.core))
      found.set(key, granted)
    }
  }
  const collect = (indexes: readonly number[], origin: 'self' | 'companion') => {
    for (const at of indexes) {
      const references = origin === 'self' ? companionReferences : selectedReferences
      const holding = holdingAt(at)
      if (!holding) continue
      // A wargear piece's outright grant to its own unit is the sheet's already (`vsWargearGrantsOf`).
      const held = holding.held()
      const names = held.map(({ name }) => name)
      for (const { ability, name, facts } of held) {
        const statement = facts?.abilityGrants
        if (!statement?.grants.length) continue
        const outright = origin === 'self' && holding.carried.has(ability)
        const grants = parsedAbilityGrants(
          outright ? { ...statement, grants: statement.grants.filter((grant) => !grantedOutright(grant)) } : statement,
          companionIndexes.length > 0,
          names,
          true,
          references,
        )
        take(grants, origin, { id: vsAbilityId(ability), name }, () => (holding.carried.has(ability) ? holding.share(ability) : undefined))
      }
    }
  }
  collect([unitSelectionIndex], 'self')
  collect(companionIndexes, 'companion')
  const baseId = (ids: Set<string>) => `granted:${[...ids].toSorted().join(':')}`
  const sharing = countBy(found.values(), ({ ids }) => baseId(ids))
  return [...found.values()].map(({ name, keyword, models, condition, conditional, option, bearers, sources, ids, texts, cores }) => {
    const rules = [...sources].toSorted()
    // The record VS Data links every grant of the chip to, the ability's own or the rule that states it, as Mortal Sorcery
    // (Aura) links Mortal Sorcery: for its text alone, as a Detachment's grant reads `statedIn`, so what a unit's or its
    // leader's rule grants gains no CP or combat fact beyond what it did.
    const text = texts.size === 1 ? [...texts][0] : undefined
    // VS Data types no words for a further condition, so the chip names the rules whose summaries give it. The name stays
    // as granted, and the chip holds its typed ability, since the simulator reads a Feel No Pain by them, except for one
    // limited to some attacks or only an option of its rule gives, which the simulator applies through that rule's own
    // effects or that option's choice instead.
    const core = condition || option ? undefined : typedCore(cores)
    const stated = [bearers, condition, option ? `while ${option}${CHOSEN_ONLY}` : conditional && `while ${rules.join(' or ')} applies`]
      .filter(Boolean)
      .join(' ')
    // One rule can give several abilities, as a models grant of Deep Strike and Scouts 6" splits, each its own chip, so
    // where it does, the ID holds the name, models and condition whole.
    const id = baseId(ids)
    return {
      id: (sharing.get(id) ?? 0) > 1 ? `${id}:${JSON.stringify([name, models ?? '', stated])}` : id,
      name,
      source: rules.join(', '),
      description: null,
      kind: 'core' as const,
      ...(core ? { core } : {}),
      ...(text ? { grantStatedIn: text } : {}),
      ...(models ? { models } : {}),
      ...(stated ? { condition: stated } : {}),
      ...(keyword ? { keyword } : {}),
    }
  })
}

/**
 * The core ability a granted chip stands for, where every grant giving it types the same one (`core`), so what reads the
 * chip reads its value from VS Data; undefined where any grant leaves it untyped, which leaves the chip to its name.
 */
function typedCore(cores: ReadonlySet<string | undefined>): CoreAbility | undefined {
  const [only] = cores
  return cores.size === 1 && only ? (JSON.parse(only) as CoreAbility) : undefined
}

/**
 * What VS Data's links say of a VS pick's abilities at one place in the roster: which it holds and which it decides at
 * all, so a BSData profile standing for a decided ability counts only where VS Data holds it, and one standing for any
 * other ability keeps the catalogue's reading: one with no link yet, or a provisional one that may be a choice VS Data
 * does not state (richardsolomou/vs-data#231).
 */
function vsHoldingAt(loaded: LoadedCatalogue, context: Pick<DatasheetContext, 'selections' | 'vsAtSelection'>, at: number) {
  const picked = context.vsAtSelection?.[at]
  const definitions = picked ? vsDefinitionsOf(loaded) : null
  const links = loaded.vsRoster?.abilities
  if (!picked || !definitions || !links) return null
  const held = vsHeldAbilities(definitions, picked)
  const carried = vsCarriedAbilities(definitions, picked)
  const linked = vsLinkedAbilities(definitions, picked.unit)
  const sheet = context.selections[at]?.id
  const abilityOf = (profileId: string) => {
    const record = vsDataRecordOfBsdata(links.records, profileId, sheet)
    // A profile filed as a core keyword rule, as a Damaged bracket, stands for the unit's own record named for it.
    const core = record?.startsWith('core-ability:') ? record.slice('core-ability:'.length) : undefined
    return core
      ? [...linked].find((id) => id.slice(id.lastIndexOf('.') + 1) === core)
      : record?.startsWith('ability:')
        ? record.slice('ability:'.length)
        : undefined
  }
  const ownAbility = (ability: string | undefined) =>
    ability && held.has(ability) && !carried.has(ability) && ability !== picked.enhancement ? ability : undefined
  // Each ability a profile stands for, by the profile's name, which the sheet and its combat rule keep it under.
  const shown = new Map<string, string | undefined>()
  const described = (ability: string) => ({
    ability,
    name: shown.get(ability) ?? links.names[ability] ?? ability,
    facts: vsRecordFactsOf(loaded, `ability:${ability}`),
  })
  return {
    /**
     * Whether a profile stands for one of the unit's own abilities, which the pick holds whatever wargear it takes, as
     * the Thunderhawk Gunship's cluster bombs the catalogue prints only under an option.
     */
    owns: (profileId: string) => ownAbility(abilityOf(profileId)) !== undefined,
    /** Whether an unchosen option's profile for one of the unit's own abilities shows: where no other stood for it. */
    claims: (profileId: string, profileName?: string) => {
      const ability = ownAbility(abilityOf(profileId))
      if (ability === undefined || shown.has(ability)) return false
      shown.set(ability, profileName)
      return true
    },
    /**
     * The ability the pick holds that a profile at this place stands for, by its record, with its facts, which a reader
     * takes by that ID rather than by the profile's words; none for a profile standing for no ability VS Data links here.
     */
    standsFor: (profileId: string) => {
      const ability = abilityOf(profileId)
      return ability && linked.has(ability) && held.has(ability) ? described(ability) : undefined
    },
    /** Whether a profile at this place counts, marking the VS Data ability it stands for as shown under its name. */
    counts: (profileId: string, profileName?: string) => {
      const ability = abilityOf(profileId)
      if (!ability || !linked.has(ability)) return true
      if (!held.has(ability)) return false
      shown.set(ability, profileName)
      return true
    },
    /** The abilities VS Data holds here that no profile at this place stood for, with their names and any facts. */
    unshown: () => [...held].filter((ability) => !shown.has(ability)).map(described),
    /** Every ability VS Data holds here, with its name and any facts. */
    held: () => [...held].map(described),
    /** The abilities the wargear the pick carries brings. */
    carried,
    /** How many of the models the unit fields bear the wargear that brings an ability (`vsAbilityShare`). */
    share: (ability: string) => vsAbilityShare(definitions, picked, ability),
    /** The models bearing the wargear that brings an ability, by name, with how many of each bear it. */
    bearers: (ability: string) =>
      vsAbilityBearers(definitions, picked, ability).map(({ model, bearers, models, copies }) => ({
        model: model.name,
        modelId: model.id,
        bearers,
        models,
        ...(copies ? { copies } : {}),
      })),
    /** Every model the unit fields, by VS Data ID. */
    models: () => definitions.modelsOf(picked.unit).map((model) => model.id),
    /** Every model the unit fields, by name. */
    modelNames: () => definitions.modelsOf(picked.unit).map((model) => model.name),
    /** The pieces an option offers in place of the wargear that brings an ability, by name. */
    displacing: (ability: string) => displacingPieces(definitions, picked.unit, ability),
    /** The pieces whose own rules bring an ability, by name, as the catalogue annotates their bearers' lines. */
    pieces: (ability: string) => bringingPieces(definitions, picked.unit, ability),
  }
}

/**
 * The abilities the unit's own selections take away from it, by name as printed, as heavier armour takes Infiltrators and
 * Stealth: those their texts remove from the bearer or its unit, and those a VS pick's abilities no profile stands for
 * remove. A removal from the leader of the unit it joins is not applied.
 */
export function removedAbilitiesIn(
  loaded: LoadedCatalogue,
  context: Pick<DatasheetContext, 'selections' | 'unitSelectionIndex' | 'vsAtSelection'>,
): string[] {
  const { unitSelectionIndex } = context
  if (unitSelectionIndex === undefined) return []
  const removed = new Set<string>()
  for (const { facts } of vsHoldingAt(loaded, context, unitSelectionIndex)?.held() ?? [])
    for (const removal of facts?.abilityRemovals ?? []) if (removal.recipient !== 'leader') removed.add(removal.ability)
  return [...removed]
}

/**
 * The sheet's abilities that count at a VS pick's place, each marking the VS Data ability it stands for as shown under
 * the name the sheet and its combat rule keep it by; a profile the sheet hides stands for nothing.
 */
const standingOnSheet = (holding: NonNullable<ReturnType<typeof vsHoldingAt>>, abilities: Datasheet['abilities']) =>
  abilities.filter((ability) => holding.counts(ability.id, ability.name))

function invulnerableSavesInSelectedUnit(
  context: DatasheetContext,
  loaded: LoadedCatalogue,
  catalogueId: string,
): GrantedInvulnerableSave[] {
  const { selections, unitSelectionIndex } = context
  if (unitSelectionIndex === undefined) return []
  const holding = vsHoldingAt(loaded, context, unitSelectionIndex)
  const saves: GrantedInvulnerableSave[] = []
  // A save VS Data types for an ability a profile stands for holds as one no profile shows does, which a VS pick no
  // longer takes from the catalogue's modifiers; a line takes the first save that lands on it, so never one twice.
  // A pair one of whose members the catalogue builds reads as the catalogue reads it (`vsOnlyAt`): the saves no profile
  // stands for alone, placed by the models' names.
  const vsOnly = vsOnlyAt(context, unitSelectionIndex)
  for (const { ability, name, facts } of (vsOnly ? holding?.held() : holding?.unshown()) ?? []) {
    if (!facts?.invulnerableSave) continue
    const groups = holding!.bearers(ability)
    // A save only its bearers gain lands on a profile only where every model it stands for bears the wargear, and on the
    // catalogue's own line for the bearers of a model only some of which do; any other a carried piece gives is every
    // model's, as a Serpent Shield's.
    const bearer = bearerOnlyIn(facts.combat)
    const whole = bearer ? groups.filter((group) => group.bearers === group.models) : groups
    if (!vsOnly) {
      saves.push({
        value: facts.invulnerableSave,
        source: name,
        originIds: [],
        models: whole.map((group) => group.model),
        ...(bearer ? { bearers: groups } : {}),
      })
      continue
    }
    saves.push({
      value: facts.invulnerableSave,
      source: name,
      originIds: [],
      models: whole.map((group) => group.model),
      modelIds: bearer || !holding!.carried.has(ability) ? whole.flatMap((group) => group.modelId ?? []) : holding!.models(),
      ...(bearer ? { bearers: groups } : {}),
    })
  }
  // A save a leader's rule gives the unit it is attached to (`reachesAttached`) is every model's of the unit it leads.
  // The simulator applies it from the rule's combat reading, which follows the rule's toggle.
  if (holding && vsOnly && !context.forCombat)
    for (const companion of context.companions ?? [])
      for (const { ability, name, facts } of vsHoldingAt(loaded, context, companion)?.held() ?? []) {
        if (!facts?.invulnerableSave || !facts.combat?.judging.reachesAttached || bearerOnlyIn(facts.combat)) continue
        if (holding.held().some((held) => held.ability === ability)) continue
        saves.push({ value: facts.invulnerableSave, source: name, originIds: [], models: holding.modelNames(), modelIds: holding.models() })
      }
  // A save a shown reading gives against every attack that no save block types, as one held only while its model leads,
  // is every model's: of the rule's own unit, and of the unit its leader leads.
  if (holding && vsOnly) {
    const leading = (context.companions?.length ?? 0) > 0
    // Its questions are of the unit the characters standing together make, as whether one of its models is a Cult Demagogue.
    const models = [unitSelectionIndex, ...(context.companions ?? [])].flatMap((at) => vsFieldedModelKeys(loaded, context, at))
    const reaches = unitPathsAnswer([], models)
    const every = (change: StatChange) =>
      change.kind === 'invulnerable-save' &&
      !change.option &&
      !change.bearerOnly &&
      !change.modelKeywords &&
      !change.excludedModelKeywords &&
      reaches(change.units)
    const given = (name: string, change: StatChange) =>
      saves.push({ value: `${change.set}+`, source: name, originIds: [], models: holding.modelNames(), modelIds: holding.models() })
    for (const { name, facts } of context.forCombat ? [] : holding.held())
      for (const change of facts?.statChanges ?? [])
        if (change.scope === 'own' && every(change) && (!change.whileLeading || leading)) given(name, change)
    for (const companion of context.forCombat ? [] : (context.companions ?? []))
      for (const { ability, name, facts } of vsHoldingAt(loaded, context, companion)?.held() ?? [])
        if (!holding.held().some((held) => held.ability === ability))
          for (const change of facts?.statChanges ?? []) if (change.scope === 'leading' && every(change)) given(name, change)
  }
  return saves
}

/**
 * The keywords of each model a VS pick fields, its unit's and its own, with the names of both: its unit's as the roster
 * makes them, with those its allegiance, wargear and Enhancement give it.
 */
function vsFieldedModelKeys(
  loaded: LoadedCatalogue,
  context: Pick<DatasheetContext, 'vsAtSelection' | 'vsRoster'>,
  at: number,
): string[][] {
  const picked = context.vsAtSelection?.[at]
  const definitions = picked ? vsDefinitionsOf(loaded) : null
  const record = picked ? definitions?.get('unit', picked.unit) : undefined
  if (!picked || !definitions || !record) return []
  const keywords = context.vsRoster ? vsKeywordsOf(definitions, context.vsRoster, picked) : (record.data.keywords ?? [])
  return definitions
    .modelsOf(picked.unit)
    .filter((model) => !picked.models || (picked.models[model.id] ?? 0) > 0)
    .map((model) => [...keywords, record.name, ...((model.data as { keywords?: string[] }).keywords ?? []), model.name].map(combatTextKey))
}

/**
 * Whether a unit answers any one path of a rule's tree: some model or the unit holds each keyword it must, none it must
 * not, every fielded model each keyword every model must, and not every model one it must not.
 */
const unitPathsAnswer = (unitKeys: readonly string[], models: readonly (readonly string[])[]) => {
  const any = (keyword: string) =>
    combatKeywordPhraseMatches(combatTextKey(keyword), unitKeys) ||
    models.some((keys) => combatKeywordPhraseMatches(combatTextKey(keyword), keys))
  const all = (keyword: string) => models.length > 0 && models.every((keys) => combatKeywordPhraseMatches(combatTextKey(keyword), keys))
  return (units: readonly UnitKeywordPath[] | undefined) =>
    !units ||
    units.some((path) => path.has.every(any) && !path.lacks.some(any) && (path.every ?? []).every(all) && !(path.notEvery ?? []).some(all))
}

/**
 * The characteristics the wargear a VS pick carries always changes, by the ability that brings each: on every model, or,
 * for a bearer's alone, on the models whose every one bears it, and on a line of their own for models only some of which do.
 */
function characteristicsInSelectedUnit(
  context: DatasheetContext,
  loaded: LoadedCatalogue,
  abilities: Datasheet['abilities'],
): GrantedCharacteristics[] {
  if (context.unitSelectionIndex === undefined) return []
  const holding = vsHoldingAt(loaded, context, context.unitSelectionIndex)
  if (!holding) return []
  standingOnSheet(holding, abilities)
  return holding.held().flatMap(({ ability, name, facts }) => {
    const characteristics = facts?.characteristics
    if (!holding.carried.has(ability) || !characteristics) return []
    // Bearers carrying more than one of the piece take its change as many times (`changesByCopies`), each count of it
    // its own grant, so a Broadside's Shas'ui with one Shield Drone and its Shas'vre with two print apart. A change the
    // whole unit takes is the first grant's alone, so it is made once.
    const all = holding.bearers(ability)
    const counts = [...new Set(all.map((group) => group.copies ?? 1))].toSorted((one, other) => one - other)
    return (counts.length ? counts : [1]).map((copies, at) => {
      const groups = all.filter((group) => (group.copies ?? 1) === copies)
      const changes = changesByCopies(characteristics, copies)
      return {
        source: name,
        changes: at === 0 ? changes : changes.filter((change) => change.bearerOnly),
        bearers: groups.filter((group) => group.bearers === group.models).map((group) => group.model),
        someBearers: groups.filter((group) => group.bearers < group.models).map((group) => group.model),
        bearerIds: groups.filter((group) => group.bearers === group.models).map((group) => group.modelId),
        groups,
        ability,
        piece: holding.pieces(ability)[0] ?? name,
        displacedBy: holding.displacing(ability),
        ...(copies > 1 ? { copies } : {}),
      }
    })
  })
}

/**
 * The changes a rule a VS pick holds, or one of its Detachments' rules or army rules, makes to the pick's weapons and
 * characteristics, credited to the rule: `bearers` names the models bearing what brings it, null where every model does,
 * as in a unit of one model; a rule no wargear brings has no bearer otherwise.
 */
type ShownChanges = {
  source: string
  ability: string
  weapons: readonly WeaponChange[]
  stats: readonly StatChange[]
  bearers: readonly string[] | null
  /** The VS Data models every one of which bears what brings it, by ID, which a line standing for them takes it by. */
  bearerIds?: readonly string[]
  /** The models only some of which bear what brings it, whose bearers a line of their own prints, and that piece's name. */
  someBearers: readonly string[]
  piece: string
  /** Whether a model, by name, answers a change's model keywords. */
  answers: (model: string, change: Pick<WeaponChange, 'modelKeywords' | 'excludedModelKeywords'>) => boolean
}

const sameModel = (one: string, other: string) => normalizedNameVariants(one).includes(normalizedName(other))

/**
 * The list's army rules (`vsArmyRules`) that reach a VS pick as the simulator fields them (`rosterCombatRules`), with
 * their facts: none on an ally, a unit VS Data files under none of the book's factions, unless one of the rules makes it
 * the army's own (`joinsArmyByRule`); none held under another Army Faction (`outsideArmyFaction`); and none the pick or a
 * character standing with it holds as its own ability, whose own reading is drawn already.
 */
function vsArmyRulesReaching(loaded: LoadedCatalogue, context: DatasheetContext, listCatalogueId: string, keywords: readonly string[]) {
  const at = context.unitSelectionIndex
  const picked = at === undefined ? undefined : context.vsAtSelection?.[at]
  if (at === undefined || !picked) return []
  const faction = vsDefinitionsOf(loaded)?.get('unit', picked.unit)?.data.faction
  const own = vsDataBook(loaded.vsRoster, listCatalogueId)?.own.has(faction)
  if (!own && !joinsArmyByRule(loaded, listCatalogueId, keywords)) return []
  const standing = new Set(
    [at, ...(context.companions ?? [])].flatMap((place) =>
      (vsHoldingAt(loaded, context, place)?.held() ?? []).map(({ ability }) => ability),
    ),
  )
  return vsArmyRules(loaded, listCatalogueId).flatMap(({ id, name }) => {
    const facts = vsRecordFactsOf(loaded, `ability:${id}`)
    return standing.has(id) || outsideArmyFaction(loaded, listCatalogueId, facts) ? [] : [{ id, name, facts }]
  })
}

/**
 * What VS Data's shown readings change on a VS pick (`weaponChanges`, `statChanges`), in place of the catalogue's
 * modifiers: those of the abilities it holds, its own, its wargear's and its Enhancement's, under the option its
 * allegiance takes, and those of its Detachments' rules and its army rules (`vsArmyRulesReaching`) that reach a unit with
 * its keywords, as Synapse gives a SYNAPSE unit +1 Strength in melee. A characteristic its carried wargear always changes
 * is left to `characteristicsInSelectedUnit`, which prints it already.
 */
function vsShownChanges(
  loaded: LoadedCatalogue,
  context: DatasheetContext,
  catalogueId: string,
  keywords: readonly string[],
  modelKeywords: Datasheet['modelKeywords'],
): ShownChanges[] {
  const at = context.unitSelectionIndex
  const picked = at === undefined ? undefined : context.vsAtSelection?.[at]
  if (at === undefined || !picked || !vsOnlyAt(context, at)) return []
  const holding = vsHoldingAt(loaded, context, at)
  if (!holding) return []
  const unitKeys = keywords.map(combatTextKey)
  const has = (keys: readonly string[]) => (keyword: string) => combatKeywordPhraseMatches(combatTextKey(keyword), keys)
  // A rule's questions are of the unit the characters standing together make, by the models each fields.
  const models = [at, ...(context.companions ?? [])].flatMap((place) => vsFieldedModelKeys(loaded, context, place))
  const reaches = unitPathsAnswer(unitKeys, models)
  // A rule held only while its model leads holds where the pick stands with the unit it leads.
  const leading = (context.companions?.length ?? 0) > 0
  // An option a rule names, as Daemonic Allegiance's KHORNE, holds where the pick's allegiance is the one so named.
  const allegiance = picked.allegiance ? vsDefinitionsOf(loaded)?.get('allegiance', picked.allegiance)?.name : undefined
  const holds = (change: WeaponChange | StatChange) =>
    (!change.option || (allegiance !== undefined && sameModel(change.option, allegiance))) &&
    (!change.whileLeading || leading) &&
    reaches(change.units)
  // A unit's keywords include those only some of its models have, which are each model's own.
  const partial = new Set((modelKeywords ?? []).flatMap((group) => group.keywords.map(combatTextKey)))
  const answers: ShownChanges['answers'] = (model, change) => {
    const keys = [
      ...unitKeys.filter((key) => !partial.has(key)),
      ...(modelKeywords ?? []).filter((group) => group.models.some((name) => sameModel(name, model))).flatMap((group) => group.keywords),
      model,
    ].map(combatTextKey)
    return (!change.modelKeywords || change.modelKeywords.some(has(keys))) && !(change.excludedModelKeywords ?? []).some(has(keys))
  }
  const size = picked.models ? Object.values(picked.models).reduce((sum, count) => sum + count, 0) : (picked.size ?? 0)
  const lone = size === 1 ? null : []
  const printed = (change: StatChange, always: readonly CharacteristicChange[]) =>
    !change.option &&
    !change.modelKeywords &&
    !change.excludedModelKeywords &&
    !change.units &&
    always.some(
      (made) => made.kind === change.kind && made.add === change.add && made.set === change.set && made.bearerOnly === change.bearerOnly,
    )
  // The simulator applies a weapon's changes, and those a combat reading makes, from the rules themselves; an option
  // the pick's allegiance takes is the roster's, which no rule offers it as a battle choice, so its sheet carries that.
  const fielded = (change: WeaponChange | StatChange) =>
    !context.forCombat || Boolean(change.option) || (!('profileTypes' in change) && !change.inCombat)
  const held = holding.held().flatMap(({ ability, name, facts }) => {
    const carried = holding.carried.has(ability)
    const weapons = (facts?.weaponChanges ?? []).filter((change) => change.scope === 'own' && holds(change) && fielded(change))
    const stats = (facts?.statChanges ?? []).filter(
      (change) => change.scope === 'own' && holds(change) && fielded(change) && !(carried && printed(change, facts?.characteristics ?? [])),
    )
    if (!weapons.length && !stats.length) return []
    const groups = carried ? holding.bearers(ability) : []
    const bearers = carried ? groups.filter((group) => group.bearers === group.models).map((group) => group.model) : lone
    const bearerIds = groups.flatMap((group) => (group.bearers === group.models && group.modelId !== undefined ? [group.modelId] : []))
    const someBearers = groups.filter((group) => group.bearers > 0 && group.bearers < group.models).map((group) => group.model)
    return [{ source: name, ability, weapons, stats, bearers, bearerIds, someBearers, piece: holding.pieces(ability)[0] ?? name, answers }]
  })
  const listCatalogueId = context.listCatalogueId ?? catalogueId
  const optionIds = boughtOptionIds(loaded, listCatalogueId)
  const army = uniqueBy(
    [
      ...boughtOptionsIn(context.selections, optionIds).flatMap((optionId) => vsDetachmentRules(loaded, listCatalogueId, optionId) ?? []),
      ...vsArmyRulesReaching(loaded, context, listCatalogueId, keywords),
    ],
    (rule) => rule.id,
  ).flatMap(({ id, name, facts }) => {
    const weapons = (facts?.weaponChanges ?? []).filter(
      (change) => change.scope === 'army' && !change.option && reaches(change.units) && fielded(change),
    )
    const stats = (facts?.statChanges ?? []).filter(
      (change) => change.scope === 'army' && !change.option && reaches(change.units) && fielded(change),
    )
    return weapons.length || stats.length
      ? [{ source: name, ability: id, weapons, stats, bearers: lone, someBearers: [], piece: name, answers }]
      : []
  })
  // What a leader brings the unit it leads (`leading` readings), on every model of that unit and on the simulator's sheet
  // too, credited to the rule, which the simulator then counts as made (`combatRuleProjected`), as it did the catalogue's
  // modifiers. A rule the unit holds itself is made once.
  const own = new Set(holding.held().map(({ ability }) => ability))
  const led = (context.companions ?? []).flatMap((companion) =>
    (vsHoldingAt(loaded, context, companion)?.held() ?? []).flatMap(({ ability, name, facts }) => {
      if (own.has(ability)) return []
      // The simulator applies a leader's rule from its combat reading, which follows the rule's toggle, so its sheet takes
      // only the changes no reading makes.
      const brought = (change: WeaponChange | StatChange) =>
        change.scope === 'leading' && !change.option && !change.bearerOnly && reaches(change.units) && fielded(change)
      const weapons = (facts?.weaponChanges ?? []).filter(brought)
      const stats = (facts?.statChanges ?? []).filter(brought)
      return weapons.length || stats.length
        ? [{ source: name, ability, weapons, stats, bearers: null, someBearers: [], piece: name, answers }]
        : []
    }),
  )
  // What the unit is given by the characters it stands with comes first, as the catalogue credited it.
  return [...led, ...held, ...army]
}

/** A weapon profile's name as a rule names the weapon: without the mode a profile of several prints after it. */
const weaponNameKey = (name: string) =>
  plainQuotes(name)
    .replace(/^➤\s*/, '')
    .replace(/\s+-\s+.*$/, '')
    .trim()
    .toLowerCase()

/**
 * A weapon profile's values with the changes `vsShownChanges` finds made: those for its type, its weapon and the
 * abilities it has, on a weapon every model carrying it takes them for, by their keywords and as bearers; `carriers`
 * names the models that could take a weapon none carries.
 */
function withShownWeaponChanges(
  values: Datasheet['profiles'][number]['values'],
  weapon: { type: string; names: readonly string[]; carriers: ReadonlySet<string> },
  shown: readonly ShownChanges[],
) {
  let current = values
  const names = new Set(weapon.names.map(weaponNameKey))
  const weaponKeywords = () =>
    new Set(splitWeaponKeywords(current.find((value) => value.name === 'Keywords')?.value ?? '').map((keyword) => keyword.toLowerCase()))
  // Whether the weapon has an ability of this kind, as the simulator asks: Melta 3 and Melta 6 are both Melta. One no
  // kind is read for, as Psychic, by its name.
  const weaponHas = (ability: string) => {
    const kind = combatKeywordKind(ability)
    if (!kind) return weaponKeywords().has(ability.toLowerCase())
    return splitWeaponKeywords(current.find((value) => value.name === 'Keywords')?.value ?? '').some(
      (keyword) => combatKeyword(keyword)?.kind === kind,
    )
  }
  // A numbered ability the weapon already has at least as much of, as Sustained Hits 2 beside a Sustained Hits 1 granted.
  // The fewest and most a numbered ability gives, as the simulator bounds a roll (D3 is 1 to 3).
  const bounds = (amount: number | { dice: number; sides: number; bonus: number }) =>
    typeof amount === 'number' ? [amount, amount] : [amount.dice + amount.bonus, amount.dice * amount.sides + amount.bonus]
  /**
   * A numbered ability granted beside one of its kind the weapon has: none where the one it has gives at least as much
   * however it rolls; else it, in place of any it always gives at least as much as, so the strongest stands alone
   * whichever came first.
   */
  const strongest = (keyword: string, source: string) => {
    const granted = combatKeyword(keyword)
    const keywords = current.find((value) => value.name === 'Keywords')
    if (granted?.amount === undefined || granted.target || !keywords) return false
    const [low, high] = bounds(granted.amount)
    const held = splitWeaponKeywords(keywords.value).map((written) => ({ written, parsed: combatKeyword(written) }))
    const alike = held.flatMap(({ written, parsed }) =>
      parsed?.kind === granted.kind && parsed.amount !== undefined && !parsed.target ? [{ written, range: bounds(parsed.amount) }] : [],
    )
    if (!alike.length) return false
    if (alike.some(({ range }) => range[0]! >= high!)) return true
    const weaker = new Set(alike.filter(({ range }) => low! >= range[1]!).map(({ written }) => written))
    if (!weaker.size) return false
    current = current.map((value) =>
      value === keywords
        ? {
            ...value,
            value: [...held.map(({ written }) => written).filter((written) => !weaker.has(written)), keyword].join(', '),
            baseValue: value.baseValue ?? value.value,
            modifiers: [...new Set([...(value.modifiers ?? []), source])],
          }
        : value,
    )
    return true
  }

  const changes = shown
    .flatMap((rule) => rule.weapons.map((change) => ({ rule, change })))
    .toSorted((one, other) => Number(one.change.characteristic?.set === undefined) - Number(other.change.characteristic?.set === undefined))
  for (const { rule, change } of changes) {
    if (!change.profileTypes.includes(weapon.type)) continue
    if (change.weapon && !names.has(weaponNameKey(change.weapon))) continue
    if (change.weaponHas && !weaponHas(change.weaponHas)) continue
    if (change.weaponLacks && weaponHas(change.weaponLacks)) continue
    const limited = Boolean(change.bearerOnly || change.modelKeywords || change.excludedModelKeywords)
    const takes = (model: string) =>
      rule.answers(model, change) &&
      (!change.bearerOnly || rule.bearers === null || rule.bearers.some((bearer) => sameModel(bearer, model)))
    if (limited && !(weapon.carriers.size && [...weapon.carriers].every(takes))) continue
    const { keyword, characteristic } = change
    if (keyword && !weaponKeywords().has(keyword.toLowerCase()) && !strongest(keyword, rule.source))
      current = addGrantedWeaponAbilities(current, weapon.type, [{ keyword, source: rule.source, profileTypes: [weapon.type] }])
    // Changed as the simulator changes a characteristic (`adjustedCharacteristic`): a roll's bonus, as D6+4 to D6+5, a
    // skill within 2+ and 6+, and AP never above 0; a value it leaves alone stays uncredited.
    if (characteristic)
      current = current.map((value) => {
        if (datasheetCharacteristicKind(value.name) !== characteristic.kind) return value
        const adjusted = adjustedCharacteristic(value, characteristic.add ?? 0, [rule.source], characteristic.set)
        return adjusted.value === value.value ? value : adjusted
      })
  }
  return current
}

/** Whether the wargear a VS pick carries changes a characteristic, which only its datasheet in a roster shows. */
export function vsCarriesCharacteristicChanges(loaded: LoadedCatalogue, picked: VsRosterUnit) {
  const definitions = vsDefinitionsOf(loaded)
  if (!definitions) return false
  return [...vsCarriedAbilities(definitions, picked)].some(
    (ability) => vsRecordFactsOf(loaded, `ability:${ability}`)?.characteristics?.length,
  )
}

export type GrantedCharacteristics = {
  source: string
  changes: readonly CharacteristicChange[]
  bearers: readonly string[]
  /** The models only some of which bear the wargear, whose bearers the catalogue prints as a line of their own. */
  someBearers: readonly string[]
  ability: string
  /** The wargear that brings the change, by name, which such a line is annotated with. */
  piece: string
  /** The pieces taken in place of the wargear that brings the change. */
  displacedBy: readonly string[]
  /** The VS Data models every one of which bears it, by ID, which a line standing for them takes it by. */
  bearerIds?: readonly string[]
  /** How many of each VS Data model bear it, which a line several models share splits by (`bearerSplitsOf`). */
  groups?: readonly BearerGroup[]
  /** How many of the piece each of its bearers carries, where more than one, which its own line is named for. */
  copies?: number
}

/** The wargear a unit can carry whose own rules bring `ability`, by name. */
function bringingPieces(definitions: VsDataDefinitions, unit: string, ability: string) {
  const ids = [
    ...definitions.modelsOf(unit).flatMap((model) => Object.keys(model.data.wargear)),
    ...definitions.optionsOf(unit).flatMap((option) => option.data.choices),
  ]
  const all = new Set<string>()
  const add = (id: string) => {
    if (all.has(id)) return
    all.add(id)
    for (const inner of Object.keys(definitions.get('wargear', id)?.data.includes ?? {})) add(inner)
  }
  ids.forEach(add)
  return [...all].flatMap((id) => {
    const wargear = definitions.get('wargear', id)
    return wargear?.data.rules?.includes(ability) ? [wargear.name] : []
  })
}

/** The pieces an option offers in place of wargear that brings `ability`, and what each includes, by name. */
function displacingPieces(definitions: VsDataDefinitions, unit: string, ability: string) {
  const brings = (id: string): boolean => {
    const wargear = definitions.get('wargear', id)?.data
    return (wargear?.rules?.includes(ability) ?? false) || Object.keys(wargear?.includes ?? {}).some(brings)
  }
  const pieces = definitions
    .optionsOf(unit)
    .filter((option) => Object.keys(option.data.replaces ?? {}).some(brings))
    .flatMap((option) => option.data.choices.flatMap((id) => [id, ...Object.keys(definitions.get('wargear', id)?.data.includes ?? {})]))
    .filter((id) => !brings(id))
  return [...new Set(pieces.map((id) => definitions.get('wargear', id)?.name ?? id))]
}

const samePiece = (one: string, other: string) => plainQuotes(one).toLowerCase() === plainQuotes(other).toLowerCase()

/**
 * The grants whose bearer-only changes only some of a Unit line's models take, each of which prints on a line of its own
 * for its bearers, as the catalogue prints them: by count where the line alone stands for several VS Data models (`shared`), as
 * the Bullgryn's one line for its Bone 'ead too, where a Slabshield some of them swap for a Brute Shield splits it; else
 * where the line's model, by any name it goes by, is among those only some of which bear it, on a line no note marks or
 * one marked for that piece (`marked`).
 */
function bearerSplitsOf(
  granted: readonly GrantedCharacteristics[],
  line: {
    names: (grant: GrantedCharacteristics) => readonly string[]
    marked: (grant: GrantedCharacteristics) => boolean
    models: readonly string[]
    /** No other line of the sheet stands for any of `models`, as the catalogue's lines for a squad's loadouts all do. */
    alone: boolean
    fielded: (model: string) => number
  },
) {
  const shared = line.models.length > 1 && line.alone
  const total = line.models.reduce((sum, model) => sum + line.fielded(model), 0)
  const bearing = (grant: GrantedCharacteristics) =>
    (grant.groups ?? []).reduce(
      (sum, group) => sum + (group.modelId !== undefined && line.models.includes(group.modelId) ? group.bearers : 0),
      0,
    )
  const grants = granted.filter((grant) => {
    if (!grant.changes.some((change) => change.bearerOnly)) return false
    if (shared && grant.groups) return bearing(grant) > 0 && bearing(grant) < total
    return grant.someBearers.some((bearer) => line.names(grant).some((name) => samePiece(bearer, name))) && line.marked(grant)
  })
  // Whether every model of a shared line bears one count or another of a piece, each split off (`copies`), which leaves
  // the line itself standing for none of them, as a Shas'ui with one Shield Drone beside a Shas'vre with two.
  const splitBearing = new Map<string, number>()
  for (const grant of shared ? grants : [])
    if (grant.groups) splitBearing.set(grant.ability, (splitBearing.get(grant.ability) ?? 0) + bearing(grant))
  const covered = total > 0 && [...splitBearing.values()].some((n) => n === total)
  return { grants, shared, covered, models: line.models, fielded: line.fielded }
}

/**
 * A model's characteristics with what its unit's wargear changes, credited to the ability, so the simulator, which
 * reads the same ability, does not count it again; one the catalogue already credits to it stays as printed.
 */
export function withGrantedCharacteristics(
  values: Datasheet['profiles'][number]['values'],
  granted: readonly GrantedCharacteristics[],
  model: string,
  annotation: string,
  /**
   * `alone`: the VS Data models this line stands for (`models` less those another line is named for), where no other
   * line of the sheet stands for any of them (`bearerSplitsOf`).
   */
  line?: { models: readonly string[]; values: VsStatValues; alone?: readonly string[] },
  /** The line's own name, where the catalogue renames it for the pieces it carries (`marked`), as "Mortifier w/ sarcophagus". */
  renamed?: { from: string; marked: (grant: GrantedCharacteristics) => boolean },
) {
  const same = (one: string, other: string) => plainQuotes(one).toLowerCase() === plainQuotes(other).toLowerCase()
  // A line the catalogue annotates with a piece taken in place of the change's own, as "Bullgryn (Brute shield)" beside the
  // Slabshield, is that piece's bearers', so the change is not theirs; a line annotated otherwise keeps it. A line renamed
  // for the piece bringing the change is its bearers' under its own name.
  const displaced = (grant: GrantedCharacteristics) => Boolean(annotation) && grant.displacedBy.some((piece) => same(piece, annotation))
  const bears = (grant: GrantedCharacteristics) =>
    grant.bearers.some((bearer) => same(bearer, model) || (renamed?.marked(grant) && same(bearer, renamed.from))) && !displaced(grant)
  // A line that alone stands for its VS Data models, every one of which bears the change, bears it whatever the catalogue
  // names the line, as a Crucible Exalted Champion's "Exalted Champion (Crucible)" line is VS Data's Exalted Champion. It
  // is judged by the models the line itself stands for, so a "Terminator w/ Storm Shield" line beside a "Terminator" one
  // never takes the Terminators' change by ID.
  const standsForBearers = (grant: GrantedCharacteristics) =>
    Boolean(line?.alone?.length) && line!.alone!.every((id) => grant.bearerIds?.includes(id)) && !displaced(grant)
  // A line the catalogue names for the models VS Data names otherwise, as "Assault Terminator Sergeant w/ Storm Shield" for
  // the Terminator Sergeant, bears the change where it stands for a bearer and its name names the change, so a sergeant
  // and a Terminator taking the same shield both have its wound; the line for the claws they gave up does not.
  const named = (grant: GrantedCharacteristics) =>
    Boolean(line) &&
    (grant.bearerIds ?? []).some((id) => line!.models.includes(id)) &&
    [grant.source, grant.piece].some((piece) => plainQuotes(model).toLowerCase().includes(plainQuotes(piece).toLowerCase()))
  return values.map((printed) => {
    const kind = datasheetCharacteristicKind(printed.name)
    // A line that already prints its bearers' value apart from VS Data's, as the catalogue's Terminator with a storm
    // shield does, is not changed again.
    const printedApart = line?.values[kind] !== undefined && line.values[kind] !== printed.value
    // A value the catalogue already changes for the same piece, which it may credit as the wargear is spelt ("Storm
    // shield", "Regimental standard"), stays as printed, so a value is never changed twice.
    const applied = granted
      .filter(({ source }) => !printed.modifiers?.some((credited) => same(credited, source)))
      .flatMap((grant) =>
        grant.changes
          .filter(
            (change) =>
              change.kind === kind && (!change.bearerOnly || bears(grant) || ((named(grant) || standsForBearers(grant)) && !printedApart)),
          )
          .map((change) => ({ source: grant.source, change })),
      )
      // A set goes before an add, as VS Data defines.
      .toSorted((one, other) => Number(one.change.set === undefined) - Number(other.change.set === undefined))
    let current = printed.value
    const sources: string[] = []
    for (const { source, change } of applied) {
      const number = /^(\d+)(.*)$/.exec(current)
      if (!number) continue
      const changed = `${change.set ?? Number(number[1]) + (change.add ?? 0)}${number[2]}`
      if (changed === current) continue
      current = changed
      sources.push(source)
    }
    if (!sources.length) return printed
    return {
      ...printed,
      value: current,
      baseValue: printed.baseValue ?? printed.value,
      modifiers: [...(printed.modifiers ?? []), ...new Set(sources)],
    }
  })
}

/**
 * The Detachment options (`boughtOptionIds`) the selections hold at any depth, in the order the list holds them, by the
 * selection's own ID: a catalogue without the BSData tree has no definition for an option, so its selections are
 * matched by ID alone.
 */
function boughtOptionsIn(selections: readonly Selection[], optionIds: ReadonlySet<string>): string[] {
  const found = new Set<string>()
  const visit = (selection: Selection) => {
    if (optionIds.has(selection.id)) found.add(selection.id)
    selection.selections?.forEach(visit)
  }
  selections.forEach(visit)
  return [...found]
}

export function addGrantedInvulnerableSave(
  values: Datasheet['profiles'][number]['values'],
  owner: readonly string[],
  saves: readonly GrantedInvulnerableSave[],
  model: string,
  /** The profile, and the VS Data line it takes (`vsStatLineModelsOf`): the models it stands for, and whether it prints a save. */
  line?: { id: string; vs: { models: readonly string[] | null; saved: boolean } | null },
) {
  const printed = values.find((value) => value.name === 'InSv')
  // A line keeps the save it prints, but for a VS pick's, which takes a better one its wargear grants (a Wazbom
  // Blastajet's Force Field over its own), as the catalogue's modifiers once set it.
  if (printed && !line?.vs) return values
  const models = line?.vs?.models
  // A line takes a save by the VS Data models it stands for where it names them, as a Wraithknight with Ghostglaive's
  // line is VS Data's model of another name; else by the model it is named for. VS Data writes a typographic apostrophe
  // where the catalogue may write a straight one.
  const covers = (candidate: GrantedInvulnerableSave) =>
    Boolean(models?.length && candidate.modelIds?.length && models.every((id) => candidate.modelIds!.includes(id)))
  // A datasheet's own written save is on the models whose VS Data line prints one, never a Cyber-mastiff's beside them.
  const own = (candidate: GrantedInvulnerableSave) => !isWrittenInvulnerableSave(candidate.source) || line?.vs?.saved !== false
  const save = saves.find(
    (candidate) =>
      (candidate.originIds.some((id) => owner.includes(id)) && own(candidate)) ||
      (line !== undefined && candidate.profileIds?.includes(line.id)) ||
      covers(candidate) ||
      candidate.models?.some((name) => plainQuotes(name).toLowerCase() === plainQuotes(model).toLowerCase()),
  )
  if (!save) return values
  if (printed) {
    const roll = (value: string) => Number(/^(\d)\+$/.exec(value.trim())?.[1] ?? Number.NaN)
    if (isWrittenInvulnerableSave(save.source) || !(roll(save.value) < roll(printed.value))) return values
    return values.map((value) =>
      value === printed ? { ...value, value: save.value, baseValue: printed.value, modifiers: [save.source] } : value,
    )
  }
  // A model's own written save is its characteristic, not one the roster grants, so VS Data's typed save may stand for it.
  if (isWrittenInvulnerableSave(save.source)) return withInvulnerableColumn(values, { name: 'InSv', value: save.value })
  return withInvulnerableColumn(values, { name: 'InSv', value: save.value, baseValue: '', modifiers: [save.source] })
}

function addGrantedWeaponAbilities(
  values: Datasheet['profiles'][number]['values'],
  profileType: string,
  abilities: readonly GrantedWeaponAbility[],
) {
  const granted = abilities.filter((ability) => ability.profileTypes.includes(profileType))
  if (!granted.length) return values
  const keywords = values.find((value) => value.name === 'Keywords')
  if (!keywords) {
    return [
      ...values,
      {
        name: 'Keywords',
        value: [...new Set(granted.map((ability) => ability.keyword))].join(', '),
        baseValue: '',
        modifiers: [...new Set(granted.map((ability) => ability.source))],
      },
    ]
  }
  const printed = new Set(splitWeaponKeywords(keywords.value).map((keyword) => keyword.toLowerCase()))
  const additions = granted.filter((ability) => !printed.has(ability.keyword.toLowerCase()))
  if (!additions.length) return values
  const changed = {
    ...keywords,
    value: [...new Set([...splitWeaponKeywords(keywords.value), ...additions.map((ability) => ability.keyword)])].join(', '),
    baseValue: keywords.baseValue ?? keywords.value,
    modifiers: [...new Set([...(keywords.modifiers ?? []), ...additions.map((ability) => ability.source)])],
  }
  return values.map((value) => (value === keywords ? changed : value))
}

/**
 * The VS Data ability a profile on the datasheet stands for, as its summary reads it (`datasheetAbilitySummary`): a
 * record shared from another unit is the book's own unit's record of that rule where it has one, as a chaos book's Titan
 * reads its Chaos Titan's Titanic Fire Support where the shared profile's record is the Imperial Titan's. `own` says the
 * profile's record is that one already, as combat reads it (`rosterCombatRules`).
 */
function vsAbilityRecordOf(loaded: LoadedCatalogue, catalogueId: string, entryId: string, profileId: string) {
  const roster = loaded.vsRoster
  const links = roster?.abilities
  if (!roster || !links) return undefined
  const record = vsDataRecordOfBsdata(links.records, profileId, entryId)
  if (!record?.startsWith('ability:')) return undefined
  // A record frozen for this datasheet is its own already.
  const owner = links.records.bySheet[`${entryId}/${profileId}`] === undefined ? inBook(roster.units, catalogueId, entryId) : undefined
  const swapped = owner && !record.startsWith(`ability:${owner}.`) ? `${owner}.${record.slice(record.lastIndexOf('.') + 1)}` : undefined
  return swapped && links.names[swapped] ? { record: `ability:${swapped}`, own: false } : { record, own: true }
}

/**
 * The record of the sheet's VS Data unit that an ability no profile links stands for, by its name: one the unit lists among
 * its abilities or army rules, else the unit's own record of that name, as VS Data keys a Crucible sheet's `<unit>.crucible`
 * without listing it. A name's qualifier after a colon is the sheet's wording of it: "Damaged: 1-4 Wounds Remaining" is a
 * Sicaran's Damaged, where its unit's record says no more.
 */
export function unitRecordNamed(loaded: LoadedCatalogue, catalogueId: string, entryId: string, name: string): string | undefined {
  const unitId = vsUnitIdOf(loaded, catalogueId, entryId)
  const unit = unitId ? vsDefinitionsOf(loaded)?.get('unit', unitId) : undefined
  const names = loaded.vsRoster?.abilities?.names
  if (!unit || !names) return undefined
  const listed = [...(unit.data.abilities ?? []), ...(unit.data.armyRules ?? []), `${unit.id}.${routeSlug(name)}`]
  const named = (wanted: string) => listed.find((id) => names[id] !== undefined && joinKey(names[id]) === joinKey(wanted))
  return named(name) ?? (name.includes(':') ? named(name.slice(0, name.indexOf(':'))) : undefined)
}

/**
 * The VS Data ability id, without its `ability:` kind, a profile on the datasheet stands for (`vsAbilityRecordOf`), the
 * book's own unit's record where the profile's is shared: the id a reference page and an agent's summary read it by.
 */
export function vsDataAbilityIdOf(loaded: LoadedCatalogue, catalogueId: string, entryId: string, profileId: string) {
  return vsAbilityRecordOf(loaded, catalogueId, entryId, profileId)?.record.slice('ability:'.length)
}

/**
 * The abilities `merges` picks, of one kind and name, that stand for one VS Data record (`recordOf`) listed once, in the
 * first copy's place: the first with text, which a card shows the summary by and combat reads alone, then the sheet's own
 * record. With `withMergedIds`, the copy kept names the others' IDs (`mergedIds`).
 */
function mergedByRecord(
  abilities: Datasheet['abilities'],
  recordOf: (profileId: string) => { record: string; own: boolean } | undefined,
  merges: (ability: Datasheet['abilities'][number]) => boolean,
  withMergedIds = false,
) {
  type Ability = Datasheet['abilities'][number]
  const merged = new Map<Ability, string>()
  const kept = new Map<string, { ability: Ability; rank: number }>()
  for (const ability of abilities) {
    if (!merges(ability)) continue
    const read = recordOf(ability.id)
    if (!read) continue
    const key = JSON.stringify({ kind: ability.kind, record: read.record, name: ability.name.trim().toLowerCase() })
    const rank = (ability.description ? 2 : 0) + (read.own ? 1 : 0)
    merged.set(ability, key)
    if (rank > (kept.get(key)?.rank ?? -1)) kept.set(key, { ability, rank })
  }
  const placed = new Set<string>()
  return abilities.flatMap((ability) => {
    const key = merged.get(ability)
    if (key === undefined) return [ability]
    if (placed.has(key)) return []
    placed.add(key)
    const keep = kept.get(key)!.ability
    if (!withMergedIds) return [keep]
    const mergedIds = [...merged].flatMap(([other, otherKey]) => (otherKey === key && other !== keep ? [other.id] : []))
    return [mergedIds.length ? { ...keep, mergedIds } : keep]
  })
}

/**
 * A roster pick's sheet as a player reads it, with the copies of a wargear ability its models hold that stand for one VS
 * Data record, as a Captain's Relic Shield printed twice, shown once, as its reference sheet shows them (#3066). The
 * pick's sheet itself keeps every copy, which combat finds each piece's bearers by (`heldBy`) and a saved alert by its key;
 * the copy shown names the others (`mergedIds`), so its alert button finds an alert saved on one of them.
 *
 * A granted chip repeating an ability the sheet holds, as a Canoness with Jump Pack's Condemnatory Psalms, which grants
 * itself, beside her Seraphim's own copy, shows only that copy, as a Detachment's grant does (`unheldGrants`). The pick's
 * sheet keeps the chip, so combat, CP gains and alerts read what they did; the copy shown names the chip's alert key
 * (`mergedKeys`), so its alert button shows and turns off an alert saved on the chip, which still fires for the unit.
 */
export function shownPickSheet(loaded: LoadedCatalogue, catalogueId: string, entryId: string, sheet: Datasheet | null) {
  if (!sheet) return sheet
  type Ability = Datasheet['abilities'][number]
  const merged = mergedByRecord(
    sheet.abilities,
    (profileId) => vsAbilityRecordOf(loaded, catalogueId, entryId, profileId),
    (ability) => ability.kind === 'wargear',
    true,
  )
  const granted = (ability: Ability) => ability.id.startsWith('granted:')
  const holderOf = grantHolder(merged.filter((ability) => !granted(ability)))
  const repeated = new Map<Ability, string[]>()
  const kept = merged.filter((ability) => {
    const holder = granted(ability) ? holderOf(ability) : undefined
    if (!holder) return true
    const key = reminderKey(ability)
    if (key !== reminderKey(holder)) repeated.set(holder, [...(repeated.get(holder) ?? []), key])
    return false
  })
  const abilities = kept.map((ability) => {
    const keys = repeated.get(ability)
    return keys ? { ...ability, mergedKeys: [...new Set(keys)] } : ability
  })
  return abilities.length === sheet.abilities.length ? sheet : { ...sheet, abilities }
}

function weaponAbilitiesInSelectedUnit(context: DatasheetContext, loaded: LoadedCatalogue): GrantedWeaponAbility[] {
  const { unitSelectionIndex } = context
  if (unitSelectionIndex === undefined) return []
  const found = new Map<string, GrantedWeaponAbility>()
  const add = (granted: GrantedWeaponAbility) =>
    found.set(`${granted.keyword.toLowerCase()}:${granted.profileTypes.join(',')}:${granted.source}`, granted)
  for (const { name, facts } of vsHoldingAt(loaded, context, unitSelectionIndex)?.held() ?? [])
    if (facts?.ownWeaponGrant) add({ keyword: facts.ownWeaponGrant.keyword, source: name, profileTypes: facts.ownWeaponGrant.profileTypes })
  return [...found.values()]
}

function weaponAbilitiesInAttachedUnit(context: DatasheetContext, loaded: LoadedCatalogue): GrantedWeaponAbility[] {
  const { unitSelectionIndex } = context
  const companionIndexes = context.companions ?? []
  if (unitSelectionIndex === undefined || !companionIndexes.length) return []
  const found = new Map<string, GrantedWeaponAbility>()
  const add = (granted: GrantedWeaponAbility) =>
    found.set(`${granted.source}:${granted.keyword}:${granted.profileTypes.join(',')}`, granted)
  // The whole unit reads VS Data alone or the catalogue's words: `companions` leaves out the selected pick, so asking
  // `vsOnlyAt` at a companion would miss a catalogue pick selected beside it.
  const vsOnly = vsOnlyAt(context, unitSelectionIndex)
  // The simulator gives a VS pick's unit the weapon ability from the rule's combat reading where it reaches the unit its
  // leader leads, which follows the rule's toggle, so the sheet it fields leaves it off, as it does such a rule's save:
  // a Deathwing Strikemaster's Tactical Precision switched off takes Lethal Hits from the unit it leads (#3516). Only a
  // reading combat applies gives it back: an ability that changes no roll, as Swift Assault's Assault, rides only in the
  // reading a datasheet shows, so the sheet keeps it.
  const readByRule = (facts: TextFacts | undefined) => {
    const keyword = facts?.ledWeaponGrant?.keyword
    return Boolean(
      keyword &&
      vsOnly &&
      context.forCombat &&
      facts?.combat?.judging.reachesAttached &&
      facts.combat.leaves.some((leaf) =>
        leaf.compiled?.choices.some((choice) => choice.effects.some((effect) => effect.keyword === keyword)),
      ),
    )
  }
  for (const at of [unitSelectionIndex, ...companionIndexes]) {
    for (const { name, facts } of vsHoldingAt(loaded, context, at)?.held() ?? [])
      if (facts?.ledWeaponGrant && !readByRule(facts))
        add({ keyword: facts.ledWeaponGrant.keyword, source: name, profileTypes: facts.ledWeaponGrant.profileTypes })
  }
  return [...found.values()]
}

/**
 * The line a sheet prints for the bearers of a grant some of a line's models take (`bearerSplitsOf`): its ID, by the
 * ability and the copies of the piece they carry (`vsHeldCopies`), as the simulator's, and its name, as "Broadside
 * Battlesuits (2× Shield Drone)".
 */
const bearerLineOf = (lineId: string, lineName: string, grant: GrantedCharacteristics, piece = grant.piece) => ({
  id: vsBearerLineId(lineId, vsHeldCopies(vsAbilityId(grant.ability), grant.copies)),
  name: `${lineName} (${grant.copies ? `${grant.copies}× ` : ''}${piece})`,
})

/**
 * The characteristic changes `vsShownChanges` finds, as the sheet's Unit lines take them: one only some models take, by
 * their keywords or as its bearers, lands on the lines of those models alone.
 */
function shownCharacteristics(shown: readonly ShownChanges[], lines: readonly string[]): GrantedCharacteristics[] {
  return shown.flatMap(({ source, ability, stats, bearers, bearerIds, someBearers, piece, answers }) => {
    // The changes a rule makes on the same models are one grant, so a bearer's line of its own prints all of them.
    const grants = new Map<string, GrantedCharacteristics>()
    for (const change of stats) {
      // A save is placed as the granted saves are (`invulnerableSavesInSelectedUnit`).
      if (change.kind === 'invulnerable-save') continue
      const limited = Boolean(change.bearerOnly || change.modelKeywords || change.excludedModelKeywords)
      const bearing = (line: string) =>
        answers(line, change) && (!change.bearerOnly || bearers === null || bearers.some((bearer) => sameModel(bearer, line)))
      const on = limited ? lines.filter(bearing) : []
      // A bearer's change some of a line's models take prints on a line of their own (`bearerSplitsOf`).
      const some = change.bearerOnly ? someBearers : []
      const made = {
        kind: change.kind,
        ...(change.add !== undefined ? { add: change.add } : {}),
        ...(change.set !== undefined ? { set: change.set } : {}),
        ...(limited ? { bearerOnly: true as const } : {}),
      }
      // A bearer's change also lands by the VS Data models bearing it, on a line standing for them whatever its name.
      const ids = change.bearerOnly && bearers !== null ? (bearerIds ?? []) : []
      const key = JSON.stringify([limited, on, some, ids])
      const grant = grants.get(key)
      if (grant) grants.set(key, { ...grant, changes: [...grant.changes, made] })
      else
        grants.set(key, {
          source,
          changes: [made],
          bearers: on,
          ...(ids.length ? { bearerIds: ids } : {}),
          someBearers: some,
          ability,
          piece,
          displacedBy: [],
        })
    }
    return [...grants.values()]
  })
}
