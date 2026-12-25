import { remember } from '../core/collections'
import type { RosterPick } from '../core/roster'
import type { LoadedCatalogue } from './catalogueIndex'
import { boughtDetachmentIds } from './rosterDetachments'
import { type VsRosterData, vsDataEnhancementOptions, vsRosterDefinitions } from './vsDataLegality'

const filedOptions = new WeakMap<VsRosterData, ReadonlySet<string>>()
const byList = new WeakMap<LoadedCatalogue, Map<string, BoughtEnhancements | null>>()
export type BoughtEnhancements = NonNullable<ReturnType<typeof boughtEnhancementsOf>>

/**
 * The one authority every build of a pick asks (`buildPick`): only an Enhancement whose own
 * Detachment the list buys is built or offered, and null, where the rules version holds no VS Data
 * roster, keeps every one its catalogue builds.
 */
export function boughtEnhancements(loaded: LoadedCatalogue, list: { catalogueId: string; detachmentIds: readonly string[] }) {
  // Asked for every pick a list builds, so read once per list's book and Detachments.
  const lists = remember(byList, loaded, () => new Map<string, BoughtEnhancements | null>())
  const key = JSON.stringify([list.catalogueId, list.detachmentIds])
  if (!lists.has(key)) lists.set(key, boughtEnhancementsOf(loaded, list))
  return lists.get(key)!
}

function boughtEnhancementsOf(loaded: LoadedCatalogue, list: { catalogueId: string; detachmentIds: readonly string[] }) {
  const data = loaded.vsRoster
  if (!data) return null
  const bought = boughtDetachmentIds(loaded, list.catalogueId, list.detachmentIds)
  const allowedIn = new Map<VsRosterData, ReadonlySet<string>>()
  return {
    /**
     * A catalogue option its release's frozen maps file under some Detachment counts only under a
     * bought one there.
     */
    option: (release: VsRosterData, optionId: string) => {
      const filed = remember(
        filedOptions,
        release,
        () => new Set(Object.keys(release.enhancements).map((key) => key.slice(key.indexOf('/') + 1))),
      )
      if (!allowedIn.has(release)) allowedIn.set(release, vsDataEnhancementOptions(release, bought))
      return !filed.has(optionId) || allowedIn.get(release)!.has(optionId)
    },
    /**
     * `release` is the roster data of the release that builds the pick, whose VS Data IDs the
     * bought Detachments are read as.
     */
    vs: (release: VsRosterData, enhancement: string) => {
      const record = vsRosterDefinitions(release).get('enhancement', enhancement)
      return !record || bought.some((option) => release.detachments[option] === record.data.detachment)
    },
  }
}

/** A spread's count of none selects nothing, so it is kept, as reading a saved pick does. */
export function withBoughtChoices(bought: BoughtEnhancements | null, release: VsRosterData | undefined, pick: RosterPick): RosterPick {
  if (!bought || !release || (!pick.choices && !pick.spreads)) return pick
  const kept = (option: string, count = 1) => count === 0 || bought.option(release, option)
  const choices = pick.choices && Object.entries(pick.choices).filter(([, option]) => option === '' || kept(option))
  const spreads =
    pick.spreads &&
    Object.entries(pick.spreads).flatMap(([group, options]) => {
      const held = Object.entries(options).filter(([option, count]) => kept(option, count))
      return held.length ? [[group, Object.fromEntries(held)] as const] : []
    })
  const dropped =
    (choices && choices.length !== Object.keys(pick.choices!).length) ||
    (pick.spreads && Object.values(pick.spreads).some((options) => Object.entries(options).some(([option, count]) => !kept(option, count))))
  if (!dropped) return pick
  return {
    ...pick,
    ...(choices ? { choices: Object.fromEntries(choices) } : {}),
    ...(spreads ? { spreads: Object.fromEntries(spreads) } : {}),
  }
}

/** In the records' names, or null where they name neither it nor its Detachment. */
export function unboughtEnhancementNeeds(release: VsRosterData, item: { enhancement: string } | { option: string }): string | null {
  const definitions = vsRosterDefinitions(release)
  const needs = (name: string | undefined, detachments: readonly (string | undefined)[]) => {
    const named = [...new Set(detachments.flatMap((detachment) => detachment ?? []))]
    return name && named.length ? `${name} needs the ${named.join(' or ')} Detachment` : null
  }
  if ('enhancement' in item) {
    const record = definitions.get('enhancement', item.enhancement)
    return record ? needs(record.name, [definitions.get('detachment', record.data.detachment)?.name]) : null
  }
  const filings = Object.entries(release.enhancements).filter(([key]) => key.slice(key.indexOf('/') + 1) === item.option)
  return needs(
    filings.map(([, id]) => (id ? definitions.get('enhancement', id)?.name : undefined)).find(Boolean),
    filings.map(([key]) => definitions.get('detachment', key.slice(0, key.indexOf('/')))?.name),
  )
}
