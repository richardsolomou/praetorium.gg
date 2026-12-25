import type { Worker } from 'node:worker_threads'
import { servedVsDataUnits } from './servedVsData'
import { withVsDataSaves } from '../shared/vsDataSaves'
import { deadlineWorkSlots } from './agentPoolWork'
import { z } from 'zod'
import { inRange, reachesTarget, type CombatResult, type CombatPhase } from '../core/combat'
import { combatRetaliations, type RefusedRetaliation } from '../core/combatRetaliation'
import { withoutAttackOrder } from '../core/combatScenario'
import { combatAdjustmentsSchema, type CombatAdjustments } from '../core/combatAdjustments'
import { ignoredAdjustments } from '../core/combatAdjustmentEffects'
import { attachedUnit, attachmentHost } from '../core/attachedUnits'
import { catalogueEditionId } from '../core/catalogueEdition'
import { saveRosterSchema } from '../contracts/schemas'
import type { CanonicalDatasheet } from '../contracts/catalogue'
import type { ServedRuleSummary } from '../contracts/reference'
import type { CombatCarrier } from '../core/combatLoadout'
import { remember, uniqueBy } from '../core/collections'
import { VS_ENHANCEMENT, VS_UPGRADE } from '../core/unitChoices'
import {
  combatMatchup,
  loadoutSides,
  noExclusions,
  resolveCombatRequest,
  strongestWeaponPreferences,
  type CombatantSnapshot,
} from '../core/combatMatchup'
import {
  combatEffectAppliesTo,
  combatRuleAppliesTo,
  combatDamageStateSelections,
  combatRuleChoices,
  combatRuleKey,
  combatRuleNotCalculated,
  onlyFightsBack,
  combatRuleSelections,
  type CombatRule,
} from '../core/combatRules'
import { unquotedLabel } from '../core/combatReading'
import { combatUnitKeywords, type CombatMember } from '../core/combatUnit'
import type { RosterPick } from '../core/roster'
import { PATROL_SIMULATOR_REFUSAL } from '../core/rosterUse'
import { MODEL_LINES_MAX, rosterPickSchema, vsPickSchema } from '../core/commands'
import { DETACHMENTS_MAX, detachmentPointBudget, detachmentPointsError, largestDetachmentPointBudget } from '../core/battleFormat'
import { vsUnitProblems } from '../core/vsDataUnit'
import { vsPickReadIn } from '../core/vsPickUpgrade'
import { battleSizesOf, vsDefinitionsOf, vsUnitIdOf } from '../shared/vsDataBuild'
import { vsOfferedPickOf } from '../shared/vsDataPicks'
import { listedAsIn } from '../shared/vsDataOffers'
import { pickBookOf, vsMfmDetachment } from '../shared/vsDataPoints'
import type { UnavailableSelection } from '../core/rosterSelections'
import { combatAtHealth, lineSurvivors } from '../core/combatSurvivors'
import { combatTarget, keywordEffectsNotModelled } from '../core/combatProfiles'
import { combatRuleChoicesSchema, encodeSimulatorState } from '../contracts/simulatorState'
import { joinKey } from '../core/text'
import { legacyImportIds } from './legacyNames'
import { variantUnitName } from '../shared/variantNames'
import { fuzzyNameScore, queryWords } from '../core/datasheetSearch'
import { TOOL_ERROR_TYPE_META, type ToolErrorType } from '../contracts/agentTools'
import { READ_ONLY_TOOL, structured, toolError, type AgentTools } from './agentTools'
import { app, type App } from './app'
import { combatantSnapshot } from '../shared/combatSnapshots'
import { NO_PRIVATE_READER, readsPatrol, rosterIdOf, rostersOfSources, type PrivateRosterReader } from './rosterSources'
import { datasheetProfilesByKind } from '../core/datasheetStructure'
import { wargearKey } from '../core/wargearNames'
import {
  applyOptimizedLoadout,
  compareLoadouts,
  loadoutChanges,
  type LoadoutCandidate,
  type LoadoutCandidates,
  type LoadoutOptimization,
  type LoadoutScoring,
  type OptimizedLoadout,
} from '../core/combatLoadouts'
import { createCombatWorker, type OptimizeLoadoutMessage, type OptimizeLoadoutReply } from './combatCalculationPool'
import { combatLoadoutCandidates } from '../shared/combatLoadouts'
import { rosterCombatant } from '../shared/rosterCombatRules'
import { boughtDetachmentIds, exclusiveDetachments } from '../shared/rosterDetachments'
import { activeReferenceCorpus, currentFactionIds } from './referenceApi'
import { withRecordSummary } from './referenceSummaries'
import { publishedRevisions, type ReferenceCorpus } from './referenceCorpus'
import { datasheetCitation, factionDatasheets, factionUnits, referenceFaction } from './referenceService'
import type { LoadedCatalogue } from '../shared/catalogueIndex'
import type { LoadedRules } from '../shared/rules'
import { calculateRosterPrice } from '../shared/pricing'

/**
 * Estimates run synchronously on the shared server, so this is 400 times below the browser worker's bound, about
 * 150 ms of calculation; full-size infantry matchups need a tenth of it.
 */
const COMBAT_TOOL_MAX_WORK = 5_000_000
const MAX_ATTACHED = 2
const MAX_NEARBY = 3

type Role = 'attacker' | 'defender'

const name = z.string().trim().min(1).max(400)
const factionField = z.string().trim().min(1).max(160).describe('Faction id, URL slug, or display name from list_reference or list_units.')
const detachmentName = z.string().trim().min(1).max(160)
const lostByLoadout = z
  .array(
    z.object({
      loadout: name.describe("One of the unit's loadouts, as a refusal of a bare modelsLost names them."),
      models: z.int().min(1).max(59).describe('Models of this loadout destroyed.'),
    }),
  )
  .min(1)
  .max(MODEL_LINES_MAX)
const memberShape = {
  unit: name.describe('Unit id, slug, name, or referenceId from list_units.'),
  models: z.int().min(1).max(60).optional().describe('Model count; must be a legal unit size. Defaults to the minimum size.'),
  enhancement: name
    .optional()
    .describe(
      "Enhancement name from list_units for the side's detachment, given to this unit's character; it needs that detachment named.",
    ),
  choices: rosterPickSchema.shape.choices.describe(
    "Wargear choices, choice key to option id from get_unit_options or a get_my_roster pick: pass that pick's entryId as unit with its models, choices and spreads unchanged. An enhancement among them needs the side's detachment named. Omitted, the unit takes its default loadout.",
  ),
  vs: vsPickSchema
    .optional()
    .describe(
      "A get_my_roster pick's vs, unchanged, for a unit saved by VS Data IDs: it stands for the unit's models, choices and spreads, so pass it with the pick's entryId as unit and leave those out.",
    ),
  spreads: rosterPickSchema.shape.spreads.describe(
    'How many models take each option of a choice group, choice key to {option id: count}, for groups get_unit_options sets with spreads.',
  ),
  modelsLost: z
    .union([z.int().min(1).max(59), lostByLoadout])
    .optional()
    .describe(
      'Models already destroyed; at least one must remain, so leave out a destroyed attached unit. A number is refused when the models carry different wargear, since which ones fell is unknown; then name how many of each loadout fell, such as [{ "loadout": "Sanguinary Guard w/ Inferno pistol", "models": 1 }], with the loadouts that refusal names.',
    ),
  woundsLost: z
    .int()
    .min(1)
    .max(99)
    .optional()
    .describe("Wounds lost by the unit's one wounded model, fewer than its Wounds; damage-state rules follow it on a lone model."),
}
const otherUnit = z.object({
  ...memberShape,
  faction: factionField.optional().describe("Defaults to the unit's faction."),
})
const nearbyUnit = otherUnit.pick({ unit: true, faction: true, enhancement: true })
const sideSchema = z.object({
  // Untrimmed, as rosterIdOf reads it: a saved id may hold spaces, and a pasted link's are dropped there.
  roster: z
    .string()
    .min(1)
    .max(2_000)
    .optional()
    .describe(
      "A saved roster's id or praetorium.gg link, to field one of its units as saved: a public or unlisted roster, or one of the player's own when connected over MCP with read access. With entry, it fields that unit with its attached units, saved wargear, enhancement and the roster's Detachments, so leave out faction, unit, models, choices, spreads, vs, enhancement, detachment and detachments. Prefer it to copying a pick's fields.",
    ),
  entry: z
    .int()
    .min(1)
    .max(100)
    .optional()
    .describe(
      "With roster, the 1-based entry check_roster numbers for a main unit, not one attached to another; its attached units come with it. modelsLost and woundsLost apply to this unit; to set an attached unit's, list it under attached by unit name with only modelsLost or woundsLost.",
    ),
  faction: factionField
    .optional()
    .describe('Faction id, URL slug, or display name from list_reference or list_units; needed unless roster is given.'),
  ...memberShape,
  unit: memberShape.unit.optional().describe('Unit id, slug, name, or referenceId from list_units; needed unless roster is given.'),
  attached: z
    .array(otherUnit)
    .max(MAX_ATTACHED)
    .optional()
    .describe(
      'Leaders or support units joined to the unit, from its canBeLedBy and canBeSupportedBy. A unit that joins one of these instead, such as Nork Deddog joining a Cadian Command Squad, goes after it.',
    ),
  nearby: z
    .array(nearbyUnit)
    .max(MAX_NEARBY)
    .optional()
    .describe(
      'Friendly units near this one but not joined to it, such as a character whose aura reaches it. Their abilities that can affect this unit are offered as rules, off until chosen; the simulator link leaves them out.',
    ),
  detachment: detachmentName
    .optional()
    .describe('Detachment id, slug, or name from list_units, to field its rules and offer its stratagems; omit it for none.'),
  detachments: z
    .array(detachmentName)
    .min(1)
    .max(DETACHMENTS_MAX)
    .optional()
    .describe(
      "Several Detachments a list buys together, each as detachment takes it, to field all their rules and offer all their stratagems. Give detachment or detachments, not both; a combination the faction's lists can't take is refused, as is one costing more Detachment points than the largest battle size allows.",
    ),
  rules: combatRuleChoicesSchema
    .optional()
    .describe('Rule choices by rule id from a previous result: 0 turns a rule off and n selects its nth option.'),
  excludedWeapons: z
    .array(name)
    .min(1)
    .max(20)
    .optional()
    .describe(
      "The attacker's weapons to leave out by name, as the simulator page's weapon toggles do, such as a weapon whose rule the simulator cannot calculate. Each name leaves out every profile of that weapon on every model of the unit, including attached units; the answer lists what was left out, so report the result as the unit without them. Only the attacker's weapons attack.",
    ),
})
const simulateCombatInputSchema = z.object({
  attacker: sideSchema,
  defender: sideSchema,
  modifiers: combatAdjustmentsSchema
    .optional()
    .describe(
      'Situational modifiers the simulator page offers, such as { "all": { "cover": true, "hitModifier": -1 } }, { "melee": { "charged": true } }, { "ranged": { "distance": 18 } }, { "ranged": { "plungingFire": true } }, or { "target": { "invulnerable": 4 } }. plungingFire improves BS by 1 and never applies with or against AIRCRAFT; check that the attacker is placed for it. distance is the inches to the target: weapons that cannot reach it make no attacks and are marked outOfRange, and each weapon is within half range by its own Range. commandReroll spends the attacker\'s Command Re-roll each phase on the first failed hit or wound roll, or the first single-die Attacks roll below its average; { "target": { "commandReroll": true } } spends the defender\'s on the first failed save each phase, and the two stack; compare with a run without them to judge the CP. A Command Re-roll is used once per phase across the whole army, so give it to one attacking unit. weapons changes the attacker\'s weapon characteristics, such as { "weapons": { "ranged": { "damage": 1 } } }; −1 Damage to attacks against the defender is { "target": { "damageReduction": true } }, never a negative weapons damage. Modifiers that leave every attack\'s characteristics unchanged are listed under ignoredModifiers.',
    ),
  weaponModes: z
    .record(z.string().max(400), z.string().max(200))
    .refine((modes) => Object.keys(modes).length <= 60, 'Choose at most 60 weapon modes.')
    .optional()
    .describe(
      'Weapon mode choices by key from a previous result, such as a frag or krak profile or which melee weapon a model fights with; a choice left out takes the option that does most against the defender.',
    ),
})
type SimulateCombatInput = z.infer<typeof simulateCombatInputSchema>
// Apart from the shared shape, which the tools that answer in their own compact form also take.
const simulateCombatToolSchema = simulateCombatInputSchema.extend({
  brief: z
    .boolean()
    .optional()
    .describe(
      'Return only the odds and what they leave out, for a repeat run or a quick answer. Leave it out the first time you need rule ids, weapon modes, wargear, cumulative odds, citations or the simulator link.',
    ),
})
type SideInput = z.infer<typeof sideSchema>

/** Why the named sides cannot be built; each reason names the faction, unit, size, or attachment at fault. */
export class CombatRefusal extends Error {
  constructor(
    readonly reasons: string[],
    readonly type: ToolErrorType = 'refused',
  ) {
    super(reasons.join(' '))
  }
}

