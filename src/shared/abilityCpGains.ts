import {
  CLAIM_CP_GAINS_MAX,
  CP_GAINS_MAX,
  EVENT_CP_GAINS_MAX,
  mergedClaims,
  type FrozenClaimCpGain,
  type FrozenCpGain,
  type FrozenEventCpGain,
} from '../core/abilityCp'
import { ROSTER_NAME_MAX_LENGTH } from '../core/battleFormat'
import { fieldedPicks, type Roster } from '../core/battle'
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
 * What one pick freezes of the CP its abilities gain, those whose gain a roll, an event or a choice decides (`claims`),
 * and the alert keys of the army rules among them only a Warlord gains by.
 */
export type PickCpGains = { gains: FrozenCpGain[]; claims: FrozenClaimCpGain[]; warlordArmyRules: string[]; warlord: boolean }

/**
 * Each pick's typed CP gains, by its place in the list: the `cpGain` of every VS Data record a pick holds. A pick holds
 * the abilities VS Data's links give it (`vsHeldAbilities`), the army rules its sheet lists (`vsOnlyArmyRules`), and a
 * `shared.*` record VS Data names its unit in, as Strategic Commander is one record for every unit with it. Words never decide it, and a pick no typed link proves holds nothing. Each record freezes once
 * a pick. A record whose gain a roll, an event or a choice decides (`cpGainClaim`) is held the same way, by name, for its
 * side to claim; one that also comes at a fixed moment is held both ways.
 */
export const pickCpGains = (loaded: LoadedCatalogue, roster: GainRoster): Map<number, PickCpGains> => readCpGains(loaded, roster).found

const typed = new WeakMap<VsRecordFacts, boolean>()
const typesCpGains = (facts: VsRecordFacts) =>
  remember(typed, facts, () => Object.values(facts).some((held) => held.cpGain !== undefined || held.cpGainClaim))

/** A VS Data record a pick holds, by its key, with its name, and `faction` for an army rule its sheet prints as its own. */
export type HeldRecord = { record: string; name: string; kind?: 'faction' }

/**
 * The records each pick of a list holds, by its place in the list, with the picks that build in the order a list's frozen
 * units follow them: what its VS build gives it (`vsHeldAbilities`), the army rules its sheet lists (`vsOnlyArmyRules`),
 * and a `shared.*` record VS Data names its unit in, as Strategic Commander. Words never decide it.
 */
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
    const shared = ((vsUnit && links.shared?.[vsUnit]) || []).filter((id) => !unit.vs?.unit.without?.includes(id))
    // A pick holds what its VS build gives it, and the army rules its sheet lists (`vsOnlyArmyRules`), as Transhuman Strategist.
    // An ability its player took away gives nothing, and still stands for the army rule of its name the sheet prints.
    const own = unit.vs && definitions ? [...vsHeldAbilities(definitions, unit.vs.unit)] : []
    for (const id of unit.vs && definitions ? vsActingAbilities(definitions, unit.vs.unit) : [])
      records.push({ record: `ability:${id}`, name: links.names[id] ?? id })
    const definition = unit.vs && definitions?.get('unit', unit.vs.unit.unit)
    for (const id of definition ? vsOnlyArmyRules(loaded, pick.catalogueId ?? data.catalogueId, definition, own) : [])
      records.push({ record: `ability:${id}`, name: links.names[id] ?? id, kind: 'faction' })
    // A shared record is an army rule each unit it names prints as its own faction ability, as Strategic Commander.
    for (const id of shared) records.push({ record: `ability:${id}`, name: links.names[id] ?? id, kind: 'faction' })
    held.set(unit.pickIndex, records)
  }
  return { held, placed: prepared.unitSelections }
}

/** Each pick's gains (`pickCpGains`), with the picks that build, in the order a list's frozen units follow them. */
function readCpGains(loaded: LoadedCatalogue, roster: GainRoster, recordsOf = heldRecordsOf) {
  const facts = loaded.vsRoster?.facts
  const found = new Map<number, PickCpGains>()
  // A rules version none of whose records gains CP, as every one before VS Data wrote `cpGain`, has nothing to walk.
  if (!facts || !loaded.vsRoster?.abilities || !typesCpGains(facts)) return { found, placed: [] }
  const { held: heldByPick, placed } = recordsOf(loaded, roster)
  for (const unit of placed) {
    const held = heldByPick.get(unit.pickIndex)
    if (!held) continue
    const seen = new Set<string>()
    const gains: FrozenCpGain[] = []
    const claims: FrozenClaimCpGain[] = []
    const warlordArmyRules: string[] = []
    for (const { record, name, kind } of held) {
      const { cpGain: gain, cpGainClaim: claim, cpGainTerms: terms } = facts[record] ?? {}
      if ((!gain && !claim) || seen.has(record)) continue
      seen.add(record)
      if (claim) claims.push({ ability: name, ...(terms ? { terms } : {}) })
      if (!gain) continue
      gains.push({ ability: name.slice(0, ROSTER_NAME_MAX_LENGTH), ...gain })
      if (gain.condition === 'warlord' && kind === 'faction') warlordArmyRules.push(reminderKey({ kind, name }))
    }
    if (gains.length || claims.length)
      found.set(unit.pickIndex, { gains: gains.slice(0, CP_GAINS_MAX), claims, warlordArmyRules, warlord: unit.warlord === true })
  }
  return { found, placed }
}

