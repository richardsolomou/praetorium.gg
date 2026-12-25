import { z } from 'zod'
import type { RosterPick, VsPick } from '../core/roster'
import { isUnitCompositionChoice, VS_ALLEGIANCE, VS_ENHANCEMENT, VS_MODELS, VS_UPGRADE } from '../core/unitChoices'
import { vsPickStrays } from '../core/vsPickUpgrade'
import { vsDefinitionsOf, vsUnitIdOf } from '../shared/vsDataBuild'
import { pickBookOf } from '../shared/vsDataPoints'
import { isOfferedToLists, vsOfferedPickOf } from '../shared/vsDataPicks'
import { blockingErrors, rosterProblems } from '../core/rosterLegality'
import { fieldedUnits, startingEmbarks } from '../core/battle'
import { frozenUnits } from '../core/rosterSnapshot'
import { unitBattleDetailsIn } from '../shared/unitBattleDetails'
import { vsDatasheetTransportLinesOf } from '../shared/vsDatasheetReference'
import { freeWargear } from '../shared/combatLoadouts'
import type { VsDataRecordRef } from '../contracts/reference'
import type { LoadedCatalogue } from '../shared/catalogueIndex'
import { freeWargearChangesIn } from '../shared/combatSnapshots'
import type { LoadedRules } from '../shared/rules'
import { SAVED_CHOICE_UNAVAILABLE } from '../shared/vsDataLegality'
import { attachedUnit, attachmentHost } from '../core/attachedUnits'
import { remember, uniqueBy } from '../core/collections'
import { patchedPicks } from '../core/rosterPatch'
import { currentRosterIds } from '../core/retiredCatalogueIds'
import { withHeldVs, withoutTranslation } from '../core/savedPicks'
import { calculateRosterPrice, SAVED_DATASHEET_UNAVAILABLE, savedRosterPriceInput, unavailablePriceSelections } from '../shared/pricing'
import { pricedDispositionNames, readableRoster } from '../shared/rosterFiles'
import { datasheetName, vsDatasheetName, vsFactionName, vsUnitName } from '../shared/vsDataNames'
import {
  COMBAT_PATROL,
  type CombatPatrol,
  type PatrolUnit,
  isPatrolList,
  patrolEnhancement,
  patrolModels,
  patrolVsId,
  patrolWargear,
} from '../core/combatPatrol'
import { listPatrol } from '../shared/combatPatrols'
import { READ_ONLY_TOOL, structured, toolError, type AgentTools } from './agentTools'
import { app } from './app'
import { CombatRefusal, detachmentId, namedUnit } from './combatTools'
import { activeReferenceCorpus } from './referenceApi'
import { withRecordSummary } from './referenceSummaries'
import {
  NO_PRIVATE_READER,
  rosterFromSource,
  rosterPatchSchema,
  rosterReadFacts,
  rosterSourceSchema,
  type PrivateRosterReader,
} from './rosterSources'

type SummarisedRoster = Parameters<typeof savedRosterPriceInput>[0] & { name: string; pointsBudget?: number | null }

type Priced = NonNullable<ReturnType<typeof calculateRosterPrice>>

/**
 * The IDs a VS pick holds that its unit doesn't offer, each with the IDs it does, as simulate_combat names an option a
 * unit lacks; none for a pick of a datasheet VS Data doesn't define here.
 */
function strayIds(loaded: LoadedCatalogue, catalogueId: string, pick: RosterPick) {
  const definitions = vsDefinitionsOf(loaded)
  // A pick kept from another rules version is that release's to read, as pricing reads it.
  const unit = pick.vs && !pick.rulesVersion && definitions && vsUnitIdOf(loaded, pickBookOf(catalogueId, pick.catalogueId), pick.entryId)
  if (!pick.vs || !definitions || !unit) return []
  return vsPickStrays(definitions, unit, pick.vs).map(({ field, kind, id, offered }) =>
    offered.length
      ? `it has no ${kind} ${id} under ${field}; it takes ${offered.join(', ')}`
      : `it has no ${kind} ${id} under ${field}; take its id from get_unit_options`,
  )
}