/** A caught `CombatRefusal` as another tool's answer, without the simulator's wording; anything else still throws. */
export function combatRefusalError(error: unknown) {
  if (error instanceof CombatRefusal) return toolError(error.type, error.reasons.join(' '))
  throw error
}

function refused(reasons: readonly string[], type: ToolErrorType) {
  const unique = [...new Set(reasons)]
  return toolError(type, `The simulator cannot estimate this matchup: ${unique.join(' ')}`, { refused: unique })
}

const only = <T>(items: readonly T[]) => (items.length === 1 ? items[0] : undefined)

const REFERENCE_UNAVAILABLE = 'Praetorium reference data is temporarily unavailable.'
/**
 * Why a side's roster can't be read, the same for a private roster and a missing one. A side takes only an id or link, so
 * it never says to pass the roster get_my_roster returns, as the roster tools' answer does.
 */
const ROSTER_NOT_FOUND =
  "No roster you can read has this id or link. A side's roster takes a public or unlisted roster, or one of the player's own when connected over MCP with read access; otherwise name the unit by faction and unit, with its pick's vs from get_my_roster."

const round = (value: number) => Math.round(value * 10_000) / 10_000

function outcome(result: CombatResult) {
  let remaining = 1
  const atLeast = result.kills.map((chance) => {
    const value = remaining
    remaining -= chance
    return round(Math.max(0, value))
  })
  return {
    expectedModelsDestroyed: round(result.meanKills),
    ...(result.uncappedKills === undefined ? {} : { expectedKillsUncapped: round(result.uncappedKills) }),
    expectedWoundsLost: round(result.meanDamage),
    ...(result.uncappedDamage === undefined ? {} : { expectedDamageUncapped: round(result.uncappedDamage) }),
    destroyedChance: round(result.wipe),
    atLeastModelsDestroyedChance: atLeast,
  }
}

/** Where the simulator reads catalogues: the server's, or a snapshot a script loaded. */
export type CombatCatalogues = Pick<App, 'catalogueFor' | 'rulesFor' | 'combatUnitsFor'> & {
  currentFactionIds: () => Promise<ReadonlySet<string>>
  vsDataUnits: typeof servedVsDataUnits
}

function serverCatalogues(): CombatCatalogues {
  const instance = app()
  return {
    catalogueFor: (catalogueId) => instance.catalogueFor(catalogueId),
    rulesFor: (catalogueId) => instance.rulesFor(catalogueId),
    combatUnitsFor: () => instance.combatUnitsFor(),
    currentFactionIds: () => currentFactionIds(),
    vsDataUnits: servedVsDataUnits,
  }
}

/** The unit a faction's lists can take by the id, slug, reference id or name an agent gives, refusing one they cannot. */
export async function namedUnit(
  corpus: ReferenceCorpus,
  factionName: string,
  unitName: string,
  catalogues: CombatCatalogues = serverCatalogues(),
) {
  const faction = referenceFaction(corpus, factionName)
  if (!faction) throw new CombatRefusal([`No faction is named ${factionName}; use a name or id from list_factions.`], 'not_found')
  const [loaded, rules, current] = await Promise.all([
    catalogues.catalogueFor(faction.id),
    catalogues.rulesFor(faction.id),
    catalogues.currentFactionIds(),
  ])
  if (!loaded) throw new CombatRefusal([REFERENCE_UNAVAILABLE], 'unavailable')
  // The units list_units offers with Legends and Crucible included, so a chapter fields the codex units its lists can take.
  const units = factionUnits(loaded, faction, { nonMatchedPlay: true })
  const sheets = factionDatasheets(corpus, loaded, faction.id, current)
  const wanted = unitName.toLocaleLowerCase()
  const key = joinKey(unitName)
  const listedAs = listedAsIn(loaded, faction.id)
  const named = units.filter((candidate) => {
    const sheet = sheets.get(candidate.id)
    return (
      [candidate.id, candidate.slug, sheet?.slug, datasheetCitation(corpus, sheet).referenceId].some(
        (value) => value?.toLocaleLowerCase() === wanted,
      ) || joinKey(candidate.name) === key
    )
  })
  // A unit offered by several entry IDs is one unit: its name means the one its lists show, and each ID still names its own.
  const matches = named.length > 1 ? named.filter((candidate) => !listedAs.has(candidate.id)) : named
  // A chapter's own character and its codex copy can share a name; the chapter's own entry wins.
  const unit = matches.length > 1 ? only(matches.filter((candidate) => sheets.get(candidate.id)?.catalogueId === faction.id)) : matches[0]
  if (!unit && matches.length)
    throw new CombatRefusal(
      [
        `${faction.name} has several units named ${unitName}: ${matches.map((candidate) => candidate.id).join(', ')}. Pass one of these ids.`,
      ],
      'not_found',
    )
  if (!unit) {
    const stem = key.length > 4 ? key.replace(/s$/, '') : key
    const typed = queryWords(unitName)
    const similar = units
      .filter((candidate) => (stem && joinKey(candidate.name).includes(stem)) || fuzzyNameScore(typed, candidate.name) !== null)
      .map((candidate) => candidate.name)
    throw new CombatRefusal(
      [
        `${faction.name} has no unit named ${unitName}.${similar.length ? ` Similar units: ${similar.slice(0, 5).join(', ')}.` : ''} Use a unit name or id from list_units for this faction.`,
      ],
      'not_found',
    )
  }
  return { faction, unit, sheet: sheets.get(unit.id), loaded, rules }
}

/**
 * A pick's name as `variantUnitName` reads it, from VS Data and the frozen names (the catalogue's own names only for rules
 * carrying none), in the book it was taken from: an ally's own.
 */
const pickName = (
  loaded: LoadedCatalogue,
  rules: LoadedRules | null,
  catalogueId: string,
  pick: Pick<RosterPick, 'catalogueId' | 'entryId'>,
) => variantUnitName(loaded, rules, pick.catalogueId ?? catalogueId, pick.entryId)

/**
 * Each attached unit joins the main unit. No attached unit before it is read as able to take it, as a Loyal Protector a
 * Command Squad: that read the catalogue tree's attachments, which no VS pick has.
 */
function joinedPicks(picks: readonly RosterPick[]): RosterPick[] {
  return picks.map((pick, at) => (at && pick.attachedTo !== undefined ? { ...pick, attachedTo: 0 } : pick))
}

const sidePrice = (loaded: LoadedCatalogue, rules: LoadedRules | null, catalogueId: string, detachmentIds: string[], units: RosterPick[]) =>
  calculateRosterPrice({ catalogueId, detachmentIds, disposition: null, limit: 2_000, units }, loaded, rules)

/**
 * Refuses wargear choices the catalogue would drop or that break their unit's limits. Each member's choices are priced
 * against every member at its default loadout, whose own errors belong to the short list, such as its missing Warlord.
 */
function refuseIllegalLoadouts(
  loaded: LoadedCatalogue,
  rules: LoadedRules | null,
  catalogueId: string,
  detachmentIds: string[],
  picks: readonly RosterPick[],
) {
  // A VS pick's loadout is VS Data's to check, unit by unit, each as the list's own book reads it, as `buildPick` does.
  const definitions = vsDefinitionsOf(loaded)
  const vsReasons = picks.flatMap((pick) => {
    const saved = pick.vs && definitions ? vsUnitIdOf(loaded, pickBookOf(catalogueId, pick.catalogueId), pick.entryId) : undefined
    if (!pick.vs || !definitions || !saved) return []
    // As `buildPick` reads it, so a saved unit of a datasheet split since is checked as the one it is built as.
    const { unit, vs } = vsPickReadIn(definitions, saved, pick.vs) ?? { unit: saved, vs: pick.vs }
    const problems = vsUnitProblems(definitions, { unit, models: vs.models, options: vs.options })
    const unitName = definitions.get('unit', unit)!.name
    return problems.length ? [`${unitName} cannot take this loadout: ${problems.map((problem) => problem.message).join('; ')}.`] : []
  })
  if (vsReasons.length) throw new CombatRefusal(vsReasons)
  if (!picks.some((pick) => pick.choices || pick.spreads)) return
  const defaults = picks.map(({ choices: _choices, spreads: _spreads, ...pick }) => pick)
  const errors = (units: RosterPick[]) => sidePrice(loaded, rules, catalogueId, detachmentIds, units)?.errors ?? []
  const said = (error: { entryId: string; message: string }) => JSON.stringify([error.entryId, error.message])
  const baseline = new Set(errors(defaults).map(said))
  const reasons = picks.flatMap((pick, index) => {
    if (!pick.choices && !pick.spreads) return []
    const problems = errors(defaults.with(index, pick))
      .filter((error) => !baseline.has(said(error)))
      .flatMap((error) => {
        const unavailable: UnavailableSelection[] = 'unavailable' in error && Array.isArray(error.unavailable) ? error.unavailable : []
        return unavailable.length
          ? unavailable.map((problem) => `it has no option ${problem.optionId} under ${problem.key}`)
          : [`${error.entryName} ${error.message}`]
      })
    const unit = pickName(loaded, rules, catalogueId, pick)
    return problems.length ? [`${unit} cannot take these wargear choices: ${problems.join('; ')}.`] : []
  })
  if (reasons.length) throw new CombatRefusal(reasons)
}

/**
 * An Enhancement a pick is given: by the name an agent gives it, or as compare_enhancements offers it, by its choice and
 * option, since two options can share a name.
 */
type WantedEnhancement = string | { key: string; id: string; name: string }
const enhancementName = (wanted: WantedEnhancement) => (typeof wanted === 'string' ? wanted : wanted.name)

type Priced = NonNullable<ReturnType<typeof sidePrice>>
/** An Enhancement or Detachment upgrade a priced unit can take, by the choice and option a pick takes it as. */
type EnhancementOffer = { key: string; option: Priced['units'][number]['choices'][number]['options'][number] }

const enhancementOffers = (price: Priced | null | undefined, index: number, vs: boolean): EnhancementOffer[] =>
  (price?.units.find((candidate) => candidate.key === index)?.choices ?? [])
    .filter((choice) => enhancementChoice(choice, vs))
    .flatMap((choice) => choice.options.map((option) => ({ key: choice.key, option })))

/** A name with any trailing qualifier VS Data names carry, such as (Aura), left out, as the catalogue may print it without. */
const unqualifiedKey = (label: string) => joinKey(label.replace(/\s*\((?:aura|psychic|upgrade)\)\s*$/i, ''))

/**
 * The names the catalogue prints for a VS Data Enhancement: those of the BSData options the frozen map joins to it, as
 * Autoclavic Denounciation for VS Data's Autoclavic Denunciation.
 */
function catalogueNamesOf(loaded: LoadedCatalogue, record: string) {
  return Object.entries(loaded.vsRoster?.enhancements ?? {}).flatMap(([key, id]) =>
    id === record ? (legacyImportIds.entryNames.get(key.slice(key.lastIndexOf('/') + 1)) ?? []) : [],
  )
}

/**
 * The offer an agent names: by the option's name, its VS Data record's, or the catalogue's for that record, exactly or
 * without a qualifier such as (Aura), so a name any tool prints for it finds it on a catalogue or a VS pick.
 */
function namedOffer(loaded: LoadedCatalogue, offers: readonly EnhancementOffer[], wanted: string) {
  const definitions = vsDefinitionsOf(loaded)
  const names = ({ option }: EnhancementOffer) => {
    const record = 'vsDataId' in option && typeof option.vsDataId === 'string' ? option.vsDataId : option.id
    const recordName = definitions?.get('enhancement', record)?.name
    return [option.name, ...(recordName ? [recordName] : []), ...catalogueNamesOf(loaded, record)]
  }
  const matching = (key: (name: string) => string) => offers.find((offer) => names(offer).some((label) => key(label) === key(wanted)))
  return matching(joinKey) ?? matching(unqualifiedKey)
}

/**
 * Each pick with the enhancement named for it chosen, refusing one its unit cannot take in these detachments. A unit
 * fielded at its default loadout takes, by name, an Enhancement only its pick by VS Data IDs is offered, as
 * get_unit_options offers it, and is then fielded as that pick.
 */
