import { remember } from '../core/collections'
import type { RosterPick } from '../core/roster'
import type { VsBuiltUnit } from '../core/vsDataBuild'
import { detachmentKeywordsOf } from '../core/vsDataRoster'
import { normalizedName, withoutFactionPrefix } from '../core/name'
import { keywordName } from '../core/text'
import type { LoadedCatalogue } from './catalogueIndex'
import { boughtDetachmentIds } from './rosterDetachments'
import { catalogueWarlordModel, vsRosterDefinitions } from './vsDataLegality'

/** A catalogue category and a VS Data record spell a keyword differently. */
export const keywordKey = (name: string) => withoutFactionPrefix(normalizedName(name))

export type FieldedUnit = { entryId: string; catalogueId: string; vs?: VsBuiltUnit; warlord: boolean }

/**
 * A keyword is dropped only where every grant of it can be read for a catalogue pick and is unmet,
 * so one on the unit's own allegiance or wargear, which such a pick doesn't say, keeps it.
 */
export function conditionalKeywordsUnmetIn(
  loaded: LoadedCatalogue,
  list: { catalogueId: string; detachmentIds: readonly string[] },
  units: readonly (FieldedUnit | undefined)[],
): (unit: { entryId: string; catalogueId: string }) => ReadonlySet<string> {
  const read = conditionalKeywordsIn(loaded, list, units)
  return (unit) => read(unit).unmet
}

/**
 * `met` holds what the list itself meets, by its faction, Detachments and Warlord, which the picker
 * adds as search reads only unconditional keywords (`pickerUnitsFor`); a grant on the unit's
 * allegiance or wargear is neither.
 */
export function conditionalKeywordsIn(
  loaded: LoadedCatalogue,
  list: { catalogueId: string; detachmentIds: readonly string[] },
  units: readonly (FieldedUnit | undefined)[],
  /**
   * For the picker, which reads no list's units: a grant's Warlord clause may be met, though its
   * others must be.
   */
  { warlordUnread = false }: { warlordUnread?: boolean } = {},
): (unit: { entryId: string; catalogueId: string }) => { met: readonly string[]; unmet: ReadonlySet<string> } {
  const vs = loaded.vs
  let read: { faction?: string; detachments: ReadonlySet<string>; warlords: ReadonlySet<string> } | undefined
  const listRead = (current: NonNullable<typeof vs>) =>
    (read ??= {
      faction: current.saved.faction(list.catalogueId),
      // Only the Detachments the list buys give anything, as a stale list may store one its book
      // doesn't offer.
      detachments: new Set(
        boughtDetachmentIds(loaded, list.catalogueId, list.detachmentIds).flatMap((id) => current.saved.detachment(id) ?? []),
      ),
      // A VS pick's named model, a catalogue pick's as the list's check reads it.
      warlords: new Set(
        units.flatMap((unit) => {
          if (!unit) return []
          if (unit.vs) return unit.vs.unit.warlord ? [unit.vs.unit.warlord] : []
          const held = unit.warlord ? current.saved.unit(unit.catalogueId, unit.entryId) : undefined
          const model = held && catalogueWarlordModel(current.definitions, held)
          return model ? [model] : []
        }),
      ),
    })
  const none = { met: [], unmet: new Set<string>() }
  return ({ entryId, catalogueId }) => {
    const vsUnit = vs?.saved.unit(catalogueId, entryId)
    const record = vsUnit ? vs!.definitions.get('unit', vsUnit)?.data : undefined
    if (!vs || !record?.conditionalKeywords?.length) return none
    const own = new Set(record.keywords.map(keywordKey))
    const conditions = listRead(vs)
    const grants = new Map<string, { name: string; held: boolean; met: boolean }>()
    for (const { keywords, when } of record.conditionalKeywords) {
      // A grant on the unit's own allegiance or wargear is a choice made for the unit, which the
      // list doesn't say.
      const unread = when.allegiance !== undefined || when.wargear !== undefined
      const met =
        !unread &&
        (when.faction === undefined || when.faction === conditions.faction) &&
        (when.detachment === undefined || conditions.detachments.has(when.detachment)) &&
        (when.warlord === undefined || warlordUnread || conditions.warlords.has(when.warlord))
      for (const name of keywords.filter((keyword) => !own.has(keywordKey(keyword)))) {
        const grant = grants.get(keywordKey(name))
        grants.set(keywordKey(name), {
          name: grant?.name ?? name,
          held: Boolean(grant?.held) || unread || met,
          met: Boolean(grant?.met) || met,
        })
      }
    }
    const all = [...grants]
    return {
      met: all.flatMap(([, grant]) => (grant.met ? [grant.name] : [])),
      unmet: new Set(all.flatMap(([keyword, grant]) => (grant.held ? [] : [keyword]))),
    }
  }
}

