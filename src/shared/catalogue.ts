import { boughtDetachmentIds } from './rosterDetachments'
import {
  type AbilityRemoval,
  type CharacteristicChange,
  type PickedGrant,
  type StatChange,
  type UnitKeywordPath,
  type WeaponChange,
  grantedOutright,
} from '../core/textFacts'
import { datasheetCharacteristicKind, isWrittenInvulnerableSave, withInvulnerableColumn } from '../core/datasheetStructure'
import { abilityKey } from './vsDataAbilities'
import { normalizedName, normalizedNameVariants, withoutFactionPrefix } from '../core/name'
import { adjustedCharacteristic } from '../core/combatRules'
import { combatTextKey } from '../core/combatRuleText'
import {
  combatKeyword,
  combatKeywordKind,
  combatKeywordPhraseMatches,
  weaponKeywordOccurrences,
  withWeaponKeywordOccurrences,
} from '../core/combatKeywords'
import { countBy, remember, uniqueBy } from '../core/collections'
import type { Selection } from '../core/roster'
import { carrierModelProfiles, type CombatCarrier } from '../core/combatLoadout'
import type { ModelLine } from '../core/battle'
import { modelKindLines, modelLineDrafts } from '../core/modelLines'
import { MODEL_LINES_MAX } from '../core/commands'
import { splitWeaponKeywords } from '../core/ruleReference'
import { matchesKeywordSelector, normalizeKeywordSelector } from '../core/keywords'
import type { LoadedCatalogue } from './catalogueIndex'
import { grantLocalKey, heldPerModel, onBearers, parsedAbilityGrants } from './catalogueAbilityGrants'
import type { GrantedAbility } from './rosterDeployment'
import { removesAbility } from './removedAbilities'
import type { Datasheet } from '../contracts/catalogue'
import type { VsStatValues } from './vsDataProfiles'
import { vsDefinitionsOf, vsUnitDefinitionOf } from './vsDataBuild'
import { vsDataBook, vsRecordFactsOf } from './vsDataLegality'
import { joinsArmyByRule, vsArmyRules } from './detachmentRecords'
import { outsideArmyFaction } from './vsDataOffers'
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
  vsActingAbilities,
  vsCarriedAbilities,
  vsHeldAbilities,
  vsLinkedAbilities,
} from '../core/vsDataRoster'
import { vsAbilityId, vsBearerLineId, vsHeldCopies } from '../core/vsDataBuild'
import { bearerOnlyIn } from '../core/combatReading'
import { plainQuotes } from '../core/text'
import { compositionLines, unitSize } from './vsDataUnitLines'
import type { CustomUnit } from '../core/customUnits'
import { withCustomLines } from './customLines'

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
 * Null where the profiles disagree, as a sergeant and his veterans, since a unit is tracked as one
 * row, or where none states wounds: either way the unit is counted in models.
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

/**
 * Nothing for a unit of one kind, or where the lines would not add up to the unit, since a line the
 * player cannot match to a model is worse than counting the whole; a line's wounds are named only
 * where the unit has no single number for them.
 */
export function modelLinesOf(
  carriers: readonly CombatCarrier[],
  wargear: readonly { name: string; count: number }[],
  models: number,
  sheet: Datasheet | null,
  /**
   * Name each line's wounds even where the sheet's lines agree, as where the lines a unit stood on
   * before differ.
   */
  named = false,
  sized?: ReadonlySet<string>,
): ModelLine[] | undefined {
  const lines = modelLineDrafts(carriers, wargear)
  if (lines.length < 2 || lines.length > MODEL_LINES_MAX || lines.reduce((total, line) => total + line.models, 0) !== models)
    return undefined
  const profiles = sheet?.profiles.filter((profile) => profile.type.toLowerCase() === 'unit') ?? []
  const mixed = named || woundsOf(profiles) === null
  return lines.map(({ carriers: held, model: _model, ...line }) => {
    const [first] = held
    const wounds = mixed ? woundsOf(carrierModelProfiles(carriers[first!]!, profiles).map((at) => profiles[at]!)) : null
    const { model } = carriers[first!]!
    const kept = model !== undefined && sized?.has(model) && held.every((at) => carriers[at]!.model === model)
    return { ...line, ...(kept ? { model } : {}), ...(wounds === null ? {} : { wounds }) }
  })
}

/**
 * Nothing where the lines would not add up to the unit, which the list then writes as wargear it
 * holds.
 */
export function modelKindLinesOf(carriers: readonly CombatCarrier[], wargear: readonly { name: string; count: number }[], models: number) {
  const lines = modelKindLines(carriers, wargear)
  return lines.length && lines.reduce((total, line) => total + line.models, 0) === models ? lines : undefined
}

/** Null where they differ, or where a model names no profile. */
export function fieldedWoundsOf(carriers: readonly CombatCarrier[], sheet: Datasheet): number | null {
  const profiles = sheet.profiles.filter((profile) => profile.type.toLowerCase() === 'unit')
  const fielded = carriers.map((carrier) => carrierModelProfiles(carrier, profiles))
  if (fielded.some((at) => !at.length)) return null
  return woundsOf([...new Set(fielded.flat())].map((at) => profiles[at]!))
}

export type DatasheetContext = {
  selections: readonly Selection[]
  unitSelectionIndex?: number
  companions?: readonly number[]
  host?: number
  /**
   * Read only where a leader's grant asks, since the role can turn on the unit's keywords in the
   * list.
   */
  leads?: () => boolean
  /** Used in place of `companions`' trees, where a unit with no catalogue tree has none. */
  attachedUnits?: () => readonly { keywords: readonly string[]; names: readonly string[]; host: boolean; unit?: string }[]
  /** The pick's VS Data unit where `vsAtSelection` gives none, as in pricing. */
  vsUnit?: VsRosterUnit
  /** The VS Data of the release that built the pick; the list's where absent. */
  vsDefinitions?: VsDataDefinitions
  unitKeywords?: readonly string[]
  /** Each VS pick's VS Data unit by its place in `selections`. */
  vsAtSelection?: Readonly<Record<number, VsRosterUnit>>
  /** The roster pick behind a selection, whose index can include Detachments. */
  pickAtSelection?: (selectionIndex: number) => number | undefined
  vsRoster?: VsRoster
  /**
   * The list's own book, where the sheet is read with another, as an allied pick's is: the list's
   * Detachment rules hold under its Army Faction.
   */
  listCatalogueId?: string
  /**
   * A simulator sheet leaves off the changes the simulator applies from the same rules' combat
   * readings (`vsShownChanges`), which would otherwise count twice, but keeps one under the option
   * the pick's allegiance takes.
   */
  forCombat?: true
}

/**
 * A pair with one member the catalogue builds reads as the catalogue reads it, whole, until no
 * saved list fields one.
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
 * With `ownRules` false, only the rules it links because of the list, and those its other
 * selections and leaders give it.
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
 * Each granted ability keeps the core ability VS Data types for it, so deployment reads its value
 * rather than its name.
 */
export function contextualAbilitiesIn(
  loaded: LoadedCatalogue,
  catalogueId: string,
  entryId: string,
  context: ContextualAbilityContext,
  { ownRules = true }: { ownRules?: boolean } = {},
): GrantedAbility[] {
  const detachmentGrants = () => detachmentDeploymentGrantsIn(loaded, catalogueId, context, context.unitKeywords)
  const distinct = (abilities: readonly GrantedAbility[]) => uniqueBy(abilities, (ability) => JSON.stringify([ability.name, ability.core]))
  const removed = removedAbilitiesIn(loaded, context)
  const vsOnly = vsOnlyAt(context, context.unitSelectionIndex)
  // Under the names its sheet prints (`vsOnlySheet`), one its player took away among them, since
  // what a transport carries stands as printed.
  const picked = context.unitSelectionIndex === undefined ? undefined : context.vsAtSelection?.[context.unitSelectionIndex]
  const vsDefinitions = ownRules && picked ? (context.vsDefinitions ?? vsDefinitionsOf(loaded)) : null
  const vsOwn = vsDefinitions ? [...vsHeldAbilities(vsDefinitions, picked!)].map((id) => loaded.vsRoster?.abilities?.names[id] ?? id) : []
  return distinct([
    ...vsOwn.filter((name) => !removed.some((removal) => removesAbility(removal, { name }))).map((name) => ({ name })),
    ...(vsOnly
      ? grantedAbilitiesInAttachedUnit(
          context.unitSelectionIndex,
          context.companions ?? [],
          (at) => vsHoldingAt(loaded, context, at),
          () => vsKeywordNamesAt(loaded, context),
          (at) => vsReferencesAt(loaded, context, at),
          removed,
        )
      : []),
    // A grant under a condition is no deployment ability yet.
    ...detachmentGrants().filter((ability) => !removed.some((removal) => removesAbility(removal, ability))),
  ])
}