function withEnhancements(
  loaded: LoadedCatalogue,
  rules: LoadedRules | null,
  catalogueId: string,
  detachmentIds: string[],
  picks: RosterPick[],
  wanted: readonly (WantedEnhancement | undefined)[],
) {
  if (!wanted.some(Boolean)) return picks
  const price = sidePrice(loaded, rules, catalogueId, detachmentIds, picks)
  return picks.map((pick, index): RosterPick => {
    const enhancement = wanted[index]
    if (!enhancement) return pick
    const unit = price?.units.find((candidate) => candidate.key === index)
    const offers = enhancementOffers(price, index, Boolean(pick.vs))
    const found =
      typeof enhancement === 'string'
        ? namedOffer(loaded, offers, enhancement)
        : offers.find(({ key, option }) => key === enhancement.key && option.id === enhancement.id)
    // A VS pick reads its Enhancement or Detachment upgrade from vs alone.
    if (found)
      return pick.vs
        ? { ...pick, vs: { ...pick.vs, enhancement: found.option.id } }
        : { ...pick, choices: { ...pick.choices, [found.key]: found.option.id } }
    const offered = typeof enhancement === 'string' && !pick.vs ? offeredVsPick(loaded, catalogueId, detachmentIds, pick) : undefined
    const vsPrice = offered && sidePrice(loaded, rules, catalogueId, detachmentIds, picks.with(index, offered))
    const vsOffers = offered ? enhancementOffers(vsPrice, index, true) : []
    const vsFound = typeof enhancement === 'string' ? namedOffer(loaded, vsOffers, enhancement) : undefined
    if (offered && vsFound && fieldedByDefault(pick)) return { ...offered, vs: { ...offered.vs!, enhancement: vsFound.option.id } }
    const listed = uniqueBy([...offers, ...(fieldedByDefault(pick) ? vsOffers : [])], ({ option }) => unqualifiedKey(option.name))
    throw new CombatRefusal([
      `${unit?.name ?? pick.entryId} cannot take an enhancement named ${enhancementName(enhancement)}. ${
        listed.length
          ? `Its enhancements are: ${listed.map(({ option }) => option.name).join(', ')}.`
          : `It has no enhancements${detachmentIds.length ? ' in this detachment' : ' without a detachment'}.`
      }${vsFound ? ` Its pick by VS Data IDs takes ${vsFound.option.name}: field it with the vs get_unit_options gives and name the enhancement.` : ''}`,
    ])
  })
}

/** Whether a pick fields its datasheet's default loadout, which its pick by VS Data IDs can stand in for. */
const fieldedByDefault = (pick: RosterPick) => !pick.choices && !pick.spreads && !pick.vs

/** The pick by VS Data IDs get_unit_options offers in place of a catalogue pick, keeping where it is attached. */
function offeredVsPick(loaded: LoadedCatalogue, catalogueId: string, detachmentIds: string[], pick: RosterPick): RosterPick | undefined {
  const vs = vsOfferedPickOf(loaded, { catalogueId: pick.catalogueId ?? catalogueId, detachmentIds }, pick.entryId, pick.models)
  const { models: _models, choices: _choices, spreads: _spreads, ...kept } = pick
  return vs && { ...kept, vs }
}

/**
 * The detachment a side names, by id, slug, or name among those its faction's lists can take (`boughtDetachmentIds`). One
 * its catalogue holds but its lists can't take, as a Titan army's Blood Legion, is refused, never simulated without.
 */
export function detachmentId(loaded: LoadedCatalogue, catalogueId: string, detachment: string) {
  const held = loaded.detachments.get(catalogueId)?.options ?? []
  const bought = new Set(
    boughtDetachmentIds(
      loaded,
      catalogueId,
      held.map((option) => option.id),
    ),
  )
  const options = held.filter((option) => bought.has(option.id))
  const key = joinKey(detachment)
  const named = (option: (typeof held)[number]) => option.id === detachment || joinKey(option.name) === key
  const found = options.find(named)
  if (found) return found.id
  const listed = `Its detachments are: ${options.map((option) => option.name).join(', ') || 'none'}.`
  const unbought = held.find(named)
  if (unbought) throw new CombatRefusal([`This faction's lists can't take the ${unbought.name} detachment. ${listed}`])
  throw new CombatRefusal([`This faction has no detachment named ${detachment}. ${listed}`], 'not_found')
}

type MemberInput = Partial<Pick<SideInput, 'models' | 'modelsLost' | 'woundsLost' | 'choices' | 'spreads' | 'vs'>>
type Roster = z.output<typeof saveRosterSchema>
/** A saved roster a side fields a unit of, read through `rosterFromSource`, and the id the simulator link opens it by. */
type SavedRoster = { id: string; roster: Roster }

/**
 * A side's units as the simulator fields them: a list holding the unit at `pickIndex`, its attached units (`members`, the
 * unit first) and the `nearby` units beside it, with what the agent asked of each pick.
 */
type SideFielding = {
  catalogueId: string
  detachmentIds: string[]
  picks: RosterPick[]
  pickIndex: number
  members: number[]
  nearby: number[]
  sheets: ReadonlyMap<number, CanonicalDatasheet | undefined>
  /** Enhancements the agent named, or compare_enhancements gives, by pick. */
  enhancements: ReadonlyMap<number, WantedEnhancement>
  requested: ReadonlyMap<number, MemberInput>
  /** The saved roster a roster side's unit comes from, and its entry. */
  roster?: { id: string; entry: number }
  loaded: LoadedCatalogue
  rules: LoadedRules | null
}

/** The enhancement compare_enhancements gives a side in place of its own: none, or one for one member, by pick. */
type EnhancementSwap = { member: number | null; enhancement?: Exclude<WantedEnhancement, string> }

const ROSTER_SET_FIELDS = ['faction', 'unit', 'models', 'choices', 'spreads', 'vs', 'enhancement', 'detachment', 'detachments'] as const
const ROSTER_SET_MEMBER_FIELDS = ['faction', 'models', 'choices', 'spreads', 'vs', 'enhancement'] as const

/** Why a side names its unit both ways, or neither: by faction and unit, or by roster and entry. */
function sideShapeProblems(side: SideInput) {
  if (side.roster === undefined)
    return [
      ...(side.entry !== undefined ? ['entry numbers a unit of a roster; pass roster with it.'] : []),
      ...(!side.faction || !side.unit ? ['Name each side by faction and unit, or by roster and entry.'] : []),
      ...(side.detachment && side.detachments ? ['Give detachment or detachments, not both.'] : []),
    ]
  const set = ROSTER_SET_FIELDS.filter((field) => side[field] !== undefined)
  const memberSet = [
    ...new Set((side.attached ?? []).flatMap((member) => ROSTER_SET_MEMBER_FIELDS.filter((field) => member[field] !== undefined))),
  ]
  return [
    ...(side.entry === undefined ? ['A roster side needs entry, the 1-based entry check_roster numbers for its unit.'] : []),
    ...(set.length ? [`A roster side takes ${set.join(', ')} from the roster; leave ${set.length > 1 ? 'them' : 'it'} out.`] : []),
    ...(memberSet.length
      ? [
          `A roster side's attached units come from the roster: list one under attached only by unit with its modelsLost or woundsLost, leaving out ${memberSet.join(', ')}.`,
        ]
      : []),
  ]
}

/** The Detachments a named side fields, refusing a combination its faction's lists can't take. */
function sideDetachmentIds(loaded: LoadedCatalogue, catalogueId: string, side: SideInput) {
  const ids = (side.detachments ?? (side.detachment ? [side.detachment] : [])).map((named) => detachmentId(loaded, catalogueId, named))
  if (new Set(ids).size < ids.length) throw new CombatRefusal(['detachments names the same Detachment twice.'], 'validation')
  refuseExclusiveDetachments(loaded, catalogueId, ids)
  // A named side has no battle size, so it may spend what the most generous one allows.
  refuseDetachmentPoints(loaded, ids, largestDetachmentPointBudget(battleSizesOf(loaded)))
  return ids
}

/** Refuses Detachments a list can take only one of, named or bought by a saved roster. */
function refuseExclusiveDetachments(loaded: LoadedCatalogue, catalogueId: string, ids: readonly string[]) {
  const nameOf = (id: string) => detachmentOptionName(loaded, catalogueId, id) ?? id
  const exclusive = exclusiveDetachments(loaded, catalogueId)
  const clashes = ids.flatMap((id, at) =>
    ids.slice(at + 1).flatMap((other) => {
      const limit = exclusive.get(id)?.find((partner) => partner.id === other)?.limit
      return limit ? [`A list can't take both ${nameOf(id)} and ${nameOf(other)}: it takes one ${limit} Detachment.`] : []
    }),
  )
  if (clashes.length) throw new CombatRefusal(clashes)
}

const detachmentOptionName = (loaded: LoadedCatalogue, catalogueId: string, id: string) =>
  loaded.detachments.get(catalogueId)?.options.find((option) => option.id === id)?.name

/** Refuses Detachments that together cost more Detachment points than `allowance`, in check_roster's words. */
function refuseDetachmentPoints(
  loaded: LoadedCatalogue,
  detachmentIds: readonly string[],
  allowance: number | null,
  waived?: readonly string[],
) {
  const priced = detachmentIds.map((id) => ({ points: vsMfmDetachment(loaded.vsPoints, id)?.dp ?? null }))
  const error = detachmentPointsError(priced, allowance, waived)
  if (error) throw new CombatRefusal([error])
}

/** Resolves a unit a side names, refusing a faction the simulator does not offer. */
function unitResolver(corpus: ReferenceCorpus, catalogues: CombatCatalogues) {
  // Read once a unit is found, so a side that resolves none never leaves the read's failure unawaited.
  let shelves: ReturnType<CombatCatalogues['combatUnitsFor']> | undefined
  return async (factionName: string, unitName: string) => {
    const found = await namedUnit(corpus, factionName, unitName, catalogues)
    shelves ??= catalogues.combatUnitsFor()
    if (!(await shelves).some((shelf) => shelf.catalogueId === found.faction.id))
      throw new CombatRefusal([`The simulator does not offer ${found.faction.name}.`], 'not_found')
    return found
  }
}

/** A side named by faction and unit: a short list of the unit, its attached units, then its nearby units. */
async function namedFielding(corpus: ReferenceCorpus, side: SideInput, catalogues: CombatCatalogues): Promise<SideFielding> {
  const resolve = unitResolver(corpus, catalogues)
  const host = await resolve(side.faction!, side.unit!)
  const attached = side.attached ?? []
  const others = [...attached, ...(side.nearby ?? [])]
  const found = await Promise.all(others.map((member) => resolve(member.faction ?? side.faction!, member.unit)))
  const fielded = (member: MemberInput = {}) => ({
    ...(member.models ? { models: member.models } : {}),
    ...(member.choices ? { choices: member.choices } : {}),
    ...(member.spreads ? { spreads: member.spreads } : {}),
    ...(member.vs ? { vs: member.vs } : {}),
  })
  const picks: RosterPick[] = [
    { entryId: host.unit.id, catalogueId: host.faction.id, ...fielded(side) },
    ...found.map((member, index) => ({
      entryId: member.unit.id,
      catalogueId: member.faction.id,
      ...(index < attached.length ? { attachedTo: 0 } : {}),
      ...fielded(attached[index]),
    })),
  ]
  const catalogueId = host.faction.id
  const [loaded, rules] = await Promise.all([catalogues.catalogueFor(catalogueId), catalogues.rulesFor(catalogueId)])
  if (!loaded) throw new CombatRefusal([REFERENCE_UNAVAILABLE], 'unavailable')
  const detachmentIds = sideDetachmentIds(loaded, catalogueId, side)
  // A unit named at its default loadout is fielded by the pick by VS Data IDs get_unit_options offers for it
  // (`offeredVsPick`), as the builder adds it.
  const named = picks.map((pick) => (fieldedByDefault(pick) ? (offeredVsPick(loaded, catalogueId, detachmentIds, pick) ?? pick) : pick))
  const joined = joinedPicks(named)
  refuseIllegalLoadouts(loaded, rules, catalogueId, detachmentIds, joined)
  const enhancements = [side.enhancement, ...others.map((member) => member.enhancement)]
  return {
    catalogueId,
    detachmentIds,
    picks: joined,
    pickIndex: 0,
    members: [0, ...attached.map((_, at) => at + 1)],
    nearby: others.slice(attached.length).map((_, at) => attached.length + 1 + at),
    sheets: new Map([host.sheet, ...found.map((member) => member.sheet)].map((sheet, index) => [index, sheet])),
    enhancements: new Map(enhancements.flatMap((enhancement, index) => (enhancement ? [[index, enhancement] as const] : []))),
    requested: new Map([side, ...attached].map((member, index) => [index, member])),
    loaded,
    rules,
  }
}

/**
 * Refuses a saved unit and its attached units where the list no longer fields them as saved: wargear
 * `refuseIllegalLoadouts` refuses, checked among those units alone so a long list prices each of them once.
 */
function refuseSavedLoadouts({ loaded, rules, catalogueId, detachmentIds, picks, members }: SideFielding) {
  // Renumbered among the fielded units, each still attached to its own host.
  const fielded = members.map((index) => {
    const { attachedTo, embarkedIn: _embarkedIn, ...pick } = picks[index]!
    const host = attachedTo === undefined ? -1 : members.indexOf(attachedTo)
    return host < 0 ? pick : { ...pick, attachedTo: host }
  })
  refuseIllegalLoadouts(loaded, rules, catalogueId, detachmentIds, fielded)
}

/**
 * A side fielding one main unit of a saved roster, as the simulator page fields a roster side: the whole list, so the
 * unit takes its saved wargear, Enhancement, attached units and the Detachments the list buys, its nearby units after it.
 */
