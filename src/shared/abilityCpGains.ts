import { CP_GAINS_MAX, type FrozenCpGain } from '../core/abilityCp'
import { ROSTER_NAME_MAX_LENGTH } from '../core/battleFormat'
import { fieldedPicks, type Roster } from '../core/battle'
import { remember } from '../core/collections'
import { reminderKey } from '../core/reminders'
import type { VsRecordFacts } from '../core/textFacts'
import { currentRosterIds } from '../core/retiredCatalogueIds'
import type { RosterPick } from '../core/roster'
import { vsHeldAbilities } from '../core/vsDataRoster'
import { datasheetAbilitiesIn } from './catalogue'
import type { LoadedCatalogue } from './catalogueIndex'
import { rosterDatasheetContext, rosterDatasheetSelections } from './rosterDatasheetContext'
import { vsDataRecordOfBsdata } from './vsData'
import { vsDefinitionsOf } from './vsDataBuild'

type GainRoster = { catalogueId: string; detachmentIds: readonly string[]; picks: readonly RosterPick[] }

/** What one pick freezes of the CP its abilities gain, and the alert keys of the army rules among them only a Warlord gains by. */
export type PickCpGains = { gains: FrozenCpGain[]; warlordArmyRules: string[]; warlord: boolean }

/**
 * Each pick's typed CP gains, by its place in the list: the `cpGain` of every VS Data record a pick holds. A pick holds a
 * record when its datasheet, as the list fields it, shows a rule or profile VS Data aliases to that record, or shows an
 * ability by its VS Data ID; a pick only VS Data defines holds the abilities VS Data's links give it (`vsHeldAbilities`).
 * Words never decide it, and a pick no typed link proves holds nothing. Each record freezes once a pick.
 */
export const pickCpGains = (loaded: LoadedCatalogue, roster: GainRoster): Map<number, PickCpGains> => readCpGains(loaded, roster).found

const typed = new WeakMap<VsRecordFacts, boolean>()
const typesCpGains = (facts: VsRecordFacts) => remember(typed, facts, () => Object.values(facts).some((held) => held.cpGain !== undefined))

/** Each pick's gains (`pickCpGains`), with the picks that build, in the order a list's frozen units follow them. */
function readCpGains(loaded: LoadedCatalogue, roster: GainRoster) {
  const facts = loaded.vsRoster?.facts
  const links = loaded.vsRoster?.abilities
  const found = new Map<number, PickCpGains>()
  // A rules version none of whose records gains CP, as every one before VS Data typed `cpGain`, has nothing to walk.
  if (!facts || !links || !typesCpGains(facts)) return { found, placed: [] }
  const data = { catalogueId: roster.catalogueId, detachmentIds: [...roster.detachmentIds], picks: [...roster.picks] }
  const prepared = rosterDatasheetSelections(loaded, data)
  const definitions = vsDefinitionsOf(loaded)
  for (const unit of prepared.unitSelections) {
    const pick = data.picks[unit.pickIndex]
    if (!pick) continue
    const held: { record: string; name: string; kind?: string }[] = []
    if (unit.selectionIndex === undefined) {
      for (const id of unit.vs && definitions ? vsHeldAbilities(definitions, unit.vs.unit) : [])
        held.push({ record: `ability:${id}`, name: links.names[id] ?? id })
    } else {
      const context = rosterDatasheetContext(loaded, { ...data, pickIndex: unit.pickIndex }, prepared)
      const sheet = context && datasheetAbilitiesIn(loaded, pick.catalogueId ?? data.catalogueId, pick.entryId, context)
      for (const ability of sheet ? [...sheet.abilities, ...(sheet.enhancements ?? [])] : []) {
        const record = ability.vsDataId ? `ability:${ability.vsDataId}` : vsDataRecordOfBsdata(links.records, ability.id, pick.entryId)
        if (record) held.push({ record, name: ability.name, kind: ability.kind })
      }
      // A VS pick's Enhancement is its own typed selection, whether or not the catalogue prints a profile for it.
      const enhancement = unit.vs?.unit.enhancement
      if (enhancement) held.push({ record: `ability:${enhancement}`, name: links.names[enhancement] ?? enhancement })
    }
    const seen = new Set<string>()
    const gains: FrozenCpGain[] = []
    const warlordArmyRules: string[] = []
    for (const { record, name, kind } of held) {
      const gain = facts[record]?.cpGain
      if (!gain || seen.has(record)) continue
      seen.add(record)
      gains.push({ ability: name.slice(0, ROSTER_NAME_MAX_LENGTH), ...gain })
      if (gain.condition === 'warlord' && kind === 'faction') warlordArmyRules.push(reminderKey({ kind, name }))
    }
    if (gains.length) found.set(unit.pickIndex, { gains: gains.slice(0, CP_GAINS_MAX), warlordArmyRules, warlord: unit.warlord === true })
  }
  return { found, placed: prepared.unitSelections }
}

/**
 * A fielded list with each unit's typed CP gains frozen into it (`cpGains`), which the fold adds as the battle reaches their
 * moments; whatever a sender put there is dropped. It reads the picks the fold plays (`fieldedPicks`), and freezes nothing
 * where they no longer build into the units the list froze, one for one.
 */
export function withFrozenCpGains<T extends Roster>(roster: T, loaded: LoadedCatalogue): T {
  const built = roster.built
  if (!built) return roster
  const units = built.units.map(({ cpGains: _sent, ...unit }) => unit)
  const unfrozen = { ...roster, built: { ...built, units } }
  const picks = fieldedPicks(built)
  if (!picks?.length) return unfrozen
  try {
    const current = currentRosterIds({ catalogueId: built.catalogueId, detachmentIds: built.detachmentIds ?? [], picks })
    const list = { catalogueId: current.catalogueId, detachmentIds: current.detachmentIds, picks: current.picks ?? [] }
    const { found: gains, placed } = readCpGains(loaded, list)
    // A unit froze under the ID its pick was saved with, or the one the rules version reads it by now.
    const fieldsAs = (at: number, entryId: string | undefined) => entryId === picks[at]?.entryId || entryId === list.picks[at]?.entryId
    if (!gains.size) return unfrozen
    if (placed.length !== units.length || placed.some((unit, at) => !fieldsAs(unit.pickIndex, units[at]!.entryId))) return unfrozen
    return {
      ...roster,
      built: {
        ...built,
        units: units.map((unit, at) => {
          const held = gains.get(placed[at]!.pickIndex)?.gains
          return held ? { ...unit, cpGains: held.map((gain) => ({ ...gain, timing: { ...gain.timing } })) } : unit
        }),
      },
    }
  } catch (error) {
    console.error({ event: 'cp_gain_freeze_failed', catalogueId: built.catalogueId, error })
    return unfrozen
  }
}