export function vsEnhancementGrantsOf(loaded: LoadedCatalogue, picked: VsRosterUnit): GrantedAbility[] {
  const grants = picked.enhancement ? vsRecordFactsOf(loaded, `ability:${picked.enhancement}`)?.abilityGrants?.grants : undefined
  return (grants ?? []).flatMap((grant) =>
    grantedOutright(grant) ? [{ name: grant.written, ...(grant.core ? { core: grant.core } : {}) }] : [],
  )
}

/**
 * An ability granted to its bearer counts only where every model bears it, as a Tomb Blade's
 * Shadowloom gives Stealth, while a keyword is the unit's from any model; one that holds model by
 * model (`heldPerModel`), as Deadly Demise, shows for its bearers alone.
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
      if (partly && (grant.localId || !heldPerModel(grant.written, grant.core))) return []
      const source = vsAbilityId(ability)
      const local = grantLocalKey(source, grant)
      return [
        {
          id: local || `granted:${source}:${abilityKey(grant.written)}`,
          name: grant.written,
          source: names?.[ability] ?? ability,
          description: null,
          kind: 'core' as const,
          ...(grant.core ? { core: grant.core } : {}),
          ...(local ? { grantLocalId: local, ...(grant.statedIn ? { grantStatedIn: grant.statedIn } : {}) } : {}),
          ...(partly ? { condition: onBearers(share) } : {}),
          ...(grant.keyword ? { keyword: true as const } : {}),
        },
      ]
    })
  })
}

/**
 * A granted keyword has no ability text, so the datasheet lists one its unit holds outright among
 * its keywords (`splitGrantedKeywords`).
 */
type GrantedChip = Datasheet['abilities'][number] & { keyword?: true }
type GrantSources = NonNullable<GrantedChip['grantSources']>

const conditionalFeelNoPainOf = (core: CoreAbility | undefined, against: NonNullable<GrantedChip['conditionalFeelNoPain']>['against']) =>
  core?.ability === 'feel-no-pain' ? { threshold: core.threshold, ...(against ? { against } : {}) } : undefined

/**
 * A keyword granted under a condition or to some models stays a chip, as the keyword line names
 * neither.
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

/** As Thunderhawk Insertion's Deep Strike for one GRAVIS, PHOBOS or TACTICUS unit. */
export function offeredPicksIn(
  loaded: LoadedCatalogue,
  catalogueId: string,
  entryId: string,
  context: Pick<DatasheetContext, 'selections' | 'unitSelectionIndex' | 'vsAtSelection'>,
): { rule: string; grant: PickedGrant }[] {
  const at = context.unitSelectionIndex
  const holding = at === undefined ? null : vsHoldingAt(loaded, context, at)
  const found = new Map<string, { rule: string; grant: PickedGrant }>()
  for (const { name, facts } of holding?.unshown() ?? [])
    for (const grant of facts?.pickedGrants ?? []) found.set(JSON.stringify([name, grant]), { rule: name, grant })
  return [...found.values()]
}

export function vsCompositionOf(loaded: LoadedCatalogue, catalogueId: string, entryId: string) {
  const found = vsUnitDefinitionOf(loaded, catalogueId, entryId)
  if (!found) return null
  const { definitions, unit } = found
  const name = (id: string) => definitions.get('model', id)?.name ?? id
  return compositionLines({
    sizes: unit.data.sizes,
    models: definitions.modelsOf(unit.id).map((model) => ({ name: model.name, min: model.data.min, max: model.data.max })),
    ...(unit.data.defaultModels
      ? { defaultModels: Object.entries(unit.data.defaultModels).map(([id, count]) => [name(id), count] as [string, number]) }
      : {}),
  })
}

/** For pages that print no composition lines. */
export function vsModelCountOf(loaded: LoadedCatalogue, catalogueId: string, entryId: string) {
  const found = vsUnitDefinitionOf(loaded, catalogueId, entryId)
  if (!found) return {}
  const { definitions, unit } = found
  const { size, most } = unitSize({ sizes: unit.data.sizes, models: definitions.modelsOf(unit.id).map((model) => model.data) })
  return most > 0 ? { modelCount: `${size} ${most === 1 ? 'model' : 'models'}` } : {}
}

type Keywords = { keywords: string[]; modelKeywords: NonNullable<Datasheet['modelKeywords']> }