async function rosterFielding(
  corpus: ReferenceCorpus,
  side: SideInput,
  { id, roster }: SavedRoster,
  catalogues: CombatCatalogues,
): Promise<SideFielding> {
  const { catalogueId } = roster
  const [loaded, rules, current] = await Promise.all([
    catalogues.catalogueFor(catalogueId),
    catalogues.rulesFor(catalogueId),
    catalogues.currentFactionIds(),
  ])
  if (!loaded) throw new CombatRefusal([REFERENCE_UNAVAILABLE], 'unavailable')
  const detachmentIds = [...boughtDetachmentIds(loaded, catalogueId, roster.detachmentIds)]
  // check_roster flags the pair; the simulator would otherwise fire both Detachments' rules.
  refuseExclusiveDetachments(loaded, catalogueId, detachmentIds)
  refuseDetachmentPoints(loaded, detachmentIds, detachmentPointBudget(roster.limit, battleSizesOf(loaded)), roster.waivedRules)
  const price = sidePrice(loaded, rules, catalogueId, detachmentIds, roster.picks)
  const nameOf = (index: number) => {
    const pick = roster.picks[index]!
    return price?.units.find((unit) => unit.key === index)?.name ?? pickName(loaded, rules, catalogueId, pick)
  }
  const entry = side.entry!
  const pickIndex = entry - 1
  const mains = roster.picks.flatMap((_, index) => (attachmentHost(roster.picks, index) === index ? [index] : []))
  if (!mains.includes(pickIndex)) {
    const listed = `Its main units are entries ${mains.map((index) => `${index + 1} (${nameOf(index)})`).join(', ')}.`
    const host = roster.picks[pickIndex] ? attachmentHost(roster.picks, pickIndex) : undefined
    throw new CombatRefusal(
      [
        host === undefined
          ? `This roster has no entry ${entry}. ${listed}`
          : `Entry ${entry}, ${nameOf(pickIndex)}, is attached to entry ${host + 1}, ${nameOf(host)}; pass entry ${host + 1} to field them together. ${listed}`,
      ],
      'validation',
    )
  }
  const members = [pickIndex, ...attachedUnit(roster.picks, pickIndex)]
  const requested = new Map<number, MemberInput>([[pickIndex, side]])
  for (const member of side.attached ?? []) {
    const key = joinKey(member.unit)
    const match = members
      .slice(1)
      .find((index) => !requested.has(index) && (roster.picks[index]!.entryId === member.unit || joinKey(nameOf(index)) === key))
    if (match === undefined)
      throw new CombatRefusal(
        [
          members.length > 1
            ? `Entry ${entry} has no attached unit named ${member.unit}; its attached units are ${members
                .slice(1)
                .map((index) => `${nameOf(index)} (entry ${index + 1})`)
                .join(', ')}.`
            : `Entry ${entry} has no attached units, so leave out attached.`,
        ],
        'validation',
      )
    requested.set(match, member)
  }
  const resolve = unitResolver(corpus, catalogues)
  const nearby = await Promise.all((side.nearby ?? []).map((member) => resolve(member.faction ?? catalogueId, member.unit)))
  const sheetsOf = new Map<string, ReturnType<typeof factionDatasheets>>()
  const sheetOf = (pick: RosterPick) => {
    const book = pick.catalogueId ?? catalogueId
    return remember(sheetsOf, book, () => factionDatasheets(corpus, loaded, book, current)).get(pick.entryId)
  }
  const first = roster.picks.length
  return {
    catalogueId,
    detachmentIds,
    picks: [...roster.picks, ...nearby.map((member) => ({ entryId: member.unit.id, catalogueId: member.faction.id }))],
    pickIndex,
    members,
    nearby: nearby.map((_, at) => first + at),
    sheets: new Map([
      ...members.map((index) => [index, sheetOf(roster.picks[index]!)] as const),
      ...nearby.map((member, at) => [first + at, member.sheet] as const),
    ]),
    enhancements: new Map(
      (side.nearby ?? []).flatMap((member, at) => (member.enhancement ? [[first + at, member.enhancement] as const] : [])),
    ),
    requested,
    roster: { id, entry },
    loaded,
    rules,
  }
}

/**
 * Whether a priced choice holds Enhancements or Detachment upgrades, which a VS pick's `vs.enhancement` takes alike. An
 * upgrade counts as a unit's one Enhancement, so the two are given and taken away together.
 */
const enhancementChoice = (choice: { kind?: string; key: string }, vs: boolean) =>
  choice.kind === 'enhancement' || choice.kind === 'upgrade' || (vs && (choice.key === VS_ENHANCEMENT || choice.key === VS_UPGRADE))

/** The side with no member holding an Enhancement or Detachment upgrade, before compare_enhancements gives one. */
function withoutEnhancements(fielding: SideFielding): RosterPick[] {
  const { loaded, rules, catalogueId, detachmentIds, picks, members } = fielding
  const price = sidePrice(loaded, rules, catalogueId, detachmentIds, picks)
  return picks.map((pick, index) => {
    if (!members.includes(index)) return pick
    const held = new Set(
      (price?.units.find((unit) => unit.key === index)?.choices ?? [])
        .filter((choice) => enhancementChoice(choice, Boolean(pick.vs)))
        .map((choice) => choice.key),
    )
    const { enhancement: _held, ...vs } = pick.vs ?? {}
    return {
      ...pick,
      ...(pick.choices ? { choices: Object.fromEntries(Object.entries(pick.choices).filter(([key]) => !held.has(key))) } : {}),
      ...(pick.vs ? { vs: vs as NonNullable<RosterPick['vs']> } : {}),
    }
  })
}

/**
 * Refuses a VS pick's Enhancement or Detachment upgrade that the side's Detachments don't offer its unit, which pricing
 * would otherwise leave off without a word, so a result never reads as if it applied.
 */
function refuseUnboughtEnhancements(fielding: SideFielding) {
  const { loaded, rules, catalogueId, detachmentIds, picks, members } = fielding
  const wanted = members.filter((index) => picks[index]!.vs?.enhancement)
  if (!wanted.length) return
  const price = sidePrice(loaded, rules, catalogueId, detachmentIds, picks)
  const reasons = wanted.flatMap((index) => {
    const id = picks[index]!.vs!.enhancement!
    const unit = price?.units.find((candidate) => candidate.key === index)
    // A unit holds one Enhancement or upgrade, so pricing kept it where it names either.
    if (unit && (unit.enhancements.length || unit.upgrades.length)) return []
    const options = (unit?.choices ?? []).filter((choice) => enhancementChoice(choice, true)).flatMap((choice) => choice.options)
    const where = detachmentIds.length ? "in this side's Detachments" : 'without a Detachment'
    return [
      `${unit?.name ?? picks[index]!.entryId} cannot take ${id} ${where}, so it would be left out. ${
        options.length
          ? `vs.enhancement takes one of its Enhancements or Detachment upgrades here: ${options.map((option) => `${option.name} (${option.id})`).join(', ')}.`
          : 'It has no Enhancement or Detachment upgrade here.'
      } ${fielding.roster ? 'check_roster flags it in the saved roster.' : "Name the Detachment that offers it with the side's detachment or detachments."}`,
    ]
  })
  if (reasons.length) throw new CombatRefusal(reasons)
}

/**
 * A side's units as the simulator fields them, by faction and unit or from a saved roster, with the enhancements named
 * for them chosen, or `swap` in place of every member's own.
 */
async function sideFielding(
  corpus: ReferenceCorpus,
  side: SideInput,
  catalogues: CombatCatalogues,
  saved?: SavedRoster,
  swap?: EnhancementSwap,
): Promise<SideFielding> {
  const problems = sideShapeProblems(side)
  if (problems.length) throw new CombatRefusal(problems, 'validation')
  const base =
    side.roster === undefined ? await namedFielding(corpus, side, catalogues) : await rosterFielding(corpus, side, saved!, catalogues)
  const fielding = swap
    ? {
        ...base,
        picks: withoutEnhancements(base),
        enhancements: new Map<number, WantedEnhancement>([
          ...[...base.enhancements].filter(([index]) => !base.members.includes(index)),
          ...(swap.member !== null && swap.enhancement ? [[swap.member, swap.enhancement] as const] : []),
        ]),
      }
    : base
  const { loaded, rules, catalogueId, detachmentIds, picks } = fielding
  const fought = {
    ...fielding,
    picks: withEnhancements(
      loaded,
      rules,
      catalogueId,
      detachmentIds,
      picks,
      picks.map((_, index) => fielding.enhancements.get(index)),
    ),
  }
  refuseUnboughtEnhancements(fought)
  // A named side's loadouts are checked as they are named; a saved one's as the list now reads it.
  if (fought.roster) refuseSavedLoadouts(fought)
  return fought
}

/** A member's losses by loadout, as the battle names its model lines, or why they can't be fielded. */
function lossesByLoadout(
  unit: string,
  carriers: readonly CombatCarrier[],
  priced:
    | {
        wargear: { name: string; count: number }[]
        modelLines?: { name: string; models: number; wargear: { name: string; count: number }[] }[]
      }
    | undefined,
  lost: z.infer<typeof lostByLoadout>,
): { lost: number; survivors: CombatCarrier[] } | { error: string } {
  const lines = priced?.modelLines
  if (!lines) return { error: `${unit}'s models can't be told apart by loadout, so give its modelsLost as a number.` }
  const labels = loadoutLabels(lines)
  const listed = `Its loadouts are: ${loadoutList(lines)}.`
  const fallen = lines.map(() => 0)
  for (const { loadout, models } of lost) {
    const at = labels.findIndex((label) => joinKey(label) === joinKey(loadout))
    if (at < 0) return { error: `${unit} has no loadout named ${loadout}. ${listed}` }
    // Every entry loses at least one model, so a loadout already counted was named twice.
    if (fallen[at]) return { error: `modelsLost names ${unit}'s loadout ${labels[at]} twice; give each loadout once. ${listed}` }
    fallen[at] = models
  }
  const over = lines.findIndex((line, at) => fallen[at]! > line.models)
  if (over >= 0) return { error: `${unit} has ${lines[over]!.models} of ${labels[over]}, so it cannot lose ${fallen[over]}. ${listed}` }
  const survivors = lineSurvivors(
    carriers,
    priced.wargear,
    lines.map((line, at) => ({ name: line.name, models: line.models, alive: line.models - fallen[at]! })),
  )
  if (!survivors) return { error: `The simulator cannot field ${unit}'s survivors by loadout, so it cannot lose these models.` }
  return { lost: fallen.reduce((total, count) => total + count, 0), survivors }
}

/** Each model line's name, with its wargear where two lines share a name, as modelsLost names a loadout. */
function loadoutLabels(lines: readonly { name: string; models: number; wargear: { name: string; count: number }[] }[]) {
  return lines.map((line) =>
    lines.filter((other) => other.name === line.name).length > 1
      ? `${line.name} with ${line.wargear.map((piece) => `${piece.count / line.models > 1 ? `${piece.count / line.models} ` : ''}${piece.name}`).join(', ')}`
      : line.name,
  )
}

const loadoutList = (lines: readonly { name: string; models: number; wargear: { name: string; count: number }[] }[]) =>
  loadoutLabels(lines)
    .map((label, at) => `"${label}" (${lines[at]!.models} ${lines[at]!.models === 1 ? 'model' : 'models'})`)
    .join(', ')