/**
 * What stops the list being fielded, as check_roster and get_my_roster word it. A saved choice or datasheet the data no
 * longer offers tells the player to reselect it; in a pick the caller wrote (`written`, by position) the answer names
 * each ID the unit doesn't offer instead, with those it does, as the caller wrote the ID and can correct it. A list playing
 * without the list rules has the rules it breaks in `waivedProblems`, so no agent takes it for a legal one.
 */
function listProblems(
  roster: SummarisedRoster,
  priced: Priced,
  loaded: LoadedCatalogue,
  written: readonly number[],
): { problems: string[]; waivedProblems?: string[] } {
  // A patrol its book no longer offers has said so, and names no unit to count as missing.
  if (isPatrolList(roster)) return { problems: rosterProblems(priced, roster).map((problem) => problem.message) }
  const strays = new Map(
    written.flatMap((at) => {
      const named = strayIds(loaded, roster.catalogueId, roster.picks[at]!)
      return named.length ? [[at, named] as const] : []
    }),
  )
  const built = new Set(priced.units.map((unit) => unit.key))
  // A pick VS Data alone builds, as in a book BSData has no catalogue for, is left unbuilt by a stray ID, which it names.
  const missing = roster.picks.filter((_, at) => !built.has(at) && !strays.has(at)).length
  const errors = priced.errors.flatMap((error) => {
    if (error.message !== SAVED_CHOICE_UNAVAILABLE && error.message !== SAVED_DATASHEET_UNAVAILABLE) return [error]
    // Pricing names the picks an error stands for; VS Data's checker says it once for every copy of the datasheet, so a
    // fine copy beside a stray one keeps its error too, rather than risk hiding one this can't place.
    const stated =
      ('picks' in error && Array.isArray(error.picks) && error.picks) ||
      ('unavailable' in error && Array.isArray(error.unavailable) && error.unavailable.map((problem) => problem.pickIndex))
    const affected = stated || roster.picks.flatMap((pick, at) => (pick.entryId === error.entryId ? [at] : []))
    const named = uniqueBy(
      affected.flatMap((at) => strays.get(at) ?? []),
      (message) => message,
    )
    // Any other pick it stands for may hold a choice that went for another reason, so the error stays for it.
    const unexplained = affected.some((at) => !strays.has(at))
    return [...named.map((message) => ({ ...error, message })), ...(unexplained || !named.length ? [error] : [])]
  })
  const blocking = new Set(blockingErrors(errors, roster.waivedRules))
  const waived = errors.filter((error) => !blocking.has(error)).map((error) => `${error.entryName}: ${error.message}`)
  const problems = [
    // Pricing's error and the checker's can both name one pick, so a stray ID is said once.
    ...uniqueBy(rosterProblems({ ...priced, errors }, roster), (problem) => problem.message).map((problem) => problem.message),
    ...(missing > 0 ? [`${missing} ${missing === 1 ? 'unit is' : 'units are'} missing from the current army data`] : []),
    ...embarkProblems(roster, priced, loaded),
  ]
  return { problems, ...(waived.length ? { waivedProblems: waived } : {}) }
}

/**
 * Each unit the list starts embarked in a transport that can't take it, as battle setup judges it and then leaves the
 * unit out of the transport: over its capacity, or of a kind it doesn't carry. The builder never saves one, so only a
 * list written another way, as over MCP, holds one.
 */
function embarkProblems(roster: SummarisedRoster, priced: Priced, loaded: LoadedCatalogue) {
  if (!roster.picks.some((pick) => pick.embarkedIn !== undefined)) return []
  const details = unitBattleDetailsIn(
    loaded,
    roster.catalogueId,
    roster.picks.map((pick) => pick.entryId),
  )
  // Setup's units follow the priced units, whose keys are the picks' positions.
  return startingEmbarks(fieldedUnits(frozenUnits(roster.picks, priced.units, details))).flatMap((unit, at) =>
    unit.startingEmbarkRefused
      ? [`${unit.name} (entry ${priced.units[at]!.key + 1}) can't start embarked as saved: ${unit.startingEmbarkRefused}`]
      : [],
  )
}