export function modelOnlyKeywords(models: readonly { name: string; keywords: string[] }[]): Keywords['modelKeywords'] {
  // Faction keywords are the unit's, though the data links them only on Marneus Calgar and not his
  // Victrix Honour Guard.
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
type GrantedInvulnerableSave = {
  value: string
  source: string
  sourceId?: string
  models?: readonly string[]
  /** Lands the save on the lines standing for these models alone. */
  modelIds?: readonly string[]
}
type BearerGroup = { model: string; modelId?: string; bearers: number; models: number; copies?: number }

const boughtOptionIds = (loaded: LoadedCatalogue, catalogueId: string) =>
  new Set(boughtDetachmentIds(loaded, catalogueId, loaded.detachments.get(catalogueId)?.options.map((option) => option.id) ?? []))

/**
 * `outsideArmyFaction` marks a rule its record holds under another Army Faction than the book's;
 * null where VS Data names the Detachment none.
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
 * A rule held under another Army Faction does nothing in this list; null where VS Data names the
 * Detachment none.
 */
export function vsDetachmentRules(loaded: LoadedCatalogue, catalogueId: string, detachmentId: string) {
  return vsDetachmentRuleRecords(loaded, catalogueId, detachmentId)?.flatMap(({ outside, ...rule }) => (outside ? [] : [rule])) ?? null
}

const CHOSEN_ONLY = ' is chosen'

type DetachmentGrantHolder = {
  keywords: readonly string[]
  attached: boolean
  companions: () => readonly DetachmentGrantCompanion[]
  /** False for the bodyguard unit itself and for a unit supporting it. */
  leads: () => boolean
}
type DetachmentGrantCompanion = { keywords: readonly string[]; names: readonly string[]; host: boolean; unit?: string }

const factionAbilitiesCache = new WeakMap<object, ReadonlySet<string>>()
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
 * An attached unit is matched by the keywords of all its units, so a Leader takes what its
 * bodyguard unit is given; a grant to units picked as the battle begins is left to `pickedGrants`,
 * and one under a condition or option is starred so neither the simulator nor deployment reads it
 * as held.
 */
function abilitiesFromDetachments(
  loaded: LoadedCatalogue,
  listCatalogueId: string,
  selections: readonly Selection[],
  holder: () => DetachmentGrantHolder,
  removals: () => readonly AbilityRemoval[],
): Datasheet['abilities'] {
  const optionIds = boughtOptionIds(loaded, listCatalogueId)
  if (!optionIds.size) return []
  const granting = uniqueBy(
    boughtOptionsIn(selections, optionIds).flatMap((optionId) => vsDetachmentRules(loaded, listCatalogueId, optionId) ?? []),
    (rule) => rule.id,
  ).flatMap(({ id, name, facts }) => {
    // The unit's keywords already hold a rule's keyword grants.
    const grants = facts?.abilityGrants?.grants.filter((grant) => !('keyword' in grant && grant.keyword)) ?? []
    return grants.length ? [{ id, name, grants }] : []
  })
  if (!granting.length) return []
  const removed = removals()
  // Reading the unit's keywords is a roster evaluation, so it waits for a rule that grants
  // something, and its companions' for a grant that asks for them.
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
      local?: string
      sources: Set<string>
      ids: Set<string>
      records: Set<string | undefined>
      stated: Set<string | undefined>
      cores: Set<string | undefined>
      against?: NonNullable<GrantedChip['conditionalFeelNoPain']>['against']
    }
  >()
  for (const rule of granting) {
    const reaching = rule.grants.filter((grant) => {
      if (grant.recipient === 'bearer') return false
      if (grant.recipient === 'leader') return leads() && others().some((unit) => unit.host && named(grant.recipients, unit.keywords))
      if (grant.recipient === 'models' && !matchesKeywordSelector(grant.models, keywords)) return false
      return unitNamed(grant.recipients)
    })
    const beside = reaching.some((grant) => grant.attached || grant.target !== undefined || grant.counterpartUnits) ? others() : []
    // A counterpart is matched only by the keywords of the units beside it, so an unattached unit
    // meets none, nor does a companion named Tech-Priest without the keyword.
    const references = beside.flatMap((unit) => unit.keywords)
    // VS Data names each ability as printed (`named`), so a name only containing a deployment
    // ability, as Localised Stealth Projectors, stays whole.
    const unitIds = beside.flatMap(({ unit }) => (unit ? [unit] : []))
    for (const grant of parsedAbilityGrants({ matched: true, grants: reaching }, attached, [], true, references, unitIds)) {
      if (typedGrantRemoved(grant, removed)) continue
      const limited = Boolean(grant.condition || grant.option || grant.conditional)
      // By its whole name, so Protocol (Alpha) and Protocol (Beta) stay two abilities.
      const local = grantLocalKey(vsAbilityId(rule.id), grant)
      const key = JSON.stringify([
        local ?? grant.name.trim().toLowerCase(),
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
        local,
        sources: new Set(),
        ids: new Set(),
        records: new Set(),
        stated: new Set(),
        cores: new Set(),
        against: grant.against,
      }
      granted.sources.add(rule.name)
      granted.ids.add(rule.id)
      granted.records.add(grant.record)
      granted.stated.add(grant.statedIn)
      granted.cores.add(grant.core && JSON.stringify(grant.core))
      found.set(key, granted)
    }
  }
  return [...found.values()].map(
    ({ name, models, condition, conditional, option, local, sources, ids, records, stated: statedIn, cores, against }) => {
      const rules = [...sources].toSorted()
      // VS Data types no words for a further condition, so the chip names the rules whose summaries
      // give it.
      const stated = [condition, option ? `while ${option}${CHOSEN_ONLY}` : conditional && `while ${rules.join(' or ')} applies`]
        .filter(Boolean)
        .join(' ')
      // One rule can give abilities of one name to the unit, to some models, or under a condition, so
      // the ID holds all three whole.
      const scope = local ? JSON.stringify([models, condition, conditional, option]) : JSON.stringify([name, models ?? '', stated])
      // Kept only where every rule giving the ability links the same record.
      const record = records.size === 1 ? [...records][0] : undefined
      // The rule whose summary states an ability with no record of its own, for the chip's text
      // alone, as that record's other facts are the granting rule's.
      const statedBy = !record && statedIn.size === 1 ? [...statedIn][0] : undefined
      const identity = typedCore(cores)
      const core = stated ? undefined : identity
      const conditionalFeelNoPain = stated ? conditionalFeelNoPainOf(identity, against) : undefined
      return {
        id: local ? `${local}:${scope}` : ['granted', ...[...ids].toSorted().map(vsAbilityId), abilityKey(name), scope].join(':'),
        name: stated && !name.endsWith('*') ? `${name}*` : name,
        source: rules.join(', '),
        description: null,
        kind: 'core' as const,
        ...(core ? { core } : {}),
        ...(conditionalFeelNoPain ? { conditionalFeelNoPain, grantSources: [...ids].map((id) => ({ record: id })) } : {}),
        ...(local ? { grantLocalId: local } : {}),
        ...(record ? { grantRecord: record } : {}),
        ...(statedBy ? { grantStatedIn: statedBy } : {}),
        ...(record && vsFactionAbilities(loaded).has(record) ? { factionAbility: true as const } : {}),
        ...(models ? { models } : {}),
        ...(stated ? { condition: stated } : {}),
      }
    },
  )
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

const selectorKeyword = (keyword: string) => normalizeKeywordSelector(withoutFactionPrefix(keyword))

/**
 * A keyword only one model's record gives counts for that model alone, as a Tech-Priest's among
 * troopers.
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

function detachmentGrantsIn(loaded: LoadedCatalogue, catalogueId: string, context: DetachmentGrantContext, keywords?: readonly string[]) {
  const at = context.unitSelectionIndex
  const vsPick = (at === undefined ? undefined : context.vsAtSelection?.[at]) ?? context.vsUnit
  if (at === undefined && !keywords && !vsPick) return []
  const companionIndexes = context.companions ?? []
  const ownKeywords = () => {
    const fielded = vsPick
      ? vsCompanionOf(loaded, context, vsPick, context.unitKeywords, context.vsDefinitions ?? vsDefinitionsOf(loaded))?.keywords
      : undefined
    return fielded ?? (keywords ?? []).map(selectorKeyword)
  }
  const holder = (): DetachmentGrantHolder => ({
    keywords: ownKeywords(),
    attached: companionIndexes.length > 0 || context.attachedUnits !== undefined,
    companions: () => {
      if (context.attachedUnits)
        return context.attachedUnits().map((unit) => ({
          keywords: unit.keywords.map(selectorKeyword),
          names: unit.names.map(normalizeKeywordSelector),
          host: unit.host,
          unit: unit.unit,
        }))
      return companionIndexes.map((companion) => {
        const picked = context.vsAtSelection?.[companion]
        const vs = picked ? vsCompanionOf(loaded, context, picked) : null
        return { keywords: vs?.keywords ?? [], names: vs?.names ?? [], host: companion === context.host, unit: picked?.unit }
      })
    },
    // The role is the one the list's check gives it in this army, so a unit that supports there, as
    // Cato Sicarius beside Marneus Calgar, leads nothing.
    leads: () => context.leads?.() === true,
  })
  return abilitiesFromDetachments(loaded, context.listCatalogueId ?? catalogueId, context.selections, holder, () =>
    removedAbilitiesIn(loaded, context),
  )
}

/**
 * None held under a condition; a models' grant counts only where every fielded model holds its
 * keyword.
 */
function detachmentDeploymentGrantsIn(
  loaded: LoadedCatalogue,
  catalogueId: string,
  context: DetachmentGrantContext,
  keywords?: readonly string[],
) {
  const at = context.unitSelectionIndex
  const picked = (at === undefined ? undefined : context.vsAtSelection?.[at]) ?? context.vsUnit
  // Read in the release that built the pick (`vsDefinitions`), as pricing reads its keywords.
  const pickDefinitions = () => context.vsDefinitions ?? vsDefinitionsOf(loaded)
  const unitKeywords = (vs: VsRosterUnit) => {
    const given = keywords ?? context.unitKeywords
    const definitions = given || !context.vsRoster ? null : pickDefinitions()
    return given ?? (definitions && context.vsRoster ? vsKeywordsOf(definitions, context.vsRoster, vs) : undefined)
  }
  let models: readonly (readonly string[])[] | undefined
  const modelKeywords = (vs: VsRosterUnit) => (models ??= vsFieldedModelKeywords(pickDefinitions(), vs, unitKeywords(vs)))
  // A pick with no VS Data unit is its one model, which the grant reached by the unit's keywords.
  const everyModel = (keyword: string) =>
    picked
      ? modelKeywords(picked).length > 0 && modelKeywords(picked).every((held) => matchesKeywordSelector(keyword, held))
      : at !== undefined
  return detachmentGrantsIn(loaded, catalogueId, context, keywords).flatMap((ability): GrantedAbility[] =>
    ability.condition || (ability.models && !everyModel(ability.models)) ? [] : [ability],
  )
}

export function withDetachmentGrants(loaded: LoadedCatalogue, catalogueId: string, context: DatasheetContext, sheet: Datasheet): Datasheet {
  const granted = unheldGrants(detachmentGrantsIn(loaded, catalogueId, context, sheet.keywords), sheet.abilities)
  return granted.length ? { ...sheet, abilities: [...sheet.abilities, ...granted] } : sheet
}

export function withVsWargearGrants(loaded: LoadedCatalogue, picked: VsRosterUnit, sheet: Datasheet): Datasheet {
  // An assault launcher's EXPLOSIVES on one Centurion of three is the unit's keyword, which the
  // roster's keywords then add (`withVsKeywords`).
  const { abilities, keywords } = splitGrantedKeywords(vsWargearGrantsOf(loaded, picked))
  const granted = unheldGrants(abilities, sheet.abilities)
  return withGrantedKeywords(granted.length ? { ...sheet, abilities: [...sheet.abilities, ...granted] } : sheet, keywords)
}

function withGrantedKeywords(sheet: Datasheet, keywords: ReadonlyMap<string, ReadonlySet<string>>): Datasheet {
  const held = new Set((sheet.grantedKeywords ?? []).map(({ keyword }) => keyword.toUpperCase()))
  const grantedKeywords = [...keywords].flatMap(([keyword, sources]) =>
    held.has(keyword.toUpperCase()) ? [] : [{ keyword, sources: [...sources].toSorted() }],
  )
  return grantedKeywords.length ? { ...sheet, grantedKeywords: [...(sheet.grantedKeywords ?? []), ...grantedKeywords] } : sheet
}

/**
 * A change only some of a line's models bear prints on a line of their own, named for the piece, as
 * a Tomb Blade's Shieldvanes.
 */
export function withVsShownCharacteristics(
  loaded: LoadedCatalogue,
  catalogueId: string,
  context: DatasheetContext,
  sheet: Datasheet,
  custom?: CustomUnit,
): Datasheet {
  const at = context.unitSelectionIndex
  const picked = at === undefined ? undefined : context.vsAtSelection?.[at]
  const lines = sheet.vsUnitId ? withCustomLines(loaded.vsProfiles, custom)?.lines[sheet.vsUnitId]?.unit : undefined
  const definitions = vsDefinitionsOf(loaded)
  if (!picked || !lines?.length || !definitions) return sheet
  const units = sheet.profiles.filter((profile) => profile.type === 'Unit')
  // Without the mark a sheet prints its faction keywords under.
  const keywords = sheet.keywords.map((keyword) => keyword.replace(/^Faction: /, ''))
  const granted = [
    ...characteristicsInSelectedUnit(context, loaded, sheet.abilities),
    ...shownCharacteristics(
      vsShownChanges(loaded, context, catalogueId, keywords, sheet.modelKeywords),
      units.map((profile) => profile.name),
      context.forCombat,
    ),
  ]
  // The simulator applies these saves from the rules' combat readings, which a player may turn off,
  // so its sheet leaves them off.
  const saves = context.forCombat ? [] : invulnerableSavesInSelectedUnit(context, loaded)
  if (!granted.length && !saves.length) return sheet
  const models = definitions.modelsOf(picked.unit)
  const counts = vsModelCounts(definitions, picked)
  const fielded = (model: string) => counts.get(model) ?? 0
  const lineOf = new Map(lines.map((line) => [`vs:${line.id}`, line]))
  const profiles = sheet.profiles.flatMap((profile) => {
    const line = profile.type === 'Unit' ? lineOf.get(profile.id) : undefined
    if (!line) return [profile]
    // Those it names, or every model of a unit whose one line names none.
    const ids = line.modelIds ?? (lines.length === 1 ? models.map((model) => model.id) : [])
    const names = models.filter((model) => ids.includes(model.id)).map((model) => model.name)
    const split = bearerSplitsOf(granted, { names: [profile.name, ...names], models: ids, fielded })
    const values = addGrantedInvulnerableSave(
      withGrantedCharacteristics(
        profile.values,
        granted.map((grant) => (split.grants.includes(grant) ? { ...grant, bearers: [], bearerIds: [] } : grant)),
        profile.name,
        // A model the pick fields none of bears nothing, so a lone Shas'vre's Shield Drone is every
        // fielded model's.
        { models: ids, values: line.values, alone: ids.filter((id) => fielded(id) > 0) },
      ),
      saves,
      profile.name,
      ids,
    )
    const apart = split.grants.flatMap((grant) => {
      const borne = {
        ...grant,
        bearers: [profile.name],
        bearerIds: [],
        changes: grant.changes.filter((change) => change.bearerOnly),
      }
      const changed = withGrantedCharacteristics(values, [borne], profile.name)
      if (!changed.some((value, index) => value !== values[index])) return []
      return [{ ...bearerLineOf(profile.id, profile.name, grant), type: 'Unit', values: changed }]
    })
    // The line itself goes where each of its models stands on one of its bearers' lines.
    return [...(split.covered && apart.length === split.grants.length ? [] : [{ ...profile, values }]), ...apart]
  })
  return { ...sheet, profiles }
}

/**
 * `carriers` are the pick's models as its build fields them, which a change to some models' weapons
 * reads.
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
  const weaponGrants = grantedWeaponAbilities(context, loaded)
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
  const removed = removedAbilitiesIn(loaded, context)
  // A Marker Drone's MARKERLIGHT is a keyword with no ability text for the sheet or its `.ros`
  // export to print.
  const { abilities, keywords: grantedKeywords } = splitGrantedKeywords([
    ...leaderGrantsAt(loaded, context, at, removed),
    ...vsWargearGrantsOf(loaded, picked),
  ])
  const granted = abilities.filter((ability) => !removed.some((removal) => removesAbility(removal, ability)))
  const added = unheldGrants(granted, sheet.abilities)
  return withGrantedKeywords(
    { ...sheet, profiles, ...(added.length ? { abilities: [...sheet.abilities, ...added] } : {}) },
    grantedKeywords,
  )
}

/**
 * A leader's Core Stealth is the unit's own chip, which combat applies in the leader rule's place.
 */
export function withVsLeaderGrants(loaded: LoadedCatalogue, catalogueId: string, context: DatasheetContext, sheet: Datasheet): Datasheet {
  const at = context.unitSelectionIndex
  if (at === undefined || !context.vsAtSelection?.[at]) return sheet
  const removed = removedAbilitiesIn(loaded, context)
  const granted = leaderGrantsAt(loaded, context, at, removed).filter(
    (ability) => !removed.some((removal) => removesAbility(removal, ability)),
  )
  const added = unheldGrants(granted, sheet.abilities)
  return added.length ? { ...sheet, abilities: [...sheet.abilities, ...added] } : sheet
}

const leaderGrantsAt = (loaded: LoadedCatalogue, context: DatasheetContext, at: number, removed: readonly AbilityRemoval[]) =>
  vsOnlyAt(context, at)
    ? grantedAbilitiesInAttachedUnit(
        at,
        context.companions ?? [],
        (place) => vsHoldingAt(loaded, context, place),
        () => vsKeywordNamesAt(loaded, context, at),
        (place) => vsReferencesAt(loaded, context, place),
        removed,
        context.forCombat ? context.pickAtSelection : undefined,
      )
    : []

function vsReferencesAt(
  loaded: LoadedCatalogue,
  context: Pick<DatasheetContext, 'vsAtSelection' | 'vsRoster' | 'vsDefinitions'>,
  at: number,
) {
  const picked = context.vsAtSelection?.[at]
  const companion = picked && vsCompanionOf(loaded, context, picked, undefined, context.vsDefinitions ?? vsDefinitionsOf(loaded))
  return companion && picked ? { names: [...companion.names, ...companion.keywords], unit: picked.unit } : null
}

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
 * An ability held outright shows once, as the sheet's own copy, which combat finds the rule applied
 * by (`grantsHeld`); a starred grant, which names its own condition, keeps its chip.
 */
function unheldGrants(granted: Datasheet['abilities'], held: Datasheet['abilities']): Datasheet['abilities'] {
  const holderOf = grantHolder(held)
  return granted.filter((ability) => !holderOf(ability))
}

function grantHolder(held: Datasheet['abilities']) {
  type Ability = Datasheet['abilities'][number]
  const named = (name: string) => name.normalize('NFKC').replaceAll(/\s+/g, ' ').trim().toLowerCase()
  const same = (ability: Ability, grant: Ability) => {
    if (ability.grantLocalId || grant.grantLocalId) return ability.grantLocalId === grant.grantLocalId
    const record = ability.vsDataId ?? ability.grantRecord
    const granted = grant.vsDataId ?? grant.grantRecord
    if (record && granted) return record === granted
    if (ability.core && grant.core) {
      const { record: _heldRecord, ...heldCore } = ability.core
      return JSON.stringify(heldCore) === JSON.stringify(grant.core)
    }
    return named(ability.name) === named(grant.name)
  }
  const outright = (ability: Ability) => !ability.models && !ability.condition && !ability.name.trim().endsWith('*')
  return (grant: Ability) =>
    held.find((ability) => outright(ability) && same(ability, grant)) ??
    held.find(
      (ability) =>
        same(ability, grant) &&
        (ability.models ?? '').toLowerCase() === (grant.models ?? '').toLowerCase() &&
        (ability.condition ?? '') === (grant.condition ?? ''),
    )
}

function grantedAbilitiesInAttachedUnit(
  unitSelectionIndex: number | undefined,
  companionIndexes: readonly number[],
  holdingAt: (at: number) => ReturnType<typeof vsHoldingAt>,
  selectedKeywordNames: () => readonly string[] | undefined,
  vsReferencesOf: (at: number) => { names: readonly string[]; unit: string } | null,
  removed: readonly AbilityRemoval[],
  pickAtSelection?: DatasheetContext['pickAtSelection'],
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
      local?: string
      bearers?: string
      sources: Set<string>
      ids: Set<string>
      texts: Set<string | undefined>
      cores: Set<string | undefined>
      against?: NonNullable<GrantedChip['conditionalFeelNoPain']>['against']
      grantSources: GrantSources
    }
  >()
  const selectedKeywords = new Set(selectedKeywordNames() ?? [])
  const character = selectedKeywords.has('character')
  const selectedReferences = [vsReferencesOf(unitSelectionIndex)]
  const companionReferences = companionIndexes.map(vsReferencesOf)
  const take = (
    grants: ReturnType<typeof parsedAbilityGrants>,
    origin: 'self' | 'companion',
    rule: { record: string; name: string; pickIndex?: number },
    // None where the unit has the rule however many models bear its wargear.
    share = (): BearerShare | undefined => undefined,
  ) => {
    for (const grant of grants) {
      if (typedGrantRemoved(grant, removed)) continue
      // A Detachment rule naming the units it is for grants itself, and is shown already.
      if (origin === 'self' && !grant.localId && abilityKey(grant.name) === abilityKey(rule.name)) continue
      if (grant.recipient === 'bearer' && origin !== 'self') continue
      // What only some models bear is no unit's ability, except a keyword, which reaches the unit
      // from any model, and one that holds model by model, as Deadly Demise.
      const held = grant.recipient === 'bearer' && !grant.keyword ? share() : undefined
      const bearers = held && !borneByEveryModel(held) ? onBearers(held) : undefined
      if (bearers && (grant.localId || !heldPerModel(grant.name, grant.core))) continue
      if (grant.recipient === 'leader' && (origin !== 'companion' || !character)) continue
      if (grant.recipient === 'models' && (origin !== 'companion' || !selectedKeywords.has(grant.models!.toLowerCase()))) continue
      const name = (grant.condition || grant.option) && !grant.name.endsWith('*') ? `${grant.name}*` : grant.name
      // Keyed by the name the chip shows, so a profile's "feel no pain 4+*" and VS Data's "Feel No
      // Pain 4+" for one rule make one chip.
      const id = vsAbilityId(rule.record)
      const local = grantLocalKey(id, grant)
      const key = `${local ?? name.toLowerCase()}:${grant.models?.toLowerCase() ?? ''}:${grant.condition?.toLowerCase() ?? ''}:${grant.conditional ?? ''}:${grant.option ?? ''}:${bearers ?? ''}`
      const granted = found.get(key) ?? {
        name,
        models: grant.models,
        condition: grant.condition,
        conditional: grant.conditional,
        option: grant.option,
        local,
        bearers,
        sources: new Set(),
        ids: new Set(),
        texts: new Set(),
        cores: new Set(),
        against: grant.against,
        grantSources: [],
      }
      // The sheet lists these among its keywords where they hold outright.
      if (grant.keyword && origin === 'self' && (grant.recipient === 'unit' || grant.recipient === 'bearer')) granted.keyword = true
      granted.sources.add(rule.name)
      granted.ids.add(id)
      if (rule.pickIndex !== undefined) granted.grantSources.push({ record: rule.record, pickIndex: rule.pickIndex })
      granted.texts.add(grant.record ?? grant.statedIn)
      granted.cores.add(grant.core && JSON.stringify(grant.core))
      found.set(key, granted)
    }
  }
  const collect = (indexes: readonly number[], origin: 'self' | 'companion') => {
    const counterparts = (origin === 'self' ? companionReferences : selectedReferences).filter((entry) => entry !== null)
    const references = [...new Set(counterparts.flatMap(({ names }) => names))]
    const unitIds = counterparts.map(({ unit }) => unit)
    for (const at of indexes) {
      const holding = holdingAt(at)
      if (!holding) continue
      // A wargear piece's outright grant to its own unit is already on the sheet
      // (`vsWargearGrantsOf`).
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
          unitIds,
        )
        take(grants, origin, { record: ability, name, pickIndex: pickAtSelection?.(at) }, () =>
          holding.carried.has(ability) ? holding.share(ability) : undefined,
        )
      }
    }
  }
  collect([unitSelectionIndex], 'self')
  collect(companionIndexes, 'companion')
  const baseId = (ids: Set<string>) => `granted:${[...ids].toSorted().join(':')}`
  const sharing = countBy(found.values(), ({ ids, local }) => local ?? baseId(ids))
  return [...found.values()].map(
    ({ name, keyword, models, condition, conditional, option, local, bearers, sources, ids, texts, cores, against, grantSources }) => {
      const rules = [...sources].toSorted()
      // For the ability's text alone, so what a rule grants gains no CP or combat fact.
      const text = texts.size === 1 ? [...texts][0] : undefined
      // VS Data types no words for a further condition, so the chip names the rules whose summaries
      // give it. Keep a conditioned Feel No Pain off the standing roll the sheet applies.
      const identity = typedCore(cores)
      const core = condition || option ? undefined : identity
      const conditionalFeelNoPain = condition || option ? conditionalFeelNoPainOf(identity, against) : undefined
      const stated = [bearers, condition, option ? `while ${option}${CHOSEN_ONLY}` : conditional && `while ${rules.join(' or ')} applies`]
        .filter(Boolean)
        .join(' ')
      // One rule can give several abilities, as Deep Strike and Scouts 6", so the ID then holds the
      // name, models and condition whole.
      const id = local ?? baseId(ids)
      return {
        id:
          (sharing.get(id) ?? 0) > 1
            ? `${id}:${JSON.stringify(local ? [models, condition, conditional, option, bearers] : [name, models ?? '', stated])}`
            : id,
        name,
        source: rules.join(', '),
        description: null,
        kind: 'core' as const,
        ...(core ? { core } : {}),
        ...(conditionalFeelNoPain ? { conditionalFeelNoPain } : {}),
        ...((core?.ability === 'feel-no-pain' || conditionalFeelNoPain) && grantSources.length ? { grantSources } : {}),
        ...(local ? { grantLocalId: local } : {}),
        ...(text ? { grantStatedIn: text } : {}),
        ...(models ? { models } : {}),
        ...(stated ? { condition: stated } : {}),
        ...(keyword ? { keyword } : {}),
      }
    },
  )
}