/** One side at the health named for it, with the rules it brings and the choices an agent can make about them. */
async function combatant(
  corpus: ReferenceCorpus,
  side: SideInput,
  role: Role,
  catalogues: CombatCatalogues = serverCatalogues(),
  saved?: SavedRoster,
  swap?: EnhancementSwap,
) {
  const resolved = await sideFielding(corpus, side, catalogues, saved, swap)
  const { loaded, rules, catalogueId, detachmentIds, picks, pickIndex, requested } = resolved
  const fielded = rosterCombatant(loaded, rules, { catalogueId, detachmentIds, picks, pickIndex })
  if (!fielded) throw new CombatRefusal([`${side.unit ?? `Entry ${side.entry}`} could not be loaded.`])
  const projection = withVsDataSaves(fielded, await catalogues.vsDataUnits(catalogueId))
  const members = [{ ...projection, pickIndex }, ...projection.companions]
  const price = sidePrice(loaded, rules, catalogueId, detachmentIds, picks)
  const pricedUnit = (index: number) => price?.units.find((unit) => unit.key === index)
  const health = members.map((member) => {
    const { modelsLost = 0, woundsLost = 0 } = requested.get(member.pickIndex) ?? {}
    const unit = member.selected.name
    const groups = combatTarget(member.selected, member.models, member.models, member.carriers).target?.groups ?? []
    // The engine wounds the first allocation group, so a model is named as the wounded one only when the unit has one group.
    const wounds = groups.length === 1 ? groups[0]!.wounds : undefined
    const byLoadout = Array.isArray(modelsLost)
      ? lossesByLoadout(unit, member.carriers, pricedUnit(member.pickIndex), modelsLost)
      : undefined
    const lost = byLoadout && 'lost' in byLoadout ? byLoadout.lost : typeof modelsLost === 'number' ? modelsLost : 0
    return {
      models: member.models - lost,
      startingModels: member.models,
      damage: woundsLost,
      wounds,
      ...(byLoadout && 'survivors' in byLoadout ? { survivors: byLoadout.survivors } : {}),
      errors: [
        ...(byLoadout && 'error' in byLoadout ? [byLoadout.error] : []),
        ...(lost >= member.models
          ? [`${unit} has ${member.models} models, so it cannot lose ${lost}; leave out a destroyed attached unit.`]
          : []),
        ...(woundsLost && groups.length > 1
          ? [`${unit} has models with different defences, so the simulator cannot tell which one lost wounds.`]
          : []),
        ...(woundsLost && wounds !== undefined && woundsLost >= wounds
          ? [`${unit} has ${wounds} wounds per model, so its wounded model cannot have lost ${woundsLost}.`]
          : []),
      ],
    }
  })
  const errors = [
    ...projection.attachmentErrors.map((error) => `${error.entryName}: ${error.message}.`),
    ...members.flatMap((member) => {
      const wanted = requested.get(member.pickIndex)?.models
      return wanted !== undefined && wanted !== member.models
        ? [`${member.selected.name} cannot field ${wanted} models; list_units gives its unit sizes.`]
        : []
    }),
    ...health.flatMap((member) => member.errors),
  ]
  if (errors.length) throw new CombatRefusal(errors)
  const selection = combatRuleSelections([...projection.rules, ...projection.companions.flatMap((member) => member.rules)], {
    ...Object.assign({}, ...members.map((member, index) => combatDamageStateSelections(member.rules, health[index]!))),
    ...side.rules,
  })
  const full = combatantSnapshot(projection, selection)
  const atHealth = <Member extends CombatMember>(member: Member, index: number) =>
    health[index]!.models < health[index]!.startingModels || health[index]!.damage
      ? combatAtHealth(member, health[index]!, health[index]!.survivors)
      : member
  const snapshot = { ...atHealth(full, 0), companions: full.companions?.map((member, at) => atHealth(member, at + 1)) }
  const ambiguous = [snapshot, ...snapshot.companions!].flatMap((member, at) => (member.allocationRequired ? [at] : []))
  if (ambiguous.length)
    throw new CombatRefusal(
      ambiguous.map((at) => {
        const lines = pricedUnit(members[at]!.pickIndex)?.modelLines
        const said = `${members[at]!.selected.name} cannot lose models by count: its models carry different wargear, so which ones fell is unknown.`
        return lines
          ? `${said} Name how many of each loadout fell instead, as modelsLost: [{ "loadout": "${loadoutLabels(lines)[0]}", "models": 1 }]. Its loadouts are: ${loadoutList(lines)}.`
          : said
      }),
    )
  const units = resolved.members.flatMap((index) => {
    const at = members.findIndex((candidate) => candidate.pickIndex === index)
    const member = members[at]
    if (!member) return []
    const { models, startingModels, damage } = health[at]!
    const priced = pricedUnit(index)
    // A pick can hold its Enhancement in its own choices or VS Data selections rather than the side's `enhancement`; the
    // name is the list's, however the agent spelled it, and an upgrade it named is reported as the upgrade alone.
    const wanted = resolved.enhancements.get(index)
    const upgrade = priced?.upgrades[0]
    const enhancement = priced?.enhancements[0] ?? (wanted && !upgrade ? enhancementName(wanted) : undefined)
    return [
      {
        name: member.selected.name,
        ...(resolved.roster ? { entry: index + 1 } : {}),
        models,
        ...(models < startingModels ? { startingModels } : {}),
        ...(damage ? { woundsLost: damage } : {}),
        wargear: priced?.wargear.map(({ name: piece, count }) => ({ name: piece, count })) ?? [],
        ...(!resolved.roster && defaultLoadout(requested.get(index)) ? { loadout: 'default' as const } : {}),
        ...(enhancement ? { enhancement } : {}),
        ...(upgrade ? { upgrade } : {}),
        ...datasheetCitation(corpus, resolved.sheets.get(index)),
      },
    ]
  })
  const nearby = resolved.nearby.map((index, at) => {
    const sheet = resolved.sheets.get(index)
    const wanted = resolved.enhancements.get(index)
    const enhancement = wanted && enhancementName(wanted)
    return {
      name: sheet?.name ?? side.nearby![at]!.unit,
      ...(enhancement ? { enhancement } : {}),
      ...datasheetCitation(corpus, sheet),
    }
  })
  // What the unit costs with its attached units, their Enhancements and upgrades, as the list prices them.
  const points = price ? resolved.members.reduce((total, index) => total + (pricedUnit(index)?.points ?? 0), 0) : undefined
  return { snapshot, units, nearby, points, rules: selection.rules, choices: selection.choices, resolved, role }
}

type Combatant = Awaited<ReturnType<typeof combatant>>

/** Each unit a side fields, without the wargear and citations a full simulate_combat answer gives. */
const compactUnits = (side: Pick<Combatant, 'units'>) =>
  side.units.map(({ name: unitName, entry, models, startingModels, woundsLost, loadout, enhancement, upgrade }) => ({
    name: unitName,
    ...(entry === undefined ? {} : { entry }),
    models,
    ...(startingModels === undefined ? {} : { startingModels }),
    ...(woundsLost === undefined ? {} : { woundsLost }),
    ...(loadout === undefined ? {} : { loadout }),
    ...(enhancement === undefined ? {} : { enhancement }),
    ...(upgrade === undefined ? {} : { upgrade }),
  }))

/** A unit named without choices, spreads or vs fields its datasheet's default loadout, which a saved list rarely matches. */
const defaultLoadout = (member: Pick<MemberInput, 'choices' | 'spreads' | 'vs'> | undefined) =>
  !member?.choices && !member?.spreads && !member?.vs

const COMMAND_REROLL = 'stratagem:core.command-re-roll'

/**
 * Whether the adjustments spend the side's own Command Re-roll; a save is the defender's roll, so it is the defender's.
 * A phase's own choice replaces All's, so All counts only in a phase that sets none.
 */
function spendsCommandReroll(adjustments: CombatAdjustments, role: Role) {
  const attackers = [adjustments.ranged, adjustments.melee].map((phase) => phase?.commandReroll ?? adjustments.all?.commandReroll)
  return role === 'attacker'
    ? attackers.some((kind) => kind && kind !== 'save')
    : Boolean(adjustments.target?.commandReroll) || attackers.includes('save')
}

/**
 * The rules a side can change and the recognised rules the calculation cannot apply. Command Re-roll is calculated by the
 * commandReroll modifier rather than as a rule, so it is left out once spent and otherwise names that modifier. A rule that
 * only lets destroyed models answer is calculated where the answer holds what they do: `retaliations` names those that
 * could not be, and without it every one is left out.
 */
function ruleSummary(
  side: Pick<Combatant, 'rules' | 'choices' | 'role'>,
  opponent: { snapshot: CombatantSnapshot },
  adjustments: CombatAdjustments = {},
  retaliations?: { refused: readonly RefusedRetaliation[] },
) {
  const refusal = (rule: CombatRule) => retaliations?.refused.find((entry) => entry.rule === rule.name)?.error
  const unanswered = (rule: CombatRule) =>
    side.role === 'defender' && onlyFightsBack(rule) && (!retaliations || refusal(rule) !== undefined)
  const keywords = combatUnitKeywords(opponent.snapshot)
  const options = (rule: CombatRule) =>
    combatRuleChoices(rule)
      .map((choice, index) => ({ choice: index + 1, label: unquotedLabel(choice.label, rule.description), effects: choice.effects }))
      .filter((choice) => choice.effects.some((effect) => combatEffectAppliesTo(effect, side.role, keywords)))
      .map(({ choice, label }) => ({ choice, label }))
  return {
    rules: side.rules
      .filter((rule) => combatRuleAppliesTo(rule, side.role, keywords) && !unanswered(rule))
      .map((rule) => ({
        id: rule.id,
        name: rule.name,
        source: rule.source,
        scope: rule.scope,
        selected: side.choices[combatRuleKey(rule)] ?? 0,
        options: rule.included ? [] : options(rule),
        ...(rule.included ? { appliedInProfile: true } : {}),
      })),
    notCalculated: side.rules
      .filter((rule) => combatRuleNotCalculated(rule, [side.role]) || unanswered(rule))
      .filter((rule) => rule.id !== COMMAND_REROLL || !spendsCommandReroll(adjustments, side.role))
      .map((rule) => ({
        id: rule.id,
        name: rule.name,
        source: rule.source,
        scope: rule.scope,
        ...(rule.unrecorded ? { unrecorded: true } : {}),
        // Why a rule that fights back can't be worked out, as the simulator page says it.
        ...(unanswered(rule) && refusal(rule) ? { why: refusal(rule) } : {}),
        ...(rule.id === COMMAND_REROLL
          ? { calculateWith: side.role === 'attacker' ? 'modifiers.all.commandReroll' : 'modifiers.target.commandReroll' }
          : {}),
      })),
  }
}

/** The saved roster each side names, a roster several name read once; or the answer reading one gives, which never says whether a private roster exists. */
type SideRosters = readonly [SavedRoster | undefined, SavedRoster | undefined]
async function savedRosters(
  sides: readonly Pick<SideInput, 'roster'>[],
  reader: PrivateRosterReader,
): Promise<{ rosters: (SavedRoster | undefined)[]; error?: undefined } | { error: ReturnType<typeof toolError> }> {
  const sources = sides.map((side) => side.roster)
  const named = sources.filter((source) => source !== undefined)
  // Held, so a pick saved before VS Data defined its unit fields the translation the builder prices and fields it by.
  const reads = await rostersOfSources(named, reader, { held: true })
  const refusal = reads.find((read) => 'refusal' in read)
  if (refusal && 'refusal' in refusal)
    return {
      error: refusal.refusal._meta[TOOL_ERROR_TYPE_META] === 'not_found' ? toolError('not_found', ROSTER_NOT_FOUND) : refusal.refusal,
    }
  if (reads.some(readsPatrol)) return { error: toolError('refused', PATROL_SIMULATOR_REFUSAL) }
  let next = 0
  const rosters = sources.map((source) => {
    if (source === undefined) return undefined
    const read = reads[next++]!
    return 'roster' in read ? { id: rosterIdOf(source)!, roster: read.roster } : undefined
  })
  return { rosters }
}

async function sideRosters(
  input: Pick<SimulateCombatInput, 'attacker' | 'defender'>,
  reader: PrivateRosterReader,
): Promise<{ rosters: SideRosters; error?: undefined } | { error: ReturnType<typeof toolError> }> {
  const read = await savedRosters([input.attacker, input.defender], reader)
  return read.error ? read : { rosters: [read.rosters[0], read.rosters[1]] }
}

/** Both sides built, or the tool error naming every reason either side cannot be. */
async function combatSides(
  corpora: readonly [ReferenceCorpus, ReferenceCorpus],
  input: Pick<SimulateCombatInput, 'attacker' | 'defender'>,
  rosters: SideRosters,
  swap?: EnhancementSwap,
) {
  if (input.defender.excludedWeapons)
    return { error: refused(["Only the attacker's weapons attack, so leave excludedWeapons off the defender."], 'validation') }
  const catalogues = serverCatalogues()
  const sides = await Promise.allSettled([
    combatant(corpora[0], input.attacker, 'attacker', catalogues, rosters[0], swap),
    combatant(corpora[1], input.defender, 'defender', catalogues, rosters[1]),
  ])
  const refusals = sides.flatMap((side) => {
    if (side.status === 'fulfilled') return []
    if (side.reason instanceof CombatRefusal) return [side.reason]
    throw side.reason
  })
  if (refusals.length)
    return {
      error: refused(
        refusals.flatMap((refusal) => refusal.reasons),
        refusals[0]!.type,
      ),
    }
  const built = sides.map((side) => (side as PromiseFulfilledResult<Combatant>).value) as [Combatant, Combatant]
  let excluded: ReturnType<typeof excludedWeapons>
  try {
    excluded = excludedWeapons(built[0].snapshot, input.attacker.excludedWeapons)
  } catch (error) {
    if (error instanceof CombatRefusal) return { error: refused(error.reasons, error.type) }
    throw error
  }
  return { sides: built, excluded }
}

/**
 * The reference corpus each side reads: the rules version its saved roster stands on, else the current one, so a named
 * side finds its faction whatever version another side's roster stands on. Null while any is unavailable.
 */
async function rosterCorpora(rosters: readonly (SavedRoster | undefined)[]): Promise<ReferenceCorpus[] | null> {
  const reads = new Map<string, ReturnType<typeof activeReferenceCorpus>>()
  const corpusOf = (saved: SavedRoster | undefined) => {
    const edition = saved && catalogueEditionId(saved.roster.catalogueId) ? saved.roster.catalogueId : ''
    return remember(reads, edition, () => activeReferenceCorpus(edition || undefined))
  }
  const corpora = await Promise.all(rosters.map(corpusOf))
  return corpora.every((corpus): corpus is ReferenceCorpus => corpus !== null) ? corpora : null
}

async function sidesCorpora(rosters: SideRosters): Promise<readonly [ReferenceCorpus, ReferenceCorpus] | null> {
  const corpora = await rosterCorpora(rosters)
  return corpora && [corpora[0]!, corpora[1]!]
}

/**
 * The attacker's weapons the agent leaves out, keyed by phase as the simulator page's weapon toggles key them, and their
 * names as the unit's datasheets print them; refuses a name none of the unit's models field.
 */