/**
 * Read from the Detachments' VS Data records, as Abhuman Auxiliaries makes Ratlings ABHUMAN;
 * `names` itself where the rules version holds no VS Data for them.
 */
export function detachmentKeywordsIn(
  loaded: LoadedCatalogue,
  list: { catalogueId: string; detachmentIds: readonly string[] },
): (names: string[]) => string[] {
  const data = loaded.vsRoster
  const detachments = data
    ? boughtDetachmentIds(loaded, list.catalogueId, list.detachmentIds).flatMap((id) => data.detachments[id] ?? [])
    : []
  if (!data || !detachments.length) return (names) => names
  const definitions = vsRosterDefinitions(data)
  return (names) => withKeywords(names, detachmentKeywordsOf(definitions, detachments, names.map(withoutFactionPrefix)).map(keywordName))
}

/** Compared in any case or faction prefix; `names` itself where none is new. */
export function withKeywords(names: string[], added: readonly string[]): string[] {
  const held = new Set(names.map(keywordKey))
  const given = added.filter((name) => !held.has(keywordKey(name)))
  return given.length ? [...names, ...given] : names
}

export const withoutUnmet = (names: string[], unmet: ReadonlySet<string>) =>
  unmet.size ? names.filter((name) => !unmet.has(keywordKey(name))) : names

const unmetByProjection = new WeakMap<object, ReturnType<typeof conditionalKeywordsUnmetIn>>()

/** Read once per projection of the list (`rosterDatasheetSelections`). */
export function unmetKeywordsAt(
  loaded: LoadedCatalogue,
  data: { catalogueId: string; detachmentIds: readonly string[]; picks: readonly RosterPick[] },
  context: { unitSelections: readonly { pickIndex: number; vs?: VsBuiltUnit; warlord?: true }[] },
  pickIndex: number,
): ReadonlySet<string> {
  const unmetIn = remember(unmetByProjection, context.unitSelections, () =>
    conditionalKeywordsUnmetIn(
      loaded,
      data,
      data.picks.map((pick, index) => {
        const unit = context.unitSelections.find((candidate) => candidate.pickIndex === index)
        return (
          unit && { entryId: pick.entryId, catalogueId: pick.catalogueId ?? data.catalogueId, vs: unit.vs, warlord: Boolean(unit.warlord) }
        )
      }),
    ),
  )
  const pick = data.picks[pickIndex]
  return pick ? unmetIn({ entryId: pick.entryId, catalogueId: pick.catalogueId ?? data.catalogueId }) : new Set()
}

export function fieldedSheet<Sheet extends { keywords: string[]; modelKeywords?: { models: string[]; keywords: string[] }[] }>(
  sheet: Sheet,
  unmet: ReadonlySet<string>,
  given: (names: string[]) => string[] = (names) => names,
): Sheet {
  const keywords = given(withoutUnmet(sheet.keywords, unmet))
  if (!unmet.size && keywords === sheet.keywords) return sheet
  const modelKeywords = sheet.modelKeywords
    ?.map((entry) => ({ ...entry, keywords: withoutUnmet(entry.keywords, unmet) }))
    .filter((entry) => entry.keywords.length)
  return { ...sheet, keywords, ...(modelKeywords ? { modelKeywords } : {}) }
}
