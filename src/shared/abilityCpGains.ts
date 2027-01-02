import {
  CLAIM_CP_GAINS_MAX,
  CP_GAINS_MAX,
  EVENT_CP_GAINS_MAX,
  mergedClaims,
  type FrozenClaimCpGain,
  type FrozenCpGain,
  type FrozenEventCpGain,
  type FrozenExemptCpGain,
} from '../core/abilityCp'
import { ROSTER_NAME_MAX_LENGTH } from '../core/battleFormat'
import type { Roster } from '../core/battle'
import { fieldedPicks } from '../core/printedDefaults'
import { remember } from '../core/collections'
import { reminderKey } from '../core/reminders'
import type { VsRecordFacts } from '../core/textFacts'
import { currentRosterIds } from '../core/retiredCatalogueIds'
import type { RosterPick } from '../core/roster'
import { vsActingAbilities, vsHeldAbilities } from '../core/vsDataRoster'
import { vsDetachmentRules } from './catalogue'
import type { LoadedCatalogue } from './catalogueIndex'
import { rosterDatasheetSelections } from './rosterDatasheetContext'
import { boughtDetachmentIds } from './rosterDetachments'
import { vsDefinitionsOf } from './vsDataBuild'
import { inBook, pickBookOf } from './vsDataPoints'
import { vsOnlyArmyRules } from './vsOnlySheet'

type GainRoster = { catalogueId: string; detachmentIds: readonly string[]; picks: readonly RosterPick[] }

/**
 * `claims` are those a roll, an event or a choice decides, and `warlordArmyRules` the alert keys of
 * the army rules only a Warlord gains by.
 */
export type PickCpGains = {
  gains: FrozenCpGain[]
  claims: FrozenClaimCpGain[]
  exempt?: FrozenExemptCpGain[]
  warlordArmyRules: string[]
  warlord: boolean
}

/**
 * By place in the list, each record frozen once a pick from typed links alone, never words; one a
 * roll, event or choice decides that also comes at a fixed moment is held both as a gain and as a
 * claim.
 */
export const pickCpGains = (loaded: LoadedCatalogue, roster: GainRoster): Map<number, PickCpGains> => readCpGains(loaded, roster).found

const typed = new WeakMap<VsRecordFacts, boolean>()
const typesCpGains = (facts: VsRecordFacts) =>
  remember(typed, facts, () => Object.values(facts).some((held) => held.cpGain !== undefined || held.cpGainClaim || held.cpGainExempt))

/** `faction` marks an army rule the pick's sheet prints as its own. */
export type HeldRecord = { record: string; name: string; kind?: 'faction' }

/** `placed` are the picks that build, in the order a list's frozen units follow them. */
export function heldRecordsOf(loaded: LoadedCatalogue, roster: GainRoster) {
  const links = loaded.vsRoster?.abilities
  const held = new Map<number, HeldRecord[]>()
  if (!links) return { held, placed: [] }
  const data = { catalogueId: roster.catalogueId, detachmentIds: [...roster.detachmentIds], picks: [...roster.picks] }
  const prepared = rosterDatasheetSelections(loaded, data)
  const definitions = vsDefinitionsOf(loaded)
  for (const unit of prepared.unitSelections) {
    const pick = data.picks[unit.pickIndex]
    if (!pick) continue
    const records: HeldRecord[] = []
    const vsUnit = unit.vs?.unit.unit ?? inBook(loaded.vsRoster?.units, pickBookOf(data.catalogueId, pick.catalogueId), pick.entryId)
    const shared = ((vsUnit && links.shared?.[vsUnit]) || []).filter(
      (id) => links.sharedBy?.[id]?.kind !== 'datasheet-group' && !unit.vs?.unit.without?.includes(id),
    )
    // An ability its player took away gives nothing, and still stands for the army rule of its name
    // the sheet prints.
    const own = unit.vs && definitions ? [...vsHeldAbilities(definitions, unit.vs.unit)] : []
    for (const id of unit.vs && definitions ? vsActingAbilities(definitions, unit.vs.unit) : [])
      records.push({ record: `ability:${id}`, name: links.names[id] ?? id })
    const definition = unit.vs && definitions?.get('unit', unit.vs.unit.unit)
    for (const id of definition ? vsOnlyArmyRules(loaded, pick.catalogueId ?? data.catalogueId, definition, own) : [])
      records.push({ record: `ability:${id}`, name: links.names[id] ?? id, kind: 'faction' })
    // A shared record is an army rule each unit it names prints as its own faction ability, as
    // Strategic Commander.
    for (const id of shared) records.push({ record: `ability:${id}`, name: links.names[id] ?? id, kind: 'faction' })
    held.set(unit.pickIndex, records)
  }
  return { held, placed: prepared.unitSelections }
}