// A chip can combine a typed grant with a namesake, or hide its type because the simulator reads
// the condition from the granting rule. Match the removal against the individual grant first.
const typedGrantRemoved = (grant: { core?: CoreAbility }, removals: readonly AbilityRemoval[]) =>
  Boolean(grant.core) && removals.some((removal) => removal.core && removesAbility(removal, grant))

/** Undefined where any grant leaves it untyped, which leaves the chip to its name. */
function typedCore(cores: ReadonlySet<string | undefined>): CoreAbility | undefined {
  const [only] = cores
  return cores.size === 1 && only ? (JSON.parse(only) as CoreAbility) : undefined
}

/**
 * VS Data decides only the abilities it links outright: one with no link yet, or a provisional one,
 * keeps the catalogue's reading (richardsolomou/vs-data#231).
 */
function vsHoldingAt(loaded: LoadedCatalogue, context: Pick<DatasheetContext, 'selections' | 'vsAtSelection'>, at: number) {
  const picked = context.vsAtSelection?.[at]
  const definitions = picked ? vsDefinitionsOf(loaded) : null
  const links = loaded.vsRoster?.abilities
  if (!picked || !definitions || !links) return null
  const held = vsActingAbilities(definitions, picked)
  const carried = vsCarriedAbilities(definitions, picked)
  const linked = vsLinkedAbilities(definitions, picked.unit)
  const sheet = context.selections[at]?.id
  const abilityOf = (profileId: string) => {
    const record = vsDataRecordOfBsdata(links.records, profileId, sheet)
    // A profile filed as a core keyword rule, as a Damaged bracket, stands for the unit's own
    // record named for it.
    const core = record?.startsWith('core-ability:') ? record.slice('core-ability:'.length) : undefined
    return core
      ? [...linked].find((id) => id.slice(id.lastIndexOf('.') + 1) === core)
      : record?.startsWith('ability:')
        ? record.slice('ability:'.length)
        : undefined
  }
  // The sheet and its combat rule keep an ability under its profile's name.
  const shown = new Map<string, string | undefined>()
  const described = (ability: string) => ({
    ability,
    name: shown.get(ability) ?? links.names[ability] ?? ability,
    facts: vsRecordFactsOf(loaded, `ability:${ability}`),
  })
  return {
    /** Also marks the VS Data ability the profile stands for as shown under its name. */
    counts: (profileId: string, profileName?: string) => {
      const ability = abilityOf(profileId)
      if (!ability || !linked.has(ability)) return true
      if (!held.has(ability)) return false
      shown.set(ability, profileName)
      return true
    },
    unshown: () => [...held].filter((ability) => !shown.has(ability)).map(described),
    held: () => [...held].map(described),
    carried,
    share: (ability: string) => vsAbilityShare(definitions, picked, ability),
    bearers: (ability: string) =>
      vsAbilityBearers(definitions, picked, ability).map(({ model, bearers, models, copies }) => ({
        model: model.name,
        modelId: model.id,
        bearers,
        models,
        ...(copies ? { copies } : {}),
      })),
    models: () => definitions.modelsOf(picked.unit).map((model) => model.id),
    /** A line of the bearers' own is named for these pieces. */
    pieces: (ability: string) => bringingPieces(definitions, picked.unit, ability),
  }
}