/**
 * A roster an agent is about to save, checked as its reader will read it: each unit holding a choice the reader would
 * leave out, as the builder's unavailable selections do (an id get_unit_options never offered it, an Enhancement from a
 * Detachment the list doesn't take), which a save must refuse rather than report as saved. Empty while its army data
 * is unavailable.
 */
export async function rosterSaveCheck(roster: SummarisedRoster) {
  const instance = app()
  const [loaded, rules] = await Promise.all([instance.catalogueFor(roster.catalogueId), instance.rulesFor(roster.catalogueId)])
  const input = savedRosterPriceInput(roster)
  const priced = loaded && calculateRosterPrice(input, loaded, rules)
  if (!priced) return []
  // A datasheet the data no longer holds is kept and shown as unavailable, not dropped, so only its selections count.
  // A VS pick whose datasheet VS Data still defines and can't build fails on its own ids, which the reader resets. A pick
  // without vs is left out: the save may keep a translation get_my_roster served beside it, which this check can't see;
  // one kept from an earlier rules version is that release's to read, as pricing leaves it.
  const dropped = (selection: ReturnType<typeof unavailablePriceSelections>[number]) => {
    if (selection.kind !== 'datasheet') return true
    const pick = roster.picks[selection.pickIndex]
    return Boolean(pick?.vs && !pick.rulesVersion && vsUnitIdOf(loaded, roster.catalogueId, selection.entryId))
  }
  const droppedAt = new Set(
    unavailablePriceSelections(input, loaded).flatMap((selection) => (dropped(selection) ? [selection.pickIndex] : [])),
  )
  const unitName = (at: number) => {
    const { entryId } = roster.picks[at]!
    // A pick that can't build has no priced unit, so it is named from the data, as the builder names it.
    const built = priced.units.find((unit) => unit.key === at)?.name
    return built ?? datasheetName(loaded, roster.catalogueId, entryId) ?? vsUnitName(loaded, roster.catalogueId, entryId) ?? entryId
  }
  return [...droppedAt]
    .toSorted((left, right) => left - right)
    .map((at) => {
      const strays = strayIds(loaded, roster.catalogueId, roster.picks[at]!)
      return `${unitName(at)} (entry ${at + 1}${strays.length ? `: ${strays.join('; ')}` : ''})`
    })
}

/**
 * The picks an agent saves. One sent back with the translation get_my_roster served beside it, and no `vs` of its own,
 * keeps that translation as its `vs` where VS Data builds its unit, as the builder's edits keep it (`editedPick`): the
 * save keeps a served translation only beside a pick left exactly as stored (`withKeptTranslations`), so any edit, a
 * nickname included, would lose it. Any other served translation is dropped, as the builder drops it.
 */
export async function withSentTranslations<T extends RosterPick>(roster: SummarisedRoster & { picks: readonly T[] }) {
  const picks: readonly T[] = roster.picks
  const sent = picks.map(withoutTranslation)
  if (!picks.some((pick) => pick.translatedVs && !pick.vs)) return sent
  const instance = app()
  const [loaded, rules] = await Promise.all([instance.catalogueFor(roster.catalogueId), instance.rulesFor(roster.catalogueId)])
  // Priced as the builder prices a list it edits, each served translation standing in for the `vs` its pick lacks.
  const read: readonly RosterPick[] = picks
  const priced = loaded && calculateRosterPrice(savedRosterPriceInput({ ...roster, picks: read.map(withHeldVs) }), loaded, rules)
  const builtByVs = new Set(priced ? priced.units.flatMap((unit) => (unit.vs ? [unit.key] : [])) : [])
  return picks.map((pick, at) => (pick.translatedVs && !pick.vs && builtByVs.has(at) ? withHeldVs(pick) : sent[at]!))
}

/**
 * Why a save can't answer as done, when the roster read back after it doesn't hold each unit where the save sent it;
 * null when it does. A save stores every pick it is sent, so a difference means another write reached the roster
 * between this save and its read, and the agent must hear that rather than a success.
 */