function readCpGains(loaded: LoadedCatalogue, roster: GainRoster, recordsOf = heldRecordsOf) {
  const facts = loaded.vsRoster?.facts
  const found = new Map<number, PickCpGains>()
  // A rules version from before VS Data wrote `cpGain` has nothing to walk.
  if (!facts || !loaded.vsRoster?.abilities || !typesCpGains(facts)) return { found, placed: [] }
  const { held: heldByPick, placed } = recordsOf(loaded, roster)
  for (const unit of placed) {
    const held = heldByPick.get(unit.pickIndex)
    if (!held) continue
    const seen = new Set<string>()
    const gains: FrozenCpGain[] = []
    const claims: FrozenClaimCpGain[] = []
    const exempt: FrozenExemptCpGain[] = []
    const warlordArmyRules: string[] = []
    for (const { record, name, kind } of held) {
      const { cpGain: gain, cpGainClaim: claim, cpGainTerms: terms, cpGainExempt } = facts[record] ?? {}
      if ((!gain && !claim && !cpGainExempt) || seen.has(record)) continue
      seen.add(record)
      if (claim) claims.push({ ability: name, rule: record, ...(terms ? { terms } : {}) })
      if (cpGainExempt) exempt.push({ ability: name, rule: record, ...cpGainExempt })
      if (!gain) continue
      gains.push({ ability: name.slice(0, ROSTER_NAME_MAX_LENGTH), rule: record, ...gain })
      if (gain.condition === 'warlord' && kind === 'faction') warlordArmyRules.push(reminderKey({ kind, name }))
    }
    if (gains.length || claims.length || exempt.length)
      found.set(unit.pickIndex, {
        gains: gains.slice(0, CP_GAINS_MAX),
        claims,
        ...(exempt.length ? { exempt } : {}),
        warlordArmyRules,
        warlord: unit.warlord === true,
      })
  }
  return { found, placed }
}

/** By each rule's own ID, from the Detachments the list buys (`boughtDetachmentIds`). */
function* detachmentRules(loaded: LoadedCatalogue, roster: Pick<GainRoster, 'catalogueId' | 'detachmentIds'>) {
  for (const id of boughtDetachmentIds(loaded, roster.catalogueId, roster.detachmentIds)) {
    for (const { id: rule, name, facts } of vsDetachmentRules(loaded, roster.catalogueId, id) ?? []) {
      const ability = name.slice(0, ROSTER_NAME_MAX_LENGTH).trim()
      if (ability) yield { ability, rule: `ability:${rule}`, facts }
    }
  }
}

/**
 * Capped gains each time an event happens, one per rule. One at a fixed moment has no holder to
 * reach it with, so it is claimed (`detachmentClaimCpGains`).
 */
export function detachmentEventCpGains(
  loaded: LoadedCatalogue,
  roster: Pick<GainRoster, 'catalogueId' | 'detachmentIds'>,
): FrozenEventCpGain[] {
  const gains: FrozenEventCpGain[] = []
  for (const { ability, rule, facts } of detachmentRules(loaded, roster)) {
    const gain = facts?.cpGainEvent
    if (gain && !gains.some((held) => held.rule === rule)) gains.push({ ability, rule, ...gain })
  }
  return gains.slice(0, EVENT_CP_GAINS_MAX)
}

/** Those at a fixed moment are among them, as no unit holds them to be asked about at. */
const detachmentClaimCpGains = (loaded: LoadedCatalogue, roster: Pick<GainRoster, 'catalogueId' | 'detachmentIds'>) =>
  [...detachmentRules(loaded, roster)].flatMap(({ ability, rule, facts }) =>
    facts?.cpGainClaim || facts?.cpGain
      ? [{ ability, rule, ...(facts.cpGainTerms || facts.cpGain ? { terms: facts.cpGainTerms ?? facts.cpGain } : {}) }]
      : [],
  )