/**
 * As heavier armour takes Infiltrators and Stealth; a removal from the leader of the unit it joins
 * is not applied.
 */
export function removedAbilitiesIn(
  loaded: LoadedCatalogue,
  context: Pick<DatasheetContext, 'selections' | 'unitSelectionIndex' | 'vsAtSelection'>,
): AbilityRemoval[] {
  const { unitSelectionIndex } = context
  if (unitSelectionIndex === undefined) return []
  const removed: AbilityRemoval[] = []
  for (const { facts } of vsHoldingAt(loaded, context, unitSelectionIndex)?.held() ?? [])
    for (const removal of facts?.abilityRemovals ?? []) if (removal.recipient !== 'leader') removed.push(removal)
  return removed
}

/** A profile the sheet hides stands for nothing. */
const standingOnSheet = (holding: NonNullable<ReturnType<typeof vsHoldingAt>>, abilities: Datasheet['abilities']) =>
  abilities.filter((ability) => holding.counts(ability.id, ability.name))

function invulnerableSavesInSelectedUnit(context: DatasheetContext, loaded: LoadedCatalogue): GrantedInvulnerableSave[] {
  const { unitSelectionIndex } = context
  if (unitSelectionIndex === undefined) return []
  const holding = vsHoldingAt(loaded, context, unitSelectionIndex)
  const saves: GrantedInvulnerableSave[] = []
  // A line takes the first save that lands on it, so none twice; a pair with a member the catalogue
  // builds takes only the saves no profile stands for, placed by the models' names.
  const vsOnly = vsOnlyAt(context, unitSelectionIndex)
  for (const { ability, name, facts } of (vsOnly ? holding?.held() : holding?.unshown()) ?? []) {
    if (!facts?.invulnerableSave) continue
    const groups = holding!.bearers(ability)
    // A bearers' save lands on a line only where every model it stands for bears the wargear, or on
    // the catalogue's own line for them; any other carried piece's is every model's, as a Serpent
    // Shield's.
    const bearer = bearerOnlyIn(facts.combat)
    const whole = bearer ? groups.filter((group) => group.bearers === group.models) : groups
    if (!vsOnly) {
      saves.push({
        value: facts.invulnerableSave,
        source: name,
        models: whole.map((group) => group.model),
      })
      continue
    }
    saves.push({
      value: facts.invulnerableSave,
      source: name,
      sourceId: ability,
      modelIds: bearer || !holding!.carried.has(ability) ? whole.flatMap((group) => group.modelId ?? []) : holding!.models(),
    })
  }
  // The simulator applies a leader's save from the rule's combat reading, which follows the rule's
  // toggle.
  if (holding && vsOnly && !context.forCombat)
    for (const companion of context.companions ?? [])
      for (const { ability, name, facts } of vsHoldingAt(loaded, context, companion)?.held() ?? []) {
        if (!facts?.invulnerableSave || !facts.combat?.judging.reachesAttached || bearerOnlyIn(facts.combat)) continue
        if (holding.held().some((held) => held.ability === ability)) continue
        saves.push({ value: facts.invulnerableSave, source: name, sourceId: ability, modelIds: holding.models() })
      }
  // A shown save against every attack that no save block types, as one held only while its model
  // leads, is every model's.
  if (holding && vsOnly) {
    const leading = (context.companions?.length ?? 0) > 0
    // Its questions are of the whole attached unit, as whether one of its models is a Cult
    // Demagogue.
    const models = [unitSelectionIndex, ...(context.companions ?? [])].flatMap((at) => vsFieldedModelKeys(loaded, context, at))
    const reaches = unitPathsAnswer([], models)
    const every = (change: StatChange) =>
      change.kind === 'invulnerable-save' &&
      !change.option &&
      !change.bearerOnly &&
      !change.modelKeywords &&
      !change.excludedModelKeywords &&
      reaches(change.units)
    const given = (ability: string, name: string, change: StatChange) =>
      saves.push({ value: `${change.set}+`, source: name, sourceId: ability, modelIds: holding.models() })
    for (const { ability, name, facts } of context.forCombat ? [] : holding.held())
      for (const change of facts?.statChanges ?? [])
        if (change.scope === 'own' && every(change) && (!change.whileLeading || leading)) given(ability, name, change)
    for (const companion of context.forCombat ? [] : (context.companions ?? []))
      for (const { ability, name, facts } of vsHoldingAt(loaded, context, companion)?.held() ?? [])
        if (!holding.held().some((held) => held.ability === ability))
          for (const change of facts?.statChanges ?? []) if (change.scope === 'leading' && every(change)) given(ability, name, change)
  }
  return saves
}