/** The rules VS Data gives the Detachments a list buys (`boughtDetachmentIds`), read by each rule's own ID, by name. */
function* detachmentRules(loaded: LoadedCatalogue, roster: Pick<GainRoster, 'catalogueId' | 'detachmentIds'>) {
  for (const id of boughtDetachmentIds(loaded, roster.catalogueId, roster.detachmentIds)) {
    for (const { name, facts } of vsDetachmentRules(loaded, roster.catalogueId, id) ?? []) {
      const ability = name.slice(0, ROSTER_NAME_MAX_LENGTH).trim()
      if (ability) yield { ability, facts }
    }
  }
}

/**
 * The CP the rules of the Detachments a list buys gain each time an event happens, as Heroes of Legend's for completing an
 * Oath's Deed: the `cpGain` of each rule VS Data gives the Detachment, read by the rule's own ID (`vsDetachmentRules`),
 * never by its card's words, one per rule. A rule's gain at a fixed moment has no holder in the army to reach that moment
 * with, so it is claimed by name instead, as an `{ unresolved }` one is (`detachmentClaimCpGains`).
 */
export function detachmentEventCpGains(
  loaded: LoadedCatalogue,
  roster: Pick<GainRoster, 'catalogueId' | 'detachmentIds'>,
): FrozenEventCpGain[] {
  const gains: FrozenEventCpGain[] = []
  for (const { ability, facts } of detachmentRules(loaded, roster)) {
    const gain = facts?.cpGainEvent
    if (gain && !gains.some((held) => held.ability === ability)) gains.push({ ability, ...gain })
  }
  return gains.slice(0, EVENT_CP_GAINS_MAX)
}

/**
 * The Detachment rules a list buys whose gain a roll, an event or a choice decides (`cpGainClaim`), one per rule, and those
 * at a fixed moment, which no unit holds to be asked about at.
 */
const detachmentClaimCpGains = (loaded: LoadedCatalogue, roster: Pick<GainRoster, 'catalogueId' | 'detachmentIds'>) =>
  [...detachmentRules(loaded, roster)].flatMap(({ ability, facts }) =>
    facts?.cpGainClaim || facts?.cpGain
      ? [{ ability, ...(facts.cpGainTerms || facts.cpGain ? { terms: facts.cpGainTerms ?? facts.cpGain } : {}) }]
      : [],
  )

/** The claims a list freezes, its Detachments' rules first and then its picks' abilities in list order, one per name. */
function claimCpGains(detachmentClaims: readonly FrozenClaimCpGain[], picks: ReadonlyMap<number, PickCpGains>): FrozenClaimCpGain[] {
  const byPick = [...picks].toSorted(([left], [right]) => left - right).flatMap(([, held]) => held.claims)
  const named = [...detachmentClaims, ...byPick].map((claim) => ({
    ...claim,
    ability: claim.ability.slice(0, ROSTER_NAME_MAX_LENGTH).trim(),
  }))
  return mergedClaims(named.filter((claim) => claim.ability)).slice(0, CLAIM_CP_GAINS_MAX)
}

/**
 * A fielded list with each unit's typed CP gains frozen into it (`cpGains`), which the battle offers its side as it reaches
 * their moments (`dueAbilityCpGains`), its Detachments' gains on an event (`eventCpGains`, `detachmentEventCpGains`),
 * which the side claims whenever the event happens (`eventAbilityCpGains`), and the gains a roll, an event or a choice
 * decides that its units or Detachments hold (`claimCpGains`), which the side claims by name when the rule gives the CP
 * (`claimAbilityCpGains`); whatever a sender put in any of them is dropped. It reads the picks the fold plays
 * (`fieldedPicks`), and freezes no unit's gains where they no longer build into the units the list froze, one for one;
 * the list's own gains hold whatever its units are. `recordsOf` finds the records its picks hold, for a caller that reads
 * them again.
 */
export function withFrozenCpGains<T extends Roster>(roster: T, loaded: LoadedCatalogue, recordsOf = heldRecordsOf): T {
  const built = roster.built
  if (!built) return roster
  const { eventCpGains: _sentEvents, claimCpGains: _sentClaims, ...kept } = built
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
    const army = {
      ...kept,
      units,
      ...(events.length ? { eventCpGains: events } : {}),
      ...(claims.length ? { claimCpGains: claims } : {}),
    }
    // A unit froze under the ID its pick was saved with, or the one the rules version reads it by now.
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