function excludedWeapons(attacker: CombatantSnapshot, names: readonly string[] = []) {
  if (!names.length) return { excluded: noExclusions(), weapons: [] }
  const fielded = new Map<string, { name: string; phases: Set<CombatPhase> }>()
  for (const member of [attacker, ...(attacker.companions ?? [])]) {
    const profiles = datasheetProfilesByKind(member.sheet)
    for (const phase of ['ranged', 'melee'] as const)
      for (const profile of profiles[phase])
        remember(fielded, wargearKey(profile.name, true), () => ({ name: profile.name, phases: new Set() })).phases.add(phase)
  }
  const unknown = names.filter((weapon) => !fielded.has(wargearKey(weapon, true)))
  if (unknown.length)
    throw new CombatRefusal(
      [
        `The attacker fields no weapon named ${unknown.join(' or ')}; excludedWeapons takes one of its weapons: ${[...fielded.values()].map((weapon) => weapon.name).join(', ')}.`,
      ],
      'validation',
    )
  const keys = [...new Set(names.map((weapon) => wargearKey(weapon, true)))]
  return {
    excluded: {
      ranged: keys.filter((key) => fielded.get(key)!.phases.has('ranged')),
      melee: keys.filter((key) => fielded.get(key)!.phases.has('melee')),
    },
    weapons: keys.map((key) => fielded.get(key)!.name),
  }
}

export async function simulateCombat(input: z.infer<typeof simulateCombatToolSchema>, reader: PrivateRosterReader = NO_PRIVATE_READER) {
  const read = await sideRosters(input, reader)
  if (read.error) return read.error
  const simulated = await combatSimulation(input, read.rosters)
  if (simulated.error) return simulated.error
  const { result } = simulated
  return structured(input.brief ? briefSimulation(result) : result, {
    refused_phases: [result.shooting, result.melee, result.shootingThenMelee].filter((part) => part.status === 'refused').length,
    not_calculated: result.attacker.notCalculated.length + result.defender.notCalculated.length,
  })
}

async function calculateMatchup(
  attacker: CombatantSnapshot,
  defender: CombatantSnapshot,
  adjustments: CombatAdjustments,
  weaponModes: Record<string, string> = {},
  excluded: Record<CombatPhase, string[]> = noExclusions(),
) {
  const preferences = await strongestWeaponPreferences(
    attacker,
    defender,
    { preferences: weaponModes, excluded, allocation: [] },
    adjustments,
    async (requests) => requests.map((request) => resolveCombatRequest(request, COMBAT_TOOL_MAX_WORK)),
  )
  const matchup = combatMatchup(attacker, defender, { preferences, excluded, allocation: [] })
  const request = matchup.request(adjustments)
  const answer = resolveCombatRequest(request, COMBAT_TOOL_MAX_WORK)
  const phase = (key: CombatPhase) => {
    const plan = matchup.plans[key]!
    const options = request[key]?.options
    const reaches = (weapon: (typeof plan.active)[number]['weapon']) => !weapon || !options || inRange(weapon, options)
    const weapons = plan.active.map((entry) => ({
      name: entry.profile.name,
      count: entry.count,
      ...(reaches(entry.weapon) ? {} : { outOfRange: true }),
    }))
    const left = plan.used.filter((entry) => excluded[key].includes(wargearKey(entry.profile.name, true)))
    const leftOut = left.length ? { excludedWeapons: left.map((entry) => ({ name: entry.profile.name, count: entry.count })) } : {}
    const modes = plan.choices.map((choice) => ({ key: choice.key, label: choice.label, value: choice.value, options: choice.options }))
    // What the weapons' keywords do beyond the attacks calculated, as HARPOONED's charge bonus.
    const notModelled = [
      ...new Set(
        plan.active.flatMap((entry) =>
          keywordEffectsNotModelled(entry.profile).map(({ keyword, effect }) => `${entry.profile.name} [${keyword}]: ${effect}.`),
        ),
      ),
    ]
    const shown = { weapons, ...leftOut, weaponModes: modes, ...(notModelled.length ? { notModelled } : {}) }
    const result = answer[key]
    // A weapon the simulator cannot calculate stops its phase, so its reason says the rest can be estimated without it.
    const excludable = new Map(
      plan.active.flatMap((entry) => (entry.error ? [[`${entry.profile.name}: ${entry.error}`, entry.profile.name]] : [])),
    )
    const errors = [...(matchup.target?.error ? [matchup.target.error] : []), ...plan.errors].map((reason) =>
      excludable.has(reason)
        ? `${reason} Pass "${excludable.get(reason)}" in the attacker's excludedWeapons to estimate the unit without it.`
        : reason,
    )
    if (errors.length) return { status: 'refused' as const, reasons: errors, ...shown }
    if (!result) return { status: 'refused' as const, reasons: ['This phase could not be built.'], ...shown }
    if (result.error) return { status: 'refused' as const, reasons: [result.error], ...shown }
    if (!reachesTarget(request[key]!)) return { status: 'no attacks' as const, ...leftOut }
    return { status: 'estimated' as const, ...outcome(result.result!), ...shown }
  }
  return { matchup, answer, phase, preferences }
}

/** A simulate_combat answer, or the tool error that stops it. */
async function combatSimulation(input: SimulateCombatInput, rosters: SideRosters, swap?: EnhancementSwap) {
  const corpora = await sidesCorpora(rosters)
  if (!corpora) return { error: refused([REFERENCE_UNAVAILABLE], 'unavailable') }
  const built = await combatSides(corpora, input, rosters, swap)
  if (!built.sides) return { error: built.error }
  return { result: await builtSimulation(corpora, built.sides, built.excluded, input) }
}

/** The simulate_combat answer for two sides already built, each citing the corpus it was built from. */
async function builtSimulation(
  corpora: readonly [ReferenceCorpus, ReferenceCorpus],
  [attacker, defender]: readonly [Combatant, Combatant],
  { excluded, weapons: leftOut }: ReturnType<typeof excludedWeapons>,
  input: Pick<SimulateCombatInput, 'attacker' | 'defender' | 'modifiers' | 'weaponModes'>,
) {
  const adjustments = input.modifiers ?? {}
  const { matchup, answer, phase, preferences } = await calculateMatchup(
    attacker.snapshot,
    defender.snapshot,
    adjustments,
    input.weaponModes,
    excluded,
  )
  const shooting = phase('ranged')
  const struck = answer.melee?.result
  const retaliations =
    struck && phase('melee').status === 'estimated'
      ? combatRetaliations(attacker.snapshot, defender.snapshot, 'melee', struck, { maxWork: COMBAT_TOOL_MAX_WORK })
      : []
  const answered = retaliations.flatMap((entry) =>
    'result' in entry
      ? [
          {
            rule: entry.rule,
            when: entry.when,
            attackerExpectedWoundsLost: round(entry.result.meanDamage),
            attackerExpectedModelsDestroyed: round(entry.result.meanKills),
          },
        ]
      : [],
  )
  const fight = { ...phase('melee'), ...(answered.length ? { fightsBack: answered } : {}) }
  const refusedRetaliations = retaliations.flatMap((entry) => ('error' in entry ? [entry] : []))
  const ignoredModifiers = ignoredAdjustments(adjustments, matchup.scenario)
  const phaseRefusals = [...new Set([shooting, fight].flatMap((part) => (part.status === 'refused' ? part.reasons : [])))]
  const cited = (corpus: ReferenceCorpus, units: Combatant['units']) =>
    units.flatMap((unit) => (unit.referenceId && corpus.byId.get(unit.referenceId)) || [])
  const documents = [...cited(corpora[0], attacker.units), ...cited(corpora[1], defender.units)]
  const result = {
    attacker: {
      units: attacker.units,
      ...(attacker.nearby.length ? { nearby: attacker.nearby } : {}),
      ...(leftOut.length ? { excludedWeapons: leftOut } : {}),
      ...ruleSummary(attacker, defender, adjustments),
    },
    defender: {
      units: defender.units,
      ...(defender.nearby.length ? { nearby: defender.nearby } : {}),
      models: matchup.target?.target?.groups.reduce((total, group) => total + group.models, 0) ?? 0,
      // A refused melee gives no figure for a rule that fights back, so none of them reads as calculated.
      ...ruleSummary(defender, attacker, adjustments, fight.status === 'refused' ? undefined : { refused: refusedRetaliations }),
    },
    ...(ignoredModifiers.length ? { ignoredModifiers } : {}),
    shooting,
    melee: fight,
    shootingThenMelee: answer.combined?.result
      ? { status: 'estimated' as const, ...outcome(answer.combined.result) }
      : answer.combined?.error
        ? { status: 'refused' as const, reasons: [answer.combined.error] }
        : phaseRefusals.length
          ? { status: 'refused' as const, reasons: phaseRefusals }
          : { status: 'not applicable' as const },
    simulatorUrl: `/simulator?s=${encodeSimulatorState({
      v: 1,
      sides: [sharedSide(attacker, input.attacker.rules), sharedSide(defender, input.defender.rules)],
      swapped: false,
      // The page orders the weapons itself, as the answer did; an order of many weapons would not fit a link's preference.
      matchup: { adjustments, preferences: withoutAttackOrder(preferences), excluded, allocation: [] },
    })}`,
    // The attacker's, which the answer is about; a defender's saved roster on another rules version cites its own documents.
    revisions: publishedRevisions(corpora[0].catalogue.revisions),
    attribution: [...new Set(documents.flatMap((document) => document.attribution))],
  }
  return result
}

const optimizeLoadoutInputSchema = simulateCombatInputSchema.omit({ weaponModes: true }).extend({
  mode: z
    .enum(['combined', 'ranged', 'melee'])
    .default('combined')
    .describe('What to rank by: shooting followed by melee (combined), shooting alone (ranged), or melee alone.'),
})
type OptimizeLoadoutInput = z.infer<typeof optimizeLoadoutInputSchema>

/** How long one search may run before it reports the best loadout found as unproven. */
const OPTIMIZE_MS = 20_000
/** Of a search's time, the share climbs from random starts may keep looking once the unit has too many loadouts to visit them all. */
const LOCAL_SEARCH_SHARE = 0.5
/** Loadouts sent to the worker in one message, which share its cache of results for weapons they field alike. */
const SCORED_TOGETHER = 32
const RESTARTS = 20
const STALE_RESTARTS = 4
const WALK_STEPS = 8
/**
 * How long after a call its search must end: inside the 30 seconds the site's browser assistant waits for a tool, with
 * time left to price, describe and send the result. A search that waits for a slot runs only until then.
 */
const ANSWER_MS = 25_000
/**
 * Searches the shared server runs at once; each holds a worker's worth of calculation on its event loop. A burst waits
 * its turn rather than being refused, and a search that could no longer run 5 seconds before its caller's deadline is.
 */
const SHORTEST_SEARCH_MS = 5_000
export const optimizationSlots = deadlineWorkSlots({ running: 2, queued: 16, longestMs: OPTIMIZE_MS, shortestMs: SHORTEST_SEARCH_MS })

/** Workers one search scores on at once, started as it needs them; two searches at most run together. */
const SCORING_WORKERS = 3

/**
 * Scores loadouts in workers of their own: one candidate can run thousands of exact calculations, which on the main
 * thread would hold every other request, and only terminating a worker stops one mid-way.
 */
function loadoutScorer(signal: AbortSignal) {
  const workers: Worker[] = []
  const idle: Worker[] = []
  const waiting: ((worker: Worker) => void)[] = []
  const stop = () => workers.forEach((worker) => void worker.terminate())
  signal.addEventListener('abort', stop, { once: true })
  const take = () => {
    const free = idle.pop()
    if (free) return Promise.resolve(free)
    if (workers.length < SCORING_WORKERS) {
      const worker = createCombatWorker()
      workers.push(worker)
      return Promise.resolve(worker)
    }
    return new Promise<Worker>((resolve) => waiting.push(resolve))
  }
  const give = (worker: Worker) => {
    const next = waiting.shift()
    if (next) next(worker)
    else idle.push(worker)
  }
  const run = (worker: Worker, message: OptimizeLoadoutMessage) =>
    new Promise<LoadoutOptimization>((resolve, reject) => {
      // Ending early reads as the core search's own limit, so the caller keeps the best found so far.
      const cut = () => {
        worker.off('message', settle)
        reject(new Error('The full search could not finish in time.'))
      }
      const settle = (reply: OptimizeLoadoutReply) => {
        worker.off('exit', cut)
        if ('error' in reply) reject(new Error(reply.error))
        else resolve(reply.optimized)
      }
      if (signal.aborted) return cut()
      worker.once('message', settle)
      worker.once('exit', cut)
      worker.postMessage(message)
    })
  // A worker answers one message at a time, so each scores one chunk before it takes the next.
  const score = async (space: LoadoutCandidates, scoring: LoadoutScoring, mode: OptimizeLoadoutMessage['mode']) => {
    const worker = await take()
    try {
      return await run(worker, { kind: 'optimize-loadout', space, scoring, mode, maxWork: COMBAT_TOOL_MAX_WORK })
    } finally {
      give(worker)
    }
  }
  return Object.assign(score, {
    close: () => {
      signal.removeEventListener('abort', stop)
      stop()
    },
  })
}