/** The Detachments' rules first, then the picks' in list order, one per rule a player tells apart (`mergedClaims`). */
function claimCpGains(detachmentClaims: readonly FrozenClaimCpGain[], picks: ReadonlyMap<number, PickCpGains>): FrozenClaimCpGain[] {
  const byPick = [...picks].toSorted(([left], [right]) => left - right).flatMap(([, held]) => held.claims)
  const named = [...detachmentClaims, ...byPick].map((claim) => ({
    ...claim,
    ability: claim.ability.slice(0, ROSTER_NAME_MAX_LENGTH).trim(),
  }))
  return mergedClaims(named.filter((claim) => claim.ability)).slice(0, CLAIM_CP_GAINS_MAX)
}

function exemptCpGains(loaded: LoadedCatalogue, roster: GainRoster, picks: ReadonlyMap<number, PickCpGains>): FrozenExemptCpGain[] {
  const detachmentGains = [...detachmentRules(loaded, roster)].flatMap(({ ability, rule, facts }) =>
    facts?.cpGainExempt ? [{ ability, rule, ...facts.cpGainExempt }] : [],
  )
  const unitGains = [...picks.values()].flatMap((held) => held.exempt ?? [])
  const gains = new Map<string, FrozenExemptCpGain>()
  for (const gain of [...detachmentGains, ...unitGains]) {
    const ability = gain.ability.slice(0, ROSTER_NAME_MAX_LENGTH).trim()
    if (ability && !gains.has(gain.rule)) gains.set(gain.rule, { ...gain, ability })
  }
  return [...gains.values()].slice(0, CLAIM_CP_GAINS_MAX)
}

/**
 * Drops whatever gains a sender put in, and freezes no unit's where the picks no longer build into
 * the units the list froze, one for one; `recordsOf` is for a caller that reads the held records
 * again.
 */
export function withFrozenCpGains<T extends Roster>(roster: T, loaded: LoadedCatalogue, recordsOf = heldRecordsOf): T {
  const built = roster.built
  if (!built) return roster
  const { eventCpGains: _sentEvents, claimCpGains: _sentClaims, exemptCpGains: _sentExempt, ...kept } = built
  const units = built.units.map(({ cpGains: _sent, ...unit }) => unit)
  const unfrozen = { ...roster, built: { ...kept, units } }
  const picks = fieldedPicks(built) ?? []
  try {
    const current = currentRosterIds({ catalogueId: built.catalogueId, detachmentIds: built.detachmentIds ?? [], picks })
    const list = { catalogueId: current.catalogueId, detachmentIds: current.detachmentIds, picks: current.picks ?? [] }
    const events = detachmentEventCpGains(loaded, list)
    const { found: gains, placed } = picks.length
      ? readCpGains(loaded, list, recordsOf)
      : { found: new Map<number, PickCpGains>(), placed: [] }
    const claims = claimCpGains(detachmentClaimCpGains(loaded, list), gains)
    const exempt = exemptCpGains(loaded, list, gains)
    const army = {
      ...kept,
      units,
      ...(events.length ? { eventCpGains: events } : {}),
      ...(claims.length ? { claimCpGains: claims } : {}),
      ...(exempt.length ? { exemptCpGains: exempt } : {}),
    }
    // A unit froze under the ID its pick was saved with, or the one the rules version reads it by
    // now.
    const fieldsAs = (at: number, entryId: string | undefined) => entryId === picks[at]?.entryId || entryId === list.picks[at]?.entryId
    if (![...gains.values()].some((held) => held.gains.length)) return { ...roster, built: army }
    if (placed.length !== units.length || placed.some((unit, at) => !fieldsAs(unit.pickIndex, units[at]!.entryId)))
      return { ...roster, built: army }
    return {
      ...roster,
      built: {
        ...army,
        units: units.map((unit, at) => {
          const held = gains.get(placed[at]!.pickIndex)?.gains
          return held?.length ? { ...unit, cpGains: held.map((gain) => ({ ...gain, timing: { ...gain.timing } })) } : unit
        }),
      },
    }
  } catch (error) {
    console.error({ event: 'cp_gain_freeze_failed', catalogueId: built.catalogueId, error })
    return unfrozen
  }
}