export function unsavedEntries(
  sent: { catalogueId: string; detachmentIds: readonly string[]; picks: readonly RosterPick[] },
  held: readonly RosterPick[],
) {
  // Through the ID maps the store applies to a save, so a moved ID compares as stored.
  const picks = currentRosterIds(sent).picks
  const differs = picks.findIndex((pick, at) => held[at]?.entryId !== pick.entryId)
  const from = differs === -1 && held.length !== picks.length ? picks.length : differs
  if (from === -1) return null
  const what =
    held.length === picks.length
      ? `a different unit at entry ${from + 1} than you sent`
      : `${held.length} ${held.length === 1 ? 'entry' : 'entries'}, not the ${picks.length} you sent, differing from entry ${from + 1}`
  return `Saved, but the roster read back holds ${what}. Another change to it may have landed at the same time. Read it with get_my_roster, then save the whole roster again.`
}

/** A list as the readable export names it, so an agent never has to resolve catalogue ids itself; null while its army data is unavailable. */
export async function rosterSummary(roster: SummarisedRoster, written: readonly number[] = []) {
  const instance = app()
  const [loaded, rules] = await Promise.all([instance.catalogueFor(roster.catalogueId), instance.rulesFor(roster.catalogueId)])
  if (!loaded) return null
  const input = savedRosterPriceInput(roster)
  const priced = calculateRosterPrice(input, loaded, rules)
  if (!priced) return null
  const patrol = listPatrol(loaded, roster)
  if (patrol) return patrolSummary(roster, patrol, loaded)
  const records = vsRecordsOf(loaded, priced.detachments)
  return {
    ...readableRoster(
      { ...input, name: roster.name, pointsBudget: roster.pointsBudget },
      loaded,
      { ...priced, disposition: priced.disposition ?? null },
      pricedDispositionNames(priced, rules),
      rules?.importNames?.datasheetNames,
    ),
    ...(records.length ? { records } : {}),
    ...listProblems(roster, priced, loaded, written),
    // What the builder warns under "Could not check every rule": not proven illegal, so not a problem.
    unchecked: priced.unhandled,
    ...wargearLeftOff(roster, loaded, rules, priced.units),
  }
}

/**
 * What a patrol unit's own datasheet prints, in the shape `get_datasheet` answers any other unit's, which holds none of
 * these: a patrol's units are fielded only there.
 */
const patrolStats = ({ profiles, keywords, modelKeywords, abilities, attachments }: NonNullable<PatrolUnit['sheet']>) => ({
  profiles: profiles.map(({ name, type, count, values }) => ({ name, type, ...(count === undefined ? {} : { count }), values })),
  keywords,
  ...(modelKeywords ? { modelKeywords } : {}),
  abilities: abilities.map(({ name }) => name),
  ...(attachments.length ? { leads: attachments.map(({ name }) => name) } : {}),
})

/** A Combat Patrol as `rosterSummary` gives any other list: its units come with the patrol, so none is a pick to change. */
function patrolSummary(roster: SummarisedRoster, patrol: CombatPatrol, loaded: LoadedCatalogue) {
  const enhancement = patrolEnhancement(patrol, roster.picks)
  const told: ReturnType<typeof listProblems> & ReturnType<typeof wargearLeftOff> = {
    problems: [],
    freeWargearLeftOut: [],
    wargearTradeOffs: [],
  }
  return {
    name: roster.name,
    faction: vsFactionName(loaded, roster.catalogueId),
    combatPatrol: {
      name: patrol.name,
      enhancement: enhancement?.name ?? null,
      enhancementChoices: patrol.enhancements.map(({ id, name }) => ({ id, name })),
    },
    size: COMBAT_PATROL,
    limit: null,
    points: 0,
    detachments: [{ name: patrol.name, points: null }],
    dispositions: [],
    units: patrol.units.map((unit) => ({
      name: unit.name,
      models: patrolModels(unit),
      warlord: unit.warlord === true,
      wargear: patrolWargear(unit),
      ...(unit.sheet ? patrolStats(unit.sheet) : {}),
    })),
    records: [{ kind: 'combat-patrol', id: patrolVsId(patrol.id) }],
    unchecked: [],
    ...told,
  }
}