/**
 * The attacking unit's legal wargear searched for the best result against the defender, as the simulator's Optimize
 * does: every loadout when there are few enough, otherwise climbs from the current loadout and random starts, which
 * never claim an optimum.
 */
export async function optimizeCombatLoadout(input: OptimizeLoadoutInput, reader: PrivateRosterReader = NO_PRIVATE_READER) {
  const answerBy = performance.now() + ANSWER_MS
  const damaged = [input.attacker, ...(input.attacker.attached ?? [])].some((member) => member.modelsLost || member.woundsLost)
  if (damaged)
    return refused(['Optimization compares loadouts at full strength; leave out modelsLost and woundsLost for the attacker.'], 'validation')
  const read = await sideRosters(input, reader)
  if (read.error) return read.error
  const corpora = await sidesCorpora(read.rosters)
  if (!corpora) return refused([REFERENCE_UNAVAILABLE], 'unavailable')
  const built = await combatSides(corpora, input, read.rosters)
  if (!built.sides) return built.error
  const [attacker, defender] = built.sides
  const { resolved } = attacker
  const { loaded, rules } = resolved
  const { excluded } = built.excluded
  const adjustments = input.modifiers ?? {}
  const matchup = combatMatchup(attacker.snapshot, defender.snapshot, { preferences: {}, excluded, allocation: [] })
  if (input.mode === 'combined' && matchup.sequenceError) return refused([matchup.sequenceError], 'refused')
  const keywords = combatUnitKeywords(defender.snapshot)
  const scoring: LoadoutScoring = {
    sheet: attacker.snapshot.sheet,
    carriers: attacker.snapshot.carriers,
    models: attacker.snapshot.models,
    ruleChoices: attacker.snapshot.ruleChoices,
    companions: attacker.snapshot.companions,
    sequenceError: matchup.sequenceError,
    preferences: {},
    excluded,
    ...loadoutSides(matchup, keywords, adjustments),
  }
  const busy = () => toolError('unavailable', 'Loadout searches are busy just now. Try again in a minute, or send fewer searches at once.')
  const granted = await optimizationSlots.acquire(answerBy)
  if (granted === null) return busy()
  const started = performance.now()
  // A queued search resumes a moment after its slot frees, so it still stops by the caller's deadline, and one left
  // with less than the shortest search answers busy as the queue would have.
  const searchMs = Math.min(granted, Math.floor(answerBy - started))
  if (searchMs < SHORTEST_SEARCH_MS) {
    optimizationSlots.release()
    return busy()
  }
  const signal = AbortSignal.timeout(searchMs)
  const score = loadoutScorer(signal)
  let current: OptimizedLoadout | undefined
  // The first search's first candidate is the unit's own loadout, which every tie is kept closest to.
  let origin: LoadoutCandidate | undefined
  let best: OptimizedLoadout | undefined
  let checked = 0
  let sentFirst = false
  let skipped = 0
  let reason: string | undefined
  let cutShort = false
  /** Scores every loadout one search sends, one at a time. */
  const search = async (picks: RosterPick[], walk?: { seed: number; steps: number }) => {
    let top: OptimizedLoadout | undefined
    let local = false
    let done = false
    // Chunks score on several workers at once and are taken in the order sent, so the result matches one worker's.
    const inFlight: Promise<{ found: LoadoutOptimization; size: number; first: boolean }>[] = []
    const take = ({ found, size, first }: { found: LoadoutOptimization; size: number; first: boolean }) => {
      if (first) current = found.best
      checked += size
      if (found.skipped) {
        skipped += found.skipped
        reason ??= found.reason
      }
      if (found.best && (!top || compareLoadouts(found.best, top) > 0)) top = found.best
      if (found.best && (!best || compareLoadouts(found.best, best) > 0)) best = found.best
    }
    try {
      const request = {
        catalogueId: resolved.catalogueId,
        detachmentIds: resolved.detachmentIds,
        picks,
        pickIndex: resolved.pickIndex,
        walk,
      }
      for await (const batch of combatLoadoutCandidates(loaded, request, signal, rules)) {
        local = batch.local
        done = batch.done
        const changed = batch.candidates.map((candidate) => ({
          ...candidate,
          changes: loadoutChanges(candidate, (origin ??= candidate)),
        }))
        // The unit's own loadout is scored alone so it can be reported as current.
        const chunks = sentFirst ? [] : changed.splice(0, 1).map((candidate) => [candidate])
        for (let start = 0; start < changed.length; start += SCORED_TOGETHER) chunks.push(changed.slice(start, start + SCORED_TOGETHER))
        for (const candidates of chunks) {
          if (signal.aborted) break
          if (inFlight.length >= SCORING_WORKERS) take(await inFlight.shift()!)
          const first = !sentFirst
          sentFirst = true
          const job = score({ candidates }, scoring, input.mode).then((found) => ({ found, size: candidates.length, first }))
          // Awaited in order below; a rejection meanwhile must not count as unhandled.
          job.catch(() => undefined)
          inFlight.push(job)
        }
      }
      while (inFlight.length) take(await inFlight.shift()!)
    } catch (error) {
      if (!(error instanceof Error)) throw error
      if (!error.message.startsWith('The full search could not finish')) throw new CombatRefusal([error.message])
      cutShort = true
    }
    if (!done) cutShort = true
    return { top, local }
  }
  /** Moves to the best loadout near the start until none near it is better, and says whether the search was local. */
  const climb = async (walk?: { seed: number; steps: number }) => {
    let found = await search(resolved.picks, walk)
    let here: OptimizedLoadout | undefined
    while (found.local && !signal.aborted && found.top && (!here || compareLoadouts(found.top, here) > 0)) {
      here = found.top
      found = await search(applyOptimizedLoadout(resolved.picks, here.picks))
    }
    return found.local
  }
  const notes: string[] = []
  let exhaustive = false
  try {
    const local = await climb()
    if (local) {
      for (
        let seed = 1, stale = 0;
        seed <= RESTARTS && stale < STALE_RESTARTS && !signal.aborted && performance.now() - started < searchMs * LOCAL_SEARCH_SHARE;
        seed++
      ) {
        const before = best
        await climb({ seed, steps: WALK_STEPS })
        stale = best === before ? stale + 1 : 0
      }
      notes.push(
        'The unit allows too many loadouts to check them all, so this is the best found by improving on several starting loadouts; a better one may exist.',
      )
    } else if (cutShort) notes.push('The search could not finish in time, so a better loadout may exist.')
    // A loadout skipped for its rules or this server's work limit was never scored, so the best of the rest is not proven best.
    else exhaustive = skipped === 0
    // Only time ending an unfinished search makes a longer one worth asking for; restarts that stopped finding better,
    // or the work limit, do not.
    const outOfTime = !exhaustive && (signal.aborted || (local && performance.now() - started >= searchMs * LOCAL_SEARCH_SHARE))
    if (outOfTime && searchMs < OPTIMIZE_MS)
      notes.push(
        `This search had ${Math.floor(searchMs / 1000)} of its usual ${OPTIMIZE_MS / 1000} seconds, so a longer search may find a better loadout; run it again when fewer searches are running.`,
      )
  } catch (error) {
    if (error instanceof CombatRefusal) return refused(error.reasons, error.type)
    throw error
  } finally {
    optimizationSlots.release()
    score.close()
  }
  if (!best && cutShort && !reason)
    return toolError(
      'unavailable',
      'The search ran out of time before it could score a loadout. Try again, or pass mode ranged or melee to search one phase.',
    )
  if (!best) return refused([reason ?? 'No supported legal loadout is available.'], 'refused')
  if (skipped) notes.push(`${skipped} loadouts were left out because the simulator cannot estimate them${reason ? `: ${reason}` : '.'}`)
  const price = (loadout: OptimizedLoadout) =>
    sidePrice(loaded, rules, resolved.catalogueId, resolved.detachmentIds, applyOptimizedLoadout(resolved.picks, loadout.picks))
  const described = (loadout: OptimizedLoadout) => {
    const priced = price(loadout)
    const pricedUnit = (pickIndex: number) => priced?.units.find((unit) => unit.key === pickIndex)
    return {
      units: loadout.picks.map(({ pickIndex, pick }) => ({
        name: pickName(loaded, rules, resolved.catalogueId, pick),
        role: pickIndex === resolved.pickIndex ? 'unit' : 'attached',
        ...(resolved.roster ? { entry: pickIndex + 1 } : {}),
        ...(pick.choices && Object.keys(pick.choices).length ? { choices: pick.choices } : {}),
        ...(pick.spreads && Object.keys(pick.spreads).length ? { spreads: pick.spreads } : {}),
        ...(pick.vs ? { vs: pick.vs } : {}),
        // The rest of a roster pick, so the unit pastes into one as it fought: spreads alone grow a pick that names no size.
        entryId: pick.entryId,
        ...(pick.vs ? {} : { models: pricedUnit(pickIndex)?.size.models }),
        wargear: pricedUnit(pickIndex)?.wargear.map(({ name: piece, count }) => ({ name: piece, count })) ?? [],
      })),
      weaponModes: loadout.preferences,
      outcome: outcome(loadout.result),
    }
  }
  const better = !current || compareLoadouts(best, current) > 0
  return structured(
    {
      mode: input.mode,
      ...(built.excluded.weapons.length ? { excludedWeapons: built.excluded.weapons } : {}),
      exhaustive,
      loadoutsChecked: checked,
      best: { ...described(best), better },
      ...(current ? { current: described(current) } : {}),
      ...(notes.length ? { notes } : {}),
    },
    { better, exhaustive, loadouts_checked: checked },
  )
}

const compareEnhancementsInputSchema = optimizeLoadoutInputSchema.extend({
  points: z
    .int()
    .min(0)
    .max(1_000)
    .optional()
    .describe('Only enhancements costing at most this many points, such as the points the list has left.'),
})
type CompareEnhancementsInput = z.infer<typeof compareEnhancementsInputSchema>
const PHASE_OF_MODE = { combined: 'shootingThenMelee', ranged: 'shooting', melee: 'melee' } as const

type PhaseOutcome = {
  status: string
  expectedModelsDestroyed?: number
  expectedWoundsLost?: number
  destroyedChance?: number
  reasons?: string[]
}
/**
 * An enhancement or Detachment upgrade compared, by name and by the choice and option a roster pick takes it as (for a VS
 * pick, `vs.enhancement` takes the option), with the Detachment that offers it, since two can offer one name.
 */
type EnhancementRow = {
  bearer: string
  enhancement: string
  points: number
  choice: string
  option: string
  detachment?: string
  upgrade?: true
  ruleSummary?: ServedRuleSummary | null
} & ({ outcome: PhaseOutcome; notCalculated?: true } | { refused: string })
type SimulatedMatchup = Awaited<ReturnType<typeof builtSimulation>>
/** One phase of a simulate_combat answer, its odds or why it has none, without its weapons. */
function phaseOutcome(result: SimulatedMatchup, phase: 'shootingThenMelee' | 'shooting' | 'melee'): PhaseOutcome {
  const { status, ...rest } = result[phase]
  return 'reasons' in rest
    ? { status, reasons: rest.reasons }
    : 'expectedWoundsLost' in rest
      ? {
          status,
          expectedModelsDestroyed: rest.expectedModelsDestroyed,
          expectedWoundsLost: rest.expectedWoundsLost,
          destroyedChance: rest.destroyedChance,
        }
      : { status }
}

/** A simulate_combat answer's odds, with every warning about what they leave out but none of the choices a side can change. */
function briefSimulation(result: SimulatedMatchup) {
  const side = ({ rules, notCalculated, ...fielded }: SimulatedMatchup['attacker'] | SimulatedMatchup['defender']) => {
    const chosen = rules.filter((rule) => rule.selected > 0).map((rule) => rule.name)
    return {
      units: compactUnits(fielded),
      ...('excludedWeapons' in fielded && fielded.excludedWeapons ? { excludedWeapons: fielded.excludedWeapons } : {}),
      ...(chosen.length ? { chosenRules: chosen } : {}),
      ...(notCalculated.length
        ? {
            notCalculated: notCalculated.map(({ name: rule, unrecorded, why, calculateWith }) => ({
              name: rule,
              ...(unrecorded ? { unrecorded } : {}),
              ...(why ? { why } : {}),
              ...(calculateWith ? { calculateWith } : {}),
            })),
          }
        : {}),
    }
  }
  const attacks = (phase: 'shooting' | 'melee') => {
    const part = result[phase]
    return {
      ...phaseOutcome(result, phase),
      ...('notModelled' in part && part.notModelled ? { notModelled: part.notModelled } : {}),
      ...('fightsBack' in part && part.fightsBack ? { fightsBack: part.fightsBack } : {}),
    }
  }
  return {
    attacker: side(result.attacker),
    defender: side(result.defender),
    ...(result.ignoredModifiers ? { ignoredModifiers: result.ignoredModifiers } : {}),
    shooting: attacks('shooting'),
    melee: attacks('melee'),
    shootingThenMelee: phaseOutcome(result, 'shootingThenMelee'),
  }
}
/**
 * Better first: the likelier kill, then more models, then more wounds; an outcome the simulator could not fully
 * estimate, or none, last.
 */
