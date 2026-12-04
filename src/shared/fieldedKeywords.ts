import type { VsBuiltUnit } from '../core/vsDataBuild'
import { normalizedName, withoutFactionPrefix } from '../core/name'
import type { LoadedCatalogue } from './catalogueIndex'
import { boughtDetachmentIds } from './rosterDetachments'
import { catalogueWarlordModel } from './vsDataLegality'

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
  const none: ReadonlySet<string> = new Set()
  return ({ entryId, catalogueId }) => {
    const vsUnit = vs?.saved.unit(catalogueId, entryId)
    const record = vsUnit ? vs!.definitions.get('unit', vsUnit)?.data : undefined
    if (!vs || !record?.conditionalKeywords?.length) return none
    const own = new Set(record.keywords.map(keywordKey))
    const conditions = listRead(vs)
    // Each keyword's grants, met or unread (true) and unmet (false).
    const grants = new Map<string, boolean[]>()
    for (const { keywords, when } of record.conditionalKeywords) {
      const holds =
        when.allegiance !== undefined ||
        when.wargear !== undefined ||
        ((when.faction === undefined || when.faction === conditions.faction) &&
          (when.detachment === undefined || conditions.detachments.has(when.detachment)) &&
          (when.warlord === undefined || conditions.warlords.has(when.warlord)))
      for (const keyword of keywords.map(keywordKey).filter((name) => !own.has(name)))
        grants.set(keyword, [...(grants.get(keyword) ?? []), holds])
    }
    return new Set([...grants].flatMap(([keyword, held]) => (held.some(Boolean) ? [] : [keyword])))
  }
}

/** `names` without those `unmet` holds, as `conditionalKeywordsUnmetIn` reads them. */
export const withoutUnmet = (names: string[], unmet: ReadonlySet<string>) =>
  unmet.size ? names.filter((name) => !unmet.has(keywordKey(name))) : names