/**
 * The VS Data records a list's facts read, for an agent to name: each Detachment it takes that VS Data defines, in the
 * list's order, then the points snapshots its rules version prices from, the current update first.
 */
function vsRecordsOf(loaded: LoadedCatalogue, detachments: readonly { id: string }[]): VsDataRecordRef[] {
  const definitions = vsDefinitionsOf(loaded)
  if (!definitions) return []
  const detachmentIds = detachments.flatMap(({ id }) => {
    const vsId = loaded.vsRoster?.detachments[id]
    return vsId && definitions.get('detachment', vsId) ? [vsId] : []
  })
  return [
    ...[...new Set(detachmentIds)].map((id) => ({ kind: 'detachment', id })),
    ...definitions.points.map(({ id }) => ({ kind: 'points-snapshot', id })),
  ]
}

/**
 * Optional wargear a list's units leave off that costs no points and replaces nothing: freely, where taking it would
 * leave no model worse off, or as a trade-off with the changes it makes, such as Shieldvanes' better save for less Move.
 */
function wargearLeftOff(
  roster: SummarisedRoster,
  loaded: LoadedCatalogue,
  rules: LoadedRules | null,
  units: NonNullable<ReturnType<typeof calculateRosterPrice>>['units'],
) {
  const picks = roster.picks.map(({ embarkedIn: _transport, ...pick }) => ({ catalogueId: roster.catalogueId, ...pick }))
  // Wargear on one unit changes only the unit it fields in, so each is fielded with just its leaders and support units,
  // not with the whole list behind it, which keeps a summary quick.
  const alone = new Map<number, { position: (key: number) => number; changes: ReturnType<typeof freeWargearChangesIn> } | null>()
  const freeWargearChanges = (
    unit: (typeof units)[number],
    choice: (typeof unit.choices)[number],
    option: (typeof choice.options)[number],
  ) => {
    const host = attachmentHost(picks, unit.key)
    const group = remember(alone, host, () => {
      const members = [host, ...attachedUnit(picks, host)].toSorted((left, right) => left - right)
      const others = [...picks.keys()].filter((at) => !members.includes(at)).map((at) => at + 1)
      const kept = patchedPicks(picks, { remove: others })
      if ('refused' in kept) return null
      const fielded = { catalogueId: roster.catalogueId, detachmentIds: [...roster.detachmentIds], picks: kept.picks }
      return { position: (key: number) => members.indexOf(key), changes: freeWargearChangesIn(loaded, rules, fielded) }
    })
    return group ? group.changes({ ...unit, key: group.position(unit.key) }, choice, option) : null
  }
  const leftOff = units.flatMap((unit) => {
    // Options can share a limit on one item, as a Legionaries unit's champion and legionaries do on its one Chaos Icon,
    // so an item is named once, and not where its limit leaves no room.
    const open = new Set(freeWargear(unit, vsDefinitionsOf(loaded)).filter((option) => !option.count && option.max > 0))
    const offered = unit.choices.flatMap((choice) =>
      choice.options.filter((option) => open.has(option)).map((option) => ({ choice, option })),
    )
    return uniqueBy(offered, ({ option }) => option.id).map(({ choice, option }) => ({
      unit: vsDatasheetName(loaded, roster.catalogueId, unit.entryId, rules?.importNames?.datasheetNames) ?? unit.name,
      entry: unit.key + 1,
      wargear: option.name,
      changes: freeWargearChanges(unit, choice, option),
    }))
  })
  const tradesOff = (changes: (typeof leftOff)[number]['changes']) => changes?.some(({ worse }) => worse) ?? false
  return {
    // An option whose unit can't be fielded to tell what it changes says so, rather than passing for a free one.
    freeWargearLeftOut: leftOff
      .filter(({ changes }) => !tradesOff(changes))
      .map(({ changes, ...left }) => ({ ...left, ...(changes ? {} : { unmeasured: true as const }) })),
    wargearTradeOffs: leftOff
      .filter(({ changes }) => tradesOff(changes))
      .map((left) => ({ ...left, changes: left.changes!.map(({ change }) => change) })),
  }
}