/**
 * Each model's own keywords and its unit's, with those its allegiance, wargear and Enhancement
 * give, and the names of both.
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
 * A path needs each keyword on the unit or some model, and an every-model keyword on every fielded
 * model.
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
 * A change its bearer alone takes lands on models whose every one bears it, and else on a line of
 * the bearers' own.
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
    // Each count of a piece is its own grant (`changesByCopies`), so a Shas'ui with one Shield
    // Drone and a Shas'vre with two print apart; a change the whole unit takes is made once, by the
    // first.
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
        ...(context.forCombat ? { record: `ability:${ability}` } : {}),
        piece: holding.pieces(ability)[0] ?? name,
        ...(copies > 1 ? { copies } : {}),
      }
    })
  })
}

/**
 * `bearers` names the models bearing what brings the rule, null where every model does or no
 * wargear brings it.
 */
type ShownChanges = {
  source: string
  ability: string
  weapons: readonly WeaponChange[]
  stats: readonly StatChange[]
  bearers: readonly string[] | null
  /** A line standing for these models takes the change by their IDs. */
  bearerIds?: readonly string[]
  /** The bearers get a line of their own, named for that piece. */
  someBearers: readonly string[]
  piece: string
  answers: (model: string, change: Pick<WeaponChange, 'modelKeywords' | 'excludedModelKeywords'>) => boolean
}