const outcomeRank = (phase: PhaseOutcome | undefined) =>
  phase ? [phase.destroyedChance ?? -1, phase.expectedModelsDestroyed ?? -1, phase.expectedWoundsLost ?? -1] : [-2, -2, -2]
const byOutcomeRank = (left: readonly number[], right: readonly number[]) =>
  right[0]! - left[0]! || right[1]! - left[1]! || right[2]! - left[2]!
const rowRank = (row: EnhancementRow) => outcomeRank('outcome' in row && !row.notCalculated ? row.outcome : undefined)

/** Each enhancement the attacking unit's characters can take in its detachment, simulated in turn against the defender. */
export async function compareEnhancements(input: CompareEnhancementsInput, reader: PrivateRosterReader = NO_PRIVATE_READER) {
  const read = await sideRosters(input, reader)
  if (read.error) return read.error
  const { rosters } = read
  const corpora = await sidesCorpora(rosters)
  if (!corpora) return refused([REFERENCE_UNAVAILABLE], 'unavailable')
  let offered: ({ member: number; wanted: Exclude<WantedEnhancement, string> } & Omit<EnhancementRow, 'outcome' | 'refused'>)[]
  let detachments: number
  try {
    // Every member's own Enhancement and Detachment upgrade comes off first (`withoutEnhancements`), and each of those it
    // can take is compared in turn, so no row fields a unit holding two.
    const fielding = await sideFielding(corpora[0], input.attacker, serverCatalogues(), rosters[0], { member: null })
    const { loaded, rules, catalogueId, detachmentIds, picks } = fielding
    detachments = detachmentIds.length
    const priced = sidePrice(loaded, rules, catalogueId, detachmentIds, picks)
    const definitions = vsDefinitionsOf(loaded)
    offered = fielding.members.flatMap((member) => {
      const unit = priced?.units.find((candidate) => candidate.key === member)
      const vs = Boolean(picks[member]!.vs)
      return (unit?.choices ?? [])
        .filter((choice) => enhancementChoice(choice, vs))
        .flatMap((choice) => choice.options.map((option) => ({ choice, option })))
        .filter(({ option }) => input.points === undefined || option.points <= input.points)
        .map(({ choice, option }) => {
          // Pricing files an Enhancement or upgrade option under the Detachment that offers it.
          const filed = 'detachment' in option && typeof option.detachment === 'string' ? option.detachment : undefined
          const detachment = filed && detachmentOptionName(loaded, catalogueId, filed)
          // An option is an upgrade by its own record, as one catalogue choice can hold an Enhancement and an upgrade.
          const record = 'vsDataId' in option && typeof option.vsDataId === 'string' ? option.vsDataId : undefined
          const recordType = record && definitions?.get('enhancement', record)?.data.type
          const upgrade = recordType ? recordType === 'upgrade' : vs ? choice.key === VS_UPGRADE : choice.kind === 'upgrade'
          const row = {
            member,
            wanted: { key: choice.key, id: option.id, name: option.name },
            bearer: unit!.name,
            enhancement: option.name,
            points: option.points,
            choice: choice.key,
            option: option.id,
            ...(detachment ? { detachment } : {}),
            ...(upgrade ? { upgrade: true as const } : {}),
          }
          // What it does, as its Detachment's page says it; a VS pick's option is its VS Data record.
          return withRecordSummary(corpora[0].summaries, catalogueId, row, record ?? (vs ? option.id : undefined))
        })
    })
  } catch (error) {
    if (error instanceof CombatRefusal) return refused(error.reasons, error.type)
    throw error
  }
  if (!offered.length)
    return refused(
      [
        `No unit on the attacking side can take an enhancement or Detachment upgrade${input.points === undefined ? '' : ` costing ${input.points} points or less`}${detachments ? ' in this detachment' : '; name the detachment whose enhancements to compare'}.`,
      ],
      'refused',
    )
  const simulated = (swap: EnhancementSwap) =>
    combatSimulation({ attacker: input.attacker, defender: input.defender, modifiers: input.modifiers }, rosters, swap)
  const phaseOf = (result: SimulatedMatchup) => phaseOutcome(result, PHASE_OF_MODE[input.mode])
  const without = await simulated({ member: null })
  if (without.error) return without.error
  const rows: EnhancementRow[] = []
  for (const { member, wanted, ...row } of offered) {
    const found = await simulated({ member, enhancement: wanted })
    if (found.error) {
      rows.push({ ...row, refused: found.error.content.map((item) => item.text).join(' ') })
      continue
    }
    const unestimated = found.result.attacker.notCalculated.some((rule) => joinKey(rule.name) === joinKey(row.enhancement))
    rows.push({ ...row, outcome: phaseOf(found.result), ...(unestimated ? { notCalculated: true as const } : {}) })
  }
  rows.sort((left, right) => byOutcomeRank(rowRank(left), rowRank(right)))
  return structured({ mode: input.mode, without: phaseOf(without.result), enhancements: rows }, { enhancements: rows.length })
}

function sharedSide({ resolved }: Combatant, rules: SideInput['rules']) {
  const [pick, ...attached] = resolved.members.map((index) => resolved.picks[index]!)
  // A saved pick's note is its owner's alone, and the link is shared, as the simulator page's roster picker leaves it out.
  const { attachedTo: _host, note: _note, ...host } = pick!
  // A roster side opens its roster, as the simulator page's roster picker does, so the page reads the list as saved.
  if (resolved.roster)
    return {
      catalogueId: resolved.catalogueId,
      pick: host,
      rules: rules ?? {},
      roster: { id: resolved.roster.id, pickIndex: resolved.pickIndex },
    }
  return {
    catalogueId: resolved.catalogueId,
    pick: host,
    rules: rules ?? {},
    ...(resolved.detachmentIds.length ? { detachmentIds: resolved.detachmentIds } : {}),
    ...(attached.length
      ? { attached: attached.map(({ attachedTo, ...member }) => (attachedTo ? { ...member, attachedTo } : member)) }
      : {}),
  }
}

// What simulate_focus_fire (`focusFireTools.ts`) and compare_units (`compareUnitsTools.ts`) share with simulate_combat,
// so they build and report sides alike.
export {
  COMBAT_TOOL_MAX_WORK,
  REFERENCE_UNAVAILABLE,
  builtSimulation,
  byOutcomeRank,
  combatant,
  compactUnits,
  excludedWeapons,
  outcomeRank,
  phaseOutcome,
  rosterCorpora,
  round,
  savedRosters,
  outcome as combatOutcome,
  refused as combatRefused,
  ruleSummary as combatRuleSummary,
  simulateCombatInputSchema,
  type Combatant,
  type PhaseOutcome,
}

/** `reader` lets a side name the caller's own private roster by id; without it, public and unlisted ones only. */
export function registerCombatTools(tools: AgentTools, reader: PrivateRosterReader = NO_PRIVATE_READER) {
  tools.registerTool(
    'simulate_combat',
    {
      title: 'Estimate combat between two units',
      description:
        "Runs Praetorium's exact combat simulator for one attacking unit, with any attached leaders, against one defending unit: shooting, melee, and shooting followed by melee. Returns expected models destroyed, expected wounds lost, the chance to destroy the unit, cumulative odds, weapons used, the wargear each unit fielded, the rule and weapon-mode choices each side can change, datasheet citations, and a simulator link. To field a unit of a saved roster, give the side roster (the roster's id or link) and entry (check_roster's 1-based number of a main unit) instead of faction and unit: it fields the unit as saved, with its attached units, wargear, enhancement and the roster's Detachments, and units give each one's entry. A side named by faction and unit takes its datasheet's default loadout unless given choices and spreads or vs, and is then marked loadout default in units, which a saved list rarely matches. Give detachments to field several Detachments a list buys together. Units start at full strength unless modelsLost or woundsLost say otherwise; when a unit's models carry different wargear, modelsLost names how many of each loadout fell. Passive datasheet rules apply by default; stratagems and conditional rules, including below-strength ones, stay off until chosen in rules. A modifier never chooses a rule: charged and heavy change only weapon abilities such as [LANCE] and [HEAVY], so a rule whose option needs the unit to have charged or remained stationary must also be chosen. Rules the simulator cannot calculate are never approximated: a phase it cannot estimate has status refused with its reasons, and a weapon whose rule stops it can be left out with the attacker's excludedWeapons, which the answer then lists under the attacker and each phase, so report that result as the unit without those weapons; and recognised rules it leaves out are listed under notCalculated, so explain those gaps rather than retrying; a rule there with calculateWith is calculated by that modifier instead, and one with unrecorded is a gap in Praetorium's rules data, which has no record of what it does yet, rather than a rule the simulator cannot model, and one with why says what stopped its answer. units name each unit's enhancement and Detachment upgrade; a rule that cannot affect this defender, such as one that excludes its keywords, is in neither rules nor notCalculated. A modifier that leaves every attack's characteristics unchanged in this matchup is listed under ignoredModifiers with why, so never read it as applied; when the player wants one calculated, offer to report it with send_feedback, passing its id. A weapon keyword whose effect lies outside the attacks, as [HARPOONED]'s charge bonus, is named in that phase's notModelled. melee.fightsBack lists what each of the defender's rules that let a destroyed model answer does to the attacker: its expected wounds lost and models destroyed for that rule's answer alone, over every outcome of the melee, a fight that destroys no such model counting as none, and when, after-attacker or with-unit, says whether the models fight once the attacker finishes or as their own unit does. Errors are reserved for unknown factions, units, rosters, entries or weapons, illegal unit sizes, wargear, attachments, Detachments, enhancements, or losses, and unavailable reference data. A weapon choice left out of weaponModes takes the option that does most against this defender. A side fields a detachment's rules and offers its stratagems only when its detachment is named, an enhancement applies only when named for its unit or among its choices, and another unit's aura applies only when that unit is listed in nearby and its rule chosen. The simulator link keeps loadouts but opens every unit at full strength. brief returns each phase's status, expected models and wounds and destroyedChance, with the units, chosenRules naming the rules switched on for each side, and every warning above.",
      inputSchema: simulateCombatToolSchema,
      annotations: READ_ONLY_TOOL,
    },
    (input) => simulateCombat(input, reader),
  )
  tools.registerTool(
    'optimize_loadout',
    {
      title: 'Find the best loadout against a unit',
      description:
        "Searches the attacking unit's legal wargear, with any attached leaders, for the loadout most likely to destroy the defender, then the most models destroyed, then the most wounds, then the most optional wargear that costs no points and replaces nothing, then the fewest choices changed from the start, as the simulator's Optimize does. Takes the same sides as simulate_combat, including a saved roster's unit by roster and entry; the attacker's choices and spreads, a unit's vs, or the roster unit's saved wargear are where the search starts, and excludedWeapons leaves weapons out of every loadout it scores, and model counts, enhancements and detachment upgrades stay fixed. mode ranks shooting followed by melee (combined), or one phase. Returns best and current, each with every attacking unit's choices and spreads, or its vs for a unit saved by VS Data IDs, ready for a roster pick or simulate_combat (a group left out keeps its default), its wargear by name, the weapon modes it used, and its odds; better says whether best beats current, or ties it while adding free wargear. exhaustive is true only when every legal loadout was checked; otherwise notes say why a better one may exist. Loadouts with rules the simulator cannot estimate are left out and named in notes. Takes up to about 20 seconds. Searches sent together wait their turn and answer within about 25 seconds, searching for less time when they waited, which notes say; one that cannot start in time answers that searches are busy.",
      inputSchema: optimizeLoadoutInputSchema,
      annotations: READ_ONLY_TOOL,
    },
    (input) => optimizeCombatLoadout(input, reader),
  )
  tools.registerTool(
    'compare_enhancements',
    {
      title: 'Compare enhancements against a unit',
      description:
        "Simulates the attacking unit once with each enhancement or Detachment upgrade its units, including attached leaders, can take in the attacker's detachment, and once with none, against the defender, as simulate_combat does. Takes the same sides as simulate_combat; name the attacker's detachment, since enhancements come from it, or give a saved roster's unit by roster and entry, which takes the roster's Detachments. A unit, attached units included, holds one enhancement or upgrade, so any the attacking unit holds is replaced by the one being compared. points keeps only those costing that much or less, such as the points a list has spare. mode ranks shooting followed by melee (combined), or one phase. Returns without, the result with neither, and enhancements, best first, each with its bearer, points, outcome, ruleSummary (VS Data's original summary of what it does, where it has one), the Detachment offering it, upgrade when it is a Detachment upgrade, and the choice and option a roster pick takes it as (a pick saved by VS Data IDs takes the option as vs.enhancement). An enhancement with notCalculated has rules the simulator cannot estimate, so its outcome leaves them out; say so rather than ranking it. It compares damage against this one defender only, never what an enhancement does for movement, durability elsewhere or scoring.",
      inputSchema: compareEnhancementsInputSchema,
      annotations: READ_ONLY_TOOL,
    },
    (input) => compareEnhancements(input, reader),
  )
}
