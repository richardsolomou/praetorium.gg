import { remember } from '../core/collections'
import type { RosterPick } from '../core/roster'
import type { LoadedCatalogue } from './catalogueIndex'
import { boughtDetachmentIds } from './rosterDetachments'
import { type VsRosterData, vsDataEnhancementOptions, vsRosterDefinitions } from './vsDataLegality'

const filedOptions = new WeakMap<VsRosterData, ReadonlySet<string>>()
const byList = new WeakMap<LoadedCatalogue, Map<string, BoughtEnhancements | null>>()
type BoughtEnhancements = ReturnType<typeof boughtEnhancementsOf>

/**
 * Which Enhancements a list buys, the one authority every build of a pick asks (`buildPick`): on the current rules version
 * only one whose own Detachment is among those the list buys (`boughtDetachmentIds`), so one of a Detachment it holds but
 * doesn't buy, as a Titan army's, or doesn't hold at all, is built without. Null on an earlier rules version, which keeps
 * every Enhancement its catalogue or release builds.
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
  if (!loaded.vs || !data) return null
  const bought = boughtDetachmentIds(loaded, list.catalogueId, list.detachmentIds)
  const allowed = vsDataEnhancementOptions(data, bought)
  const filed = remember(filedOptions, data, () => new Set(Object.keys(data.enhancements).map((key) => key.slice(key.indexOf('/') + 1))))
  return {
    /** A catalogue choice's option: one the frozen maps file as an Enhancement under some Detachment counts only under a bought one. */
    option: (optionId: string) => !filed.has(optionId) || allowed.has(optionId),
    /**
     * A VS Data pick's Enhancement, its Detachment read in the release the Enhancement resolves from, the current one first
     * and then the rules version the pick is stamped with, as `buildPick` builds it, and the list's bought Detachments read
     * as that release's VS Data IDs.
     */
    vs: (pick: Pick<RosterPick, 'vs' | 'rulesVersion'>) => {
      const id = pick.vs?.enhancement
      if (!id) return true
      for (const roster of [data, pick.rulesVersion ? loaded.vsRosterIn?.(pick.rulesVersion) : null]) {
        const record = roster && vsRosterDefinitions(roster).get('enhancement', id)
        if (record) return bought.some((option) => roster.detachments[option] === record.data.detachment)
      }
      return true
    },
  }
}