/** A saved roster as save_roster takes it back: an automatically named one sends no name, so saving it keeps the generated title. */
export const reusableRoster = <T extends { name: string; automaticName: boolean }>(roster: T) =>
  roster.automaticName ? { ...roster, name: '' } : roster

const rosterInput = {
  roster: rosterSourceSchema(
    'A complete roster in the shape save_roster takes, such as the roster get_my_roster returns or a draft built from list_units and get_unit_options ids.',
  ),
  patch: rosterPatchSchema.optional(),
}

const unavailable = () => toolError('unavailable', 'Praetorium army data is temporarily unavailable.')

const MAX_OPTION_UNITS = 12
const unitOptionsInput = {
  faction: z.string().trim().min(1).max(160).describe('Faction id, URL slug, or display name from list_reference or list_units.'),
  units: z
    .array(
      z.object({
        unit: z.string().trim().min(1).max(400).describe('Unit id, slug, or name from list_units.'),
        models: z.int().min(1).max(60).optional().describe('Unit size; per-model limits depend on it. Defaults to the minimum size.'),
      }),
    )
    .min(1)
    .max(MAX_OPTION_UNITS)
    .describe('The units to read options for, priced together as one list in this battle size and detachment.'),
  battleSize: z.int().min(1).max(10_000).default(2_000).describe('The roster limit in points.'),
  detachment: z
    .string()
    .trim()
    .min(1)
    .max(160)
    .optional()
    .describe('Detachment id, slug, or name from list_units; enhancements and detachment upgrades are offered only under one.'),
}

type PricedUnit = NonNullable<ReturnType<typeof calculateRosterPrice>>['units'][number]

/** Where a VS pick saves each of its choices, by the choice's key. */
const vsField = (key: string) =>
  key === VS_MODELS
    ? 'vs.models'
    : key === VS_ENHANCEMENT || key === VS_UPGRADE
      ? 'vs.enhancement'
      : key === VS_ALLEGIANCE
        ? 'vs.allegiance'
        : 'vs.options'

/** The VS Data record an option is, where pricing files one under it: every Enhancement and Detachment upgrade. */
const optionRecord = (option: object) => ('vsDataId' in option && typeof option.vsDataId === 'string' ? option.vsDataId : undefined)

/**
 * A priced unit's decisions as a pick sets them: names first, the ids a pick takes beside them, and nothing a rules text
 * says. Each Enhancement and Detachment upgrade carries what it does (`summarized`), as its Detachment's page says it.
 */
