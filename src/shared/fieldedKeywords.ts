import { remember } from '../core/collections'
import type { RosterPick } from '../core/roster'
import type { VsBuiltUnit } from '../core/vsDataBuild'
import { detachmentKeywordsOf } from '../core/vsDataRoster'
import { normalizedName, withoutFactionPrefix } from '../core/name'
import { routeSlug } from '../core/slug'
import { keywordName } from '../core/text'
import type { LoadedCatalogue } from './catalogueIndex'
import { boughtDetachmentIds } from './rosterDetachments'
import { catalogueWarlordModel, vsRosterDefinitions } from './vsDataLegality'

/** A keyword as a catalogue category and a VS Data record both spell it, for comparing the two. */
export const keywordKey = (name: string) => withoutFactionPrefix(normalizedName(name))

/** A unit of a list as the conditions on its keywords read it, at its place in the list. */
export type FieldedUnit = { entryId: string; catalogueId: string; vs?: VsBuiltUnit; warlord: boolean }

/**
 * The keywords a catalogue pick's VS Data unit grants only under conditions this list doesn't meet
 * (`conditionalKeywords`), which the catalogue holds whatever the list, as Tempestus Scions' BATTLELINE outside Bridgehead
 * Strike. A keyword is dropped only where every grant of it is one a catalogue pick can be read for (the list's faction,
 * the Detachments it buys, the model holding its Warlord) and unmet: Troupe are BATTLELINE in either of two Detachments.
 * A grant on the unit's own allegiance or wargear, which a catalogue pick doesn't say, keeps its keyword. Read only in the
 * current rules version, and only when first asked.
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
 * A pick's conditional keywords in this list: `unmet` by `keywordKey`, as `conditionalKeywordsUnmetIn` reads them, and
 * `met` each the list itself meets a grant of, by its faction, the Detachments it buys and its Warlord, as its VS Data
 * record spells it, as Prosecutors' BATTLELINE in a list buying Null Maiden Vigil. A grant on the unit's allegiance or
 * wargear is neither, as the list can't say whether the unit takes it. What search reads of a unit only VS Data defines
 * holds its unconditional keywords alone, so the picker adds those met (`pickerUnitsFor`).
 */
export function conditionalKeywordsIn(
  loaded: LoadedCatalogue,
  list: { catalogueId: string; detachmentIds: readonly string[] },
  units: readonly (FieldedUnit | undefined)[],
  /** Read no list's units, as the picker doesn't: a grant's Warlord clause may then be met, though its others must be. */
  { warlordUnread = false }: { warlordUnread?: boolean } = {},
): (unit: { entryId: string; catalogueId: string }) => { met: readonly string[]; unmet: ReadonlySet<string> } {
  const vs = loaded.vs
  let read: { faction?: string; detachments: ReadonlySet<string>; warlords: ReadonlySet<string> } | undefined
  const listRead = (current: NonNullable<typeof vs>) =>
    (read ??= {
      faction: current.saved.faction(list.catalogueId),
      // Only the Detachments the list buys give anything, as a stale list may store one its book doesn't offer.
      detachments: new Set(
        boughtDetachmentIds(loaded, list.catalogueId, list.detachmentIds).flatMap((id) => current.saved.detachment(id) ?? []),
      ),
      // The model holding the Warlord: a VS pick's named one, a catalogue pick's as the list's check reads it.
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
    // Each keyword's name, whether a grant of it is met or unread, and whether the list itself meets one.
    const grants = new Map<string, { name: string; held: boolean; met: boolean }>()
    for (const { keywords, when } of record.conditionalKeywords) {
      // A grant on the unit's own allegiance or wargear is a choice made for the unit, which the list doesn't say.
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
 * `names` with the keywords the Detachments a list buys give a unit holding them, read from their rules' VS Data records by
 * ID as a VS pick's are (`detachmentKeywordsOf`), as Abhuman Auxiliaries makes Ratlings ABHUMAN: a catalogue pick, or a
 * datasheet the picker offers, then holds them whether or not the catalogue's walk of the Detachment gives them, and one it
 * gives too is held once. `names` as they are where the rules version holds no VS Data for the list's Detachments.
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

/** `names` with each of `added` they don't already hold, in any case or faction prefix; `names` itself where none is new. */
export function withKeywords(names: string[], added: readonly string[]): string[] {
  const held = new Set(names.map(keywordKey))
  const given = added.filter((name) => !held.has(keywordKey(name)))
  return given.length ? [...names, ...given] : names
}

/**
 * A VS pick's keywords, with the catalogue's keyword naming its own datasheet where VS Data gives none, as rules and
 * attachments still name units by it until VS Data settles whether the app prints them.
 */
export function vsKeywordsWithName(unit: { name: string }, vs: string[] | null, catalogue: string[]) {
  if (!vs) return catalogue
  const named = catalogue.filter((keyword) => routeSlug(keyword) === routeSlug(unit.name))
  return [...vs, ...named.filter((keyword) => !vs.some((held) => routeSlug(held) === routeSlug(keyword)))]
}

/** `names` without those `unmet` holds, as `conditionalKeywordsUnmetIn` reads them. */
export const withoutUnmet = (names: string[], unmet: ReadonlySet<string>) =>
  unmet.size ? names.filter((name) => !unmet.has(keywordKey(name))) : names

const unmetByProjection = new WeakMap<object, ReturnType<typeof conditionalKeywordsUnmetIn>>()

/**
 * The keywords the pick at `pickIndex` holds by its catalogue tree that its VS Data unit grants only under conditions the
 * list doesn't meet, read once per projection of the list (`rosterDatasheetSelections`), as the simulator, the builder's
 * sheet and the print pack read them.
 */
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

/**
 * A catalogue pick's sheet as its list fields it: without the keywords its list doesn't meet the grants of, model keywords
 * included, and with those the list's Detachments give the unit (`detachmentKeywordsIn`).
 */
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
