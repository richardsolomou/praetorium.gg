import type { Datasheet } from '../contracts/catalogue'
import { remember } from '../core/collections'
import { reminderKey } from '../core/reminders'
import type { LoadedCatalogue } from './catalogueIndex'
import type { BsdataRecords } from './vsData'

/**
 * The kinds BSData printed a unit's own ability under, whichever VS Data prints it under: a
 * Detachment's Upgrade showed as wargear.
 */
const PROFILE_KINDS = ['datasheet', 'rule', 'wargear', 'upgrade'] as const

const profilesByRecord = new WeakMap<BsdataRecords['byId'], ReadonlyMap<string, readonly string[]>>()
const aliasedProfiles = (byId: BsdataRecords['byId']) =>
  remember(profilesByRecord, byId, () => {
    const profiles = new Map<string, string[]>()
    for (const [profile, record] of Object.entries(byId)) profiles.set(record, [...(profiles.get(record) ?? []), profile])
    return profiles
  })

const rowsBySheet = new WeakMap<BsdataRecords['bySheet'], ReadonlyMap<string, readonly (readonly [string, string])[]>>()
const frozenRows = (bySheet: BsdataRecords['bySheet']) =>
  remember(rowsBySheet, bySheet, () => {
    const rows = new Map<string, (readonly [string, string])[]>()
    for (const [key, record] of Object.entries(bySheet)) {
      const at = key.lastIndexOf('/')
      if (record) rows.set(key.slice(0, at), [...(rows.get(key.slice(0, at)) ?? []), [key.slice(at + 1), record]])
    }
    return rows
  })

/**
 * Whichever unit's or kind's it is: `damaged` for a unit's own record and the core ability alike.
 */
const ruleOf = (record: string) => record.slice(Math.max(record.lastIndexOf('.'), record.indexOf(':')) + 1)

/**
 * Adds the alert keys a pick's abilities had while datasheets came from BSData (`mergedKeys`), so a
 * saved alert still shows and fires without being rewritten: by BSData profile ID, a datasheet's
 * own row deciding over an alias, or for a core or army rule by name under either kind, unless a
 * rule the sheet prints holds that key itself.
 */
export function withSavedAlertKeys<Sheet extends Pick<Datasheet, 'abilities'>>(
  loaded: LoadedCatalogue,
  entryId: string,
  sheet: Sheet,
): Sheet {
  const records = loaded.vsRoster?.abilities?.records
  if (!records) return sheet
  const rows = frozenRows(records.bySheet).get(entryId) ?? []
  const aliased = aliasedProfiles(records.byId)
  const own = new Set(sheet.abilities.map((ability) => reminderKey(ability)))
  // A datasheet several books share, as a Library Titan, is aliased as the unit it stands for
  // outside this one.
  const unit = loaded.vsRoster?.units[entryId]
  const profilesOf = (id: string) => {
    const record = `ability:${id}`
    const names = new Set([record, ...(unit ? [`ability:${unit}.${ruleOf(record)}`] : [])])
    return [
      ...[...names].flatMap((name) => aliased.get(name) ?? []).filter((profile) => records.bySheet[`${entryId}/${profile}`] === undefined),
      ...rows.flatMap(([profile, held]) => (ruleOf(held) === ruleOf(record) ? [profile] : [])),
    ]
  }
  const abilities = sheet.abilities.map((ability) => {
    const { kind, name, vsDataId } = ability
    const keys = [
      ...(vsDataId && kind !== 'faction' ? profilesOf(vsDataId).flatMap((id) => PROFILE_KINDS.map((printed) => `${printed}:${id}`)) : []),
      ...(kind === 'core' ? [reminderKey({ kind: 'faction', name })] : []),
      ...(kind === 'faction' ? [reminderKey({ kind: 'core', name })] : []),
      ...(kind === 'datasheet' && /^damaged\b/i.test(name)
        ? [reminderKey({ kind: 'core', name: `Damaged ${/(\d+) wounds/i.exec(name)?.[1] ?? ''}` })]
        : []),
    ].filter((key) => !own.has(key))
    return keys.length ? { ...ability, mergedKeys: [...new Set([...(ability.mergedKeys ?? []), ...keys])] } : ability
  })
  return { ...sheet, abilities }
}

const optionsByEnhancement = new WeakMap<Readonly<Record<string, string>>, ReadonlyMap<string, readonly string[]>>()
/**
 * The option IDs a saved alert may key a VS Data Enhancement or Upgrade by, from the frozen
 * `<Detachment>/<option>` map.
 */
export const savedEnhancementIds = (loaded: LoadedCatalogue, enhancement: string): readonly string[] => {
  const frozen = loaded.vsRoster?.enhancements
  if (!frozen) return []
  const options = remember(optionsByEnhancement, frozen, () => {
    const found = new Map<string, string[]>()
    for (const [key, id] of Object.entries(frozen)) found.set(id, [...(found.get(id) ?? []), key.slice(key.indexOf('/') + 1)])
    return found
  })
  return options.get(enhancement) ?? []
}