function unitOptions(unit: PricedUnit, summarized: <T extends object>(option: T, record: string | undefined) => T, vs?: VsPick) {
  if (vs)
    return {
      name: unit.name,
      entryId: unit.entryId,
      points: unit.points,
      models: {
        count: unit.size.models,
        min: unit.size.min,
        max: unit.size.max,
        ...(unit.size.options ? { sizes: unit.size.options } : {}),
      },
      vs,
      toggles: unit.toggles.map((toggle) => ({
        name: toggle.name,
        key: toggle.key,
        set: 'vs.warlord',
        ...(toggle.required ? { required: true } : {}),
      })),
      choices: unit.choices.map((choice) => ({
        name: choice.name,
        key: choice.key,
        set: vsField(choice.key),
        optional: choice.optional,
        room: choice.room,
        ...(choice.least ? { least: choice.least } : {}),
        ...(choice.uniform ? { uniform: true } : {}),
        options: choice.options.map((option) => {
          const shown = {
            name: option.name,
            id: option.id,
            ...(option.points ? { points: option.points } : {}),
            taken: option.count,
            min: option.min,
            max: option.max,
          }
          // A VS pick's Enhancement or upgrade option is its VS Data record.
          const special = choice.key === VS_ENHANCEMENT || choice.key === VS_UPGRADE
          return special ? summarized(shown, optionRecord(option) ?? option.id) : shown
        }),
      })),
    }
  return {
    name: unit.name,
    entryId: unit.entryId,
    points: unit.points,
    models: { count: unit.size.models, min: unit.size.min, max: unit.size.max, ...(unit.size.options ? { sizes: unit.size.options } : {}) },
    toggles: unit.toggles.map((toggle) => ({ name: toggle.name, key: toggle.key, ...(toggle.required ? { required: true } : {}) })),
    choices: unit.choices.map((choice) => {
      const kind = 'kind' in choice && choice.kind ? choice.kind : isUnitCompositionChoice(choice) ? 'composition' : 'wargear'
      return {
        name: choice.name,
        key: choice.key,
        kind,
        set: choice.room > 1 ? (choice.uniform ? 'spreads, every model one option' : 'spreads') : 'choices',
        ...(choice.owner ? { model: choice.owner.name } : {}),
        optional: choice.optional,
        room: choice.room,
        ...(choice.least ? { least: choice.least } : {}),
        options: choice.options.map((option) => {
          const shown = {
            name: option.name,
            id: option.id,
            ...(option.points ? { points: option.points } : {}),
            taken: option.count,
            min: option.min,
            max: option.max,
          }
          return kind === 'enhancement' || kind === 'upgrade' ? summarized(shown, optionRecord(option)) : shown
        }),
      }
    }),
  }
}

/** The named units priced together as one list, so detachment costs and army-wide limits shape their options. */
export async function unitOptionsFor({ faction, units, battleSize, detachment }: z.output<z.ZodObject<typeof unitOptionsInput>>) {
  const corpus = await activeReferenceCorpus()
  if (!corpus) return unavailable()
  try {
    const named = await Promise.all(units.map((wanted) => namedUnit(corpus, faction, wanted.unit)))
    const { faction: found, loaded, rules } = named[0]!
    // list_units leaves out what this rules version offers no list, so its options aren't given either.
    const unoffered = named.filter((entry) => !isOfferedToLists(loaded, found.id, entry.unit.id)).map((entry) => entry.unit.name)
    if (unoffered.length)
      return toolError(
        'refused',
        `${unoffered.join(', ')} ${unoffered.length > 1 ? 'are' : 'is'} not offered to lists in this rules version; list_units leaves ${unoffered.length > 1 ? 'them' : 'it'} out. A list that already holds one shows it as no longer available.`,
      )
    const detachmentIds = detachment ? [detachmentId(loaded, found.id, detachment)] : []
    const list = { catalogueId: found.id, detachmentIds }
    const picks = named.map((entry, index): RosterPick => {
      const models = units[index]!.models
      const vs = vsOfferedPickOf(loaded, list, entry.unit.id, models)
      return vs ? { entryId: entry.unit.id, vs } : { entryId: entry.unit.id, ...(models ? { models } : {}) }
    })
    const priced = calculateRosterPrice(
      savedRosterPriceInput({ catalogueId: found.id, detachmentIds, disposition: null, limit: battleSize, picks }),
      loaded,
      rules,
    )
    if (!priced) return unavailable()
    const summarized = <T extends object>(option: T, record: string | undefined) =>
      withRecordSummary(corpus.summaries, found.id, option, record)
    return structured({
      roster: {
        catalogueId: found.id,
        detachmentIds,
        limit: battleSize,
        dispositions: priced.dispositions.map((id) => ({ name: rules?.dispositions.get(id) ?? id, id })),
      },
      units: picks.map((pick, index) => {
        const unit = priced.units.find((candidate) => candidate.key === index)
        if (!unit) return { name: named[index]!.unit.name, entryId: pick.entryId, unavailable: true }
        // What a transport carries, as get_datasheet states it, so a list's embarks need no guess at its capacity.
        const transport = vsDatasheetTransportLinesOf(loaded, found.id, pick.entryId)?.join(' ')
        return { ...unitOptions(unit, summarized, pick.vs), ...(transport ? { transport } : {}) }
      }),
    })
  } catch (error) {
    if (error instanceof CombatRefusal) return toolError(error.type, error.reasons.join(' '))
    throw error
  }
}