const sameModel = (one: string, other: string) => normalizedNameVariants(one).includes(normalizedName(other))

/**
 * None on an ally unless a rule makes it the army's own (`joinsArmyByRule`), none under another
 * Army Faction, and none the pick or a character with it holds as its own ability, which is drawn
 * already.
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
 * A characteristic its carried wargear always changes is left to `characteristicsInSelectedUnit`,
 * which prints it already.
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
  // A rule's questions are of the whole attached unit, by the models each pick fields.
  const models = [at, ...(context.companions ?? [])].flatMap((place) => vsFieldedModelKeys(loaded, context, place))
  const reaches = unitPathsAnswer(unitKeys, models)
  const leading = (context.companions?.length ?? 0) > 0
  // An option a rule names, as Daemonic Allegiance's KHORNE, holds where the pick's allegiance is
  // so named.
  const allegiance = picked.allegiance ? vsDefinitionsOf(loaded)?.get('allegiance', picked.allegiance)?.name : undefined
  const holds = (change: WeaponChange | StatChange) =>
    (!change.option || (allegiance !== undefined && sameModel(change.option, allegiance))) &&
    (!change.whileLeading || leading) &&
    reaches(change.units)
  // Keywords only some models have are each model's own, not the unit's.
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
  // The simulator applies these changes from the rules themselves, except one under the pick's
  // allegiance, which no rule offers as a battle choice.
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
  // A leader's changes go on the simulator's sheet too, credited to the rule, which the simulator
  // then counts as made (`combatRuleProjected`); a rule the unit holds itself is made once.
  const own = new Set(holding.held().map(({ ability }) => ability))
  const led = (context.companions ?? []).flatMap((companion) =>
    (vsHoldingAt(loaded, context, companion)?.held() ?? []).flatMap(({ ability, name, facts }) => {
      if (own.has(ability)) return []
      // The simulator applies a leader's rule from its combat reading, which follows the rule's
      // toggle, so its sheet takes only the changes no reading makes.
      const brought = (change: WeaponChange | StatChange) =>
        change.scope === 'leading' && !change.option && !change.bearerOnly && reaches(change.units) && fielded(change)
      const weapons = (facts?.weaponChanges ?? []).filter(brought)
      const stats = (facts?.statChanges ?? []).filter(brought)
      return weapons.length || stats.length
        ? [{ source: name, ability, weapons, stats, bearers: null, someBearers: [], piece: name, answers }]
        : []
    }),
  )
  // The order decides which rule a change is credited to.
  return [...led, ...held, ...army]
}

/** Without the mode a profile of several prints after it. */
const weaponNameKey = (name: string) =>
  plainQuotes(name)
    .replace(/^➤\s*/, '')
    .replace(/\s+-\s+.*$/, '')
    .trim()
    .toLowerCase()

/**
 * A change lands only on a weapon every model carrying it takes it for; `carriers` names the models
 * that could take one none carries.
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
  // By kind, as the simulator asks (Melta 3 and Melta 6 are both Melta), or by name where no kind
  // is read, as Psychic.
  const weaponHas = (ability: string) => {
    const kind = combatKeywordKind(ability)
    if (!kind) return weaponKeywords().has(ability.toLowerCase())
    return weaponKeywordOccurrences(current.find((value) => value.name === 'Keywords')).some(
      ({ ability: keyword }) => keyword?.kind === kind,
    )
  }
  // The fewest and most it gives, as the simulator bounds a roll (D3 is 1 to 3).
  const bounds = (amount: number | { dice: number; sides: number; bonus: number }) =>
    typeof amount === 'number' ? [amount, amount] : [amount.dice + amount.bonus, amount.dice * amount.sides + amount.bonus]
  /**
   * Of two of one kind, one that gives at least as much however it rolls stands alone, whichever
   * came first.
   */
  const strongest = (keyword: string, source: string) => {
    const granted = combatKeyword(keyword)
    const keywords = current.find((value) => value.name === 'Keywords')
    if (granted?.amount === undefined || granted.target || !keywords) return false
    const [low, high] = bounds(granted.amount)
    const held = weaponKeywordOccurrences(keywords)
    const alike = held.flatMap(({ index, ability }) =>
      ability?.kind === granted.kind && ability.amount !== undefined && !ability.target ? [{ index, range: bounds(ability.amount) }] : [],
    )
    if (!alike.length) return false
    if (alike.some(({ range }) => range[0]! >= high!)) return true
    const weaker = new Set(alike.filter(({ range }) => low! >= range[1]!).map(({ index }) => index))
    if (!weaker.size) return false
    current = current.map((value) =>
      value === keywords
        ? {
            ...withWeaponKeywordOccurrences(value, [...held.filter(({ index }) => !weaker.has(index)), { label: keyword }]),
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
    // Changed as the simulator does (`adjustedCharacteristic`): a roll's bonus, a skill within 2+
    // and 6+, AP never above 0; a value left alone stays uncredited.
    if (characteristic)
      current = current.map((value) => {
        if (datasheetCharacteristicKind(value.name) !== characteristic.kind) return value
        const adjusted = adjustedCharacteristic(value, characteristic.add ?? 0, [rule.source], characteristic.set)
        return adjusted.value === value.value ? value : adjusted
      })
  }
  return current
}

export type GrantedCharacteristics = {
  source: string
  record?: string
  changes: readonly CharacteristicChange[]
  bearers: readonly string[]
  someBearers: readonly string[]
  ability: string
  piece: string
  /** A line standing for these models takes the change by their IDs. */
  bearerIds?: readonly string[]
  /** A line several models share splits by these (`bearerSplitsOf`). */
  groups?: readonly BearerGroup[]
  /** Set where more than one, which the bearers' own line is named for. */
  copies?: number
}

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

const samePiece = (one: string, other: string) => plainQuotes(one).toLowerCase() === plainQuotes(other).toLowerCase()

/**
 * Split by count where the line stands for several VS Data models, as the Bullgryn's for its Bone
 * 'ead too, else where the line's model is among those only some of which bear the piece.
 */
function bearerSplitsOf(
  granted: readonly GrantedCharacteristics[],
  line: { names: readonly string[]; models: readonly string[]; fielded: (model: string) => number },
) {
  const shared = line.models.length > 1
  const total = line.models.reduce((sum, model) => sum + line.fielded(model), 0)
  const bearing = (grant: GrantedCharacteristics) =>
    (grant.groups ?? []).reduce(
      (sum, group) => sum + (group.modelId !== undefined && line.models.includes(group.modelId) ? group.bearers : 0),
      0,
    )
  const grants = granted.filter((grant) => {
    if (!grant.changes.some((change) => change.bearerOnly)) return false
    if (shared && grant.groups) return bearing(grant) > 0 && bearing(grant) < total
    return grant.someBearers.some((bearer) => line.names.some((name) => samePiece(bearer, name)))
  })
  // Every model then stands on a split line, as a Shas'ui with one Shield Drone beside a Shas'vre
  // with two, and none on the line itself.
  const splitBearing = new Map<string, number>()
  for (const grant of shared ? grants : [])
    if (grant.groups) splitBearing.set(grant.ability, (splitBearing.get(grant.ability) ?? 0) + bearing(grant))
  const covered = total > 0 && [...splitBearing.values()].some((n) => n === total)
  return { grants, covered }
}

/**
 * Changes are credited to the ability so the simulator, which reads the same ability, does not
 * count them again.
 */
export function withGrantedCharacteristics(
  values: Datasheet['profiles'][number]['values'],
  granted: readonly GrantedCharacteristics[],
  model: string,
  /** `alone` is those of `models` that the pick fields. */
  line?: { models: readonly string[]; values: VsStatValues; alone?: readonly string[] },
) {
  const bears = (grant: GrantedCharacteristics) => grant.bearers.some((bearer) => samePiece(bearer, model))
  const standsForBearers = (grant: GrantedCharacteristics) =>
    Boolean(line?.alone?.length) && line!.alone!.every((id) => grant.bearerIds?.includes(id))
  const named = (grant: GrantedCharacteristics) =>
    Boolean(line) &&
    (grant.bearerIds ?? []).some((id) => line!.models.includes(id)) &&
    [grant.source, grant.piece].some((piece) => plainQuotes(model).toLowerCase().includes(plainQuotes(piece).toLowerCase()))
  return values.map((printed) => {
    const kind = datasheetCharacteristicKind(printed.name)
    // A line that already prints its bearers' value apart from VS Data's is not changed again.
    const printedApart = line?.values[kind] !== undefined && line.values[kind] !== printed.value
    // A value already changed for the same piece stays as printed.
    const applied = granted
      .filter(({ source, record }) =>
        record && printed.modifierRecords
          ? !printed.modifierRecords.includes(record)
          : !printed.modifiers?.some((credited) => samePiece(credited, source)),
      )
      .flatMap((grant) =>
        grant.changes
          .filter(
            (change) =>
              change.kind === kind && (!change.bearerOnly || bears(grant) || ((named(grant) || standsForBearers(grant)) && !printedApart)),
          )
          .map((change) => ({ source: grant.source, record: grant.record, change })),
      )
      // A set goes before an add, as VS Data defines.
      .toSorted((one, other) => Number(one.change.set === undefined) - Number(other.change.set === undefined))
    let current = printed.value
    const sources: string[] = []
    const records: string[] = []
    for (const { source, record, change } of applied) {
      const number = /^(\d+)(.*)$/.exec(current)
      if (!number) continue
      const changed = `${change.set ?? Number(number[1]) + (change.add ?? 0)}${number[2]}`
      if (changed === current) continue
      current = changed
      sources.push(source)
      if (record) records.push(record)
    }
    if (!sources.length) return printed
    // Older input can already count a change with only a display credit.
    const allRecorded = records.length === sources.length && (printed.modifierRecords || !printed.modifiers?.length)
    const { modifierRecords: _before, ...value } = printed
    return {
      ...value,
      value: current,
      baseValue: printed.baseValue ?? printed.value,
      modifiers: [...(printed.modifiers ?? []), ...new Set(sources)],
      ...(allRecorded ? { modifierRecords: [...new Set([...(printed.modifierRecords ?? []), ...records])] } : {}),
    }
  })
}

/** Matched by ID alone, as a catalogue without the BSData tree has no definition for an option. */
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
  saves: readonly GrantedInvulnerableSave[],
  model: string,
  models: readonly string[],
) {
  const save = saves.find((candidate) => {
    const { modelIds } = candidate
    // Every model of the line must hold the save. A shared printed name can cover another model.
    return modelIds
      ? models.length > 0 && models.every((id) => modelIds.includes(id))
      : candidate.models?.some((name) => samePiece(name, model))
  })
  if (!save) return values
  const legacyWritten = !save.sourceId && isWrittenInvulnerableSave(save.source)
  // A line that prints a save takes only a better one, as a Wazbom Blastajet's Force Field over its
  // own.
  const printed = values.find((value) => value.name === 'InSv')
  if (printed) {
    const roll = (value: string) => Number(/^(\d)\+$/.exec(value.trim())?.[1] ?? Number.NaN)
    if (legacyWritten || !(roll(save.value) < roll(printed.value))) return values
    return values.map((value) =>
      value === printed ? { ...value, value: save.value, baseValue: printed.value, modifiers: [save.source] } : value,
    )
  }
  // A model's own written save is its characteristic, so VS Data's typed save may stand for it.
  if (legacyWritten) return withInvulnerableColumn(values, { name: 'InSv', value: save.value })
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
  const held = uniqueBy(weaponKeywordOccurrences(keywords), ({ index, label, mechanic }) => (mechanic ? index : label))
  const printed = new Set(held.map(({ label }) => label.toLowerCase()))
  const additions = granted.filter((ability) => !printed.has(ability.keyword.toLowerCase()))
  if (!additions.length) return values
  const changed = {
    ...withWeaponKeywordOccurrences(keywords, [
      ...held,
      ...uniqueBy(additions, ({ keyword }) => keyword).map(({ keyword: label }) => ({ label })),
    ]),
    baseValue: keywords.baseValue ?? keywords.value,
    modifiers: [...new Set([...(keywords.modifiers ?? []), ...additions.map((ability) => ability.source)])],
  }
  return values.map((value) => (value === keywords ? changed : value))
}