export function registerRosterTools(server: AgentTools, reader: PrivateRosterReader = NO_PRIVATE_READER) {
  server.registerTool(
    'check_roster',
    {
      title: 'Check a roster',
      description:
        'Prices a roster and lists every problem that stops it being fielded, without saving it or needing an account: the same summary get_my_roster gives a saved list. summary names each unit with its points, models, wargear, enhancements, Warlord and attachments, and gives the total; records names the VS Data records its facts read, each Detachment and the points snapshot its prices come from; problems is empty when the list can be fielded. waivedProblems, present only when the list switched the list rules off and breaks some, names what it breaks: it can be played, but it is not legal. unchecked names restrictions Praetorium could not evaluate, which the player must check in the source rules before playing. freeWargearLeftOut names optional wargear that costs no points and replaces nothing but is not taken; take it with get_unit_options unless the player left it out on purpose, and where it is unmeasured, which a list that can’t be fielded leaves, check what it changes first. wargearTradeOffs names such wargear that would also leave a model worse off, with what it changes, such as a better save for less Move: a choice, not an oversight. Pass a saved roster’s id or link instead of the roster, and a patch to try a change without rebuilding the list; a saved roster’s answer gives its updatedAt, which a patch’s baseUpdatedAt names, and a patched one names each entry it removed or replaced in patched. Picks take the format save_roster takes: a field a pick doesn’t hold is refused, and a choice its datasheet doesn’t offer shows as a problem that save_roster refuses.',
      inputSchema: rosterInput,
      annotations: READ_ONLY_TOOL,
    },
    async ({ roster: source, patch }) => {
      const read = await rosterFromSource(source, patch, reader)
      if ('refusal' in read) return read.refusal
      const summary = await rosterSummary(read.roster, read.written)
      return summary ? structured({ summary, ...(await rosterReadFacts(read)) }, { problems: summary.problems.length }) : unavailable()
    },
  )
  server.registerTool(
    'get_unit_options',
    {
      title: 'Read unit options for a roster',
      description:
        "Lists what each named unit lets a roster pick set, with names first and the ids a pick takes beside them: its sizes, its toggles (key of the Warlord toggle: set toggles {key: 1} on exactly one CHARACTER), and every choice group (wargear, enhancement, detachment upgrade, unit composition) with its options' ids, points, how many the default loadout takes (taken), and per-option min and max. A choice whose set is choices takes {key: optionId}; omit an optional one to decline it. One whose set is spreads takes {key: {optionId: count}}, counts within each option's min and max, totalling no more than room and at least least; for 'every model one option' give the whole room to one option. A group whose key extends another's key and option id applies only while that option is taken. Enhancements and detachment upgrades appear only with a detachment, at their cost, each with its ruleSummary, VS Data's original summary of what it does, where it has one; a list takes each enhancement once, on a unit its bearer in list_units admits, mostly a CHARACTER that is not an Epic Hero, and a unit holds at most one, counting the leaders and support units attached to it, which these options can't see; check_roster flags a second. roster gives the catalogueId, detachmentIds and dispositions a save_roster or check_roster roster takes. Leave out a choice to keep the default; check the finished list with check_roster. A unit returned with vs is fielded by VS Data IDs: save its pick as {entryId, vs} with vs as returned and no models, choices, spreads or toggles, and change vs instead. Each choice's set names where: vs.options takes {choice key: {option id: count}}, counts within each option's max and totalling no more than room; uniform gives the whole room to one option; vs.models takes {option id: count} totalling room; vs.enhancement takes one option id from the enhancement or upgrade choice, since a unit holds one; vs.allegiance takes one option id; vs.warlord takes the Warlord toggle's key on exactly one unit. A transport gives transport, what it carries, which a pick's embarkedIn must keep within; check_roster flags a unit that can't start in its transport.",
      inputSchema: unitOptionsInput,
      annotations: READ_ONLY_TOOL,
    },
    unitOptionsFor,
  )
}