/**
 * A record shared from another unit gives way to the book's own unit's record of that rule, as a
 * chaos book's Titan reads its Chaos Titan's Titanic Fire Support.
 */
export function vsDataAbilityIdOf(loaded: LoadedCatalogue, catalogueId: string, entryId: string, profileId: string) {
  const roster = loaded.vsRoster
  const links = roster?.abilities
  if (!roster || !links) return undefined
  const record = vsDataRecordOfBsdata(links.records, profileId, entryId)
  if (!record?.startsWith('ability:')) return undefined
  const ability = record.slice('ability:'.length)
  const owner = links.records.bySheet[`${entryId}/${profileId}`] === undefined ? inBook(roster.units, catalogueId, entryId) : undefined
  const swapped = owner && !ability.startsWith(`${owner}.`) ? `${owner}.${ability.slice(ability.lastIndexOf('.') + 1)}` : undefined
  return swapped && links.names[swapped] ? swapped : ability
}

/**
 * A rule's grant to its own unit's weapons, then a leader's to the unit it leads, which holds only
 * while attached. `addGrantedWeaponAbilities` prints a keyword and its source once, however many
 * pieces repeat them.
 */
function grantedWeaponAbilities(context: DatasheetContext, loaded: LoadedCatalogue): GrantedWeaponAbility[] {
  const { unitSelectionIndex: selected, companions = [] } = context
  if (selected === undefined) return []
  const held = (at: number) => vsHoldingAt(loaded, context, at)?.held() ?? []
  const grants = [
    ...held(selected).map(({ name, facts }) => [name, facts?.ownWeaponGrant] as const),
    ...(companions.length ? [selected, ...companions] : []).flatMap((at) =>
      held(at).map(({ name, facts }) => [name, facts?.ledWeaponGrant] as const),
    ),
  ]
  return grants.flatMap(([source, grant]) => (grant ? [{ keyword: grant.keyword, source, profileTypes: grant.profileTypes }] : []))
}

/**
 * Its ID holds the ability and copies carried (`vsHeldCopies`), as the simulator's does; its name
 * reads as "Broadside Battlesuits (2× Shield Drone)".
 */
const bearerLineOf = (lineId: string, lineName: string, grant: GrantedCharacteristics, piece = grant.piece) => ({
  id: vsBearerLineId(lineId, vsHeldCopies(vsAbilityId(grant.ability), grant.copies)),
  name: `${lineName} (${grant.copies ? `${grant.copies}× ` : ''}${piece})`,
})

function shownCharacteristics(shown: readonly ShownChanges[], lines: readonly string[], forCombat?: boolean): GrantedCharacteristics[] {
  return shown.flatMap(({ source, ability, stats, bearers, bearerIds, someBearers, piece, answers }) => {
    // The changes a rule makes on the same models are one grant, so a bearers' line prints all of
    // them.
    const grants = new Map<string, GrantedCharacteristics>()
    for (const change of stats) {
      // A save is placed by `invulnerableSavesInSelectedUnit` instead.
      if (change.kind === 'invulnerable-save') continue
      const limited = Boolean(change.bearerOnly || change.modelKeywords || change.excludedModelKeywords)
      const bearing = (line: string) =>
        answers(line, change) && (!change.bearerOnly || bearers === null || bearers.some((bearer) => sameModel(bearer, line)))
      const on = limited ? lines.filter(bearing) : []
      const some = change.bearerOnly ? someBearers : []
      const made = {
        kind: change.kind,
        ...(change.add !== undefined ? { add: change.add } : {}),
        ...(change.set !== undefined ? { set: change.set } : {}),
        ...(limited ? { bearerOnly: true as const } : {}),
      }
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
          ...(forCombat ? { record: `ability:${ability}` } : {}),
          piece,
        })
    }
    return [...grants.values()]
  })
}
