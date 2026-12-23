import { fieldsLoadout, loadoutFilterActive } from '../core/fieldedUnits'
import { listedEntriesOf } from '../core/listedUnits'
import type { z } from 'zod'
import { byId } from '../core/collections'
import { facetMatches } from '../core/listFilter'
import { matchesPlayedArmy } from '../core/playedArmies'
import { fieldsUnits, matchesRosterAssessment, ROSTER_DISCOVERY_PAGE_SIZE, spendsItsPoints } from '../core/rosterDiscovery'
import type { RosterPick } from '../core/roster'
import { againstFamilies, inDiscoveryScope, namedArmyIds } from '../core/rosterDiscoveryScope'
import { discoverListKey, ROSTER_ACTIVITY_BATCH_SIZE, type DiscoverList, type trendingPageSchema } from '../core/rosterTrending'
import { matchesSearch } from '../core/text'
import { app } from './app'
import { listedFactions, listFactionsFor } from './listFactions'
import { saveRosterEngagement, signRosterActivityKey } from './rosterEngagement'
import { cachedRosterAssessmentsFor } from './rosterPrices'
import { reportServerFailure } from './serverTelemetry'
import { rosterPricesFor } from './storedRosterPrices'
import { tournamentDiscoveryPage } from './tournamentDiscoveryPage'

type RosterComposition = { catalogueId: string; picks: readonly RosterPick[] }

function sameComposition(saved: RosterComposition, catalogueId: string, picks: readonly RosterPick[]) {
  if (saved.catalogueId !== catalogueId || saved.picks.length !== picks.length) return false
  const units = (roster: readonly RosterPick[]) => roster.map(({ entryId }) => entryId).sort()
  const original = units(picks)
  return units(saved.picks).every((id, index) => id === original[index])
}

export async function recordRosterEngagement(list: DiscoverList, reader: string, action: 'open' | 'keep', saved?: RosterComposition) {
  try {
    const instance = app()
    if (list.source === 'community') {
      const found = await instance.service.rosterService.discoverRoster(list.id, reader)
      if (!found || (saved && !sameComposition(saved, found.priceable.catalogueId, found.priceable.picks))) return
    } else if (list.source === 'played') {
      if (!(await instance.service.battleFeedService.playedArmy(list.id, list.playerId, { viewerId: reader }))) return
    } else if (saved) {
      const found = await instance.winningLists.list(list.id)
      if (!found || !sameComposition(saved, found.list.catalogueId, found.units)) return
    } else if (!instance.winningLists.lists().lists?.some(({ id }) => id === list.id)) {
      return
    }
    await saveRosterEngagement(list, reader, action === 'keep')
  } catch (error) {
    reportServerFailure({ event: 'roster_engagement_failed', error })
  }
}

export async function trendingRosters({ before, ...filters }: z.output<typeof trendingPageSchema>, viewerId: string | null) {
  const instance = app()
  const factions = (await instance.factionIndexFor())?.factions ?? []
  const indexed = await listedFactions(factions)
  const { community, played, tournament } = filters
  const tournamentLists = byId(tournament ? (instance.winningLists.lists().lists ?? []) : [])
  const named = community?.q ? namedArmyIds(community.q, factions) : null
  const owners = community?.q ? await instance.service.rosterService.ownerIdsNamed(community.q, viewerId) : []
  const battleFactions = played ? byId(await instance.battleFactionsFor()) : undefined
  const playedFilter = played?.against ? { ...played, against: againstFamilies(played.against, factions) } : played
  const now = Date.now()
  const read = async (target: DiscoverList) => {
    switch (target.source) {
      case 'community': {
        if (!community) return null
        const found = await instance.service.rosterService.discoverRoster(target.id, viewerId)
        if (!found) return null
        const { summary: roster, owner, priceable } = found
        if (
          !inDiscoveryScope(roster, community, indexed) ||
          !facetMatches(community.size, [String(roster.limit)]) ||
          !facetMatches(community.disposition, roster.disposition ? [roster.disposition] : []) ||
          !fieldsUnits(
            community.unit,
            priceable.picks.map((pick) => pick.entryId),
            listedEntriesOf(indexed, roster),
          ) ||
          (community.q &&
            !matchesSearch(roster.name, community.q) &&
            !owners.includes(owner.id) &&
            !named?.namedCatalogueIds?.includes(roster.catalogueId) &&
            !roster.detachmentIds.some((id) => named?.namedDetachmentIds?.includes(id)))
        )
          return null
        // A loadout filter reads each unit's loadout, which only pricing gives.
        const loadouts = loadoutFilterActive(community)
        const { points, problem, assessment } = (
          await rosterPricesFor([{ ...priceable, userId: owner.id }], viewerId, (_roster, stored) => loadouts || !stored)
        )[0]!
        return spendsItsPoints(points, roster) &&
          matchesRosterAssessment(community, { points, problem }) &&
          (!loadouts || fieldsLoadout(community, assessment!.fielded, listedEntriesOf(indexed, roster)))
          ? { source: 'community' as const, entry: { roster, owner, points, problem } }
          : null
      }
      case 'played': {
        if (!playedFilter) return null
        const found = await instance.service.battleFeedService.playedArmy(target.id, target.playerId, {
          viewerId,
          factions: battleFactions,
        })
        if (
          !found ||
          !inDiscoveryScope(found.copied, playedFilter, indexed) ||
          !fieldsUnits(
            playedFilter.unit,
            found.copy.picks.map((pick) => pick.entryId),
            listedEntriesOf(indexed, found.copied),
          )
        )
          return null
        const factionOf = await listFactionsFor(indexed, [found.catalogueId, found.copied.catalogueId])
        if (
          !matchesPlayedArmy(found, playedFilter, now, (factionOf(found.catalogueId) ?? factionOf(found.copied.catalogueId))?.displayName)
        )
          return null
        const { points, verdict, fielded } = (
          await cachedRosterAssessmentsFor([
            {
              ...found,
              ...found.copy,
              id: `${found.battle}:${found.player.id}`,
              updatedAt: found.playedAt,
              optionalRules: [],
              borrowedDetachmentId: null,
            },
          ])
        )[0]!
        const problem = verdict.problem
        const { copied, copy: _copy, ...army } = found
        return matchesRosterAssessment(playedFilter, { points, problem }) &&
          fieldsLoadout(playedFilter, fielded, listedEntriesOf(indexed, copied))
          ? { source: 'played' as const, army: { ...army, points, problem } }
          : null
      }
      case 'tournament': {
        const list = tournamentLists.get(target.id)
        return tournament && list && tournamentDiscoveryPage([list], indexed, { ...tournament, before: null }).lists.length
          ? { source: 'tournament' as const, list }
          : null
      }
    }
  }
  const ranked = await instance.repository.rankedRosterActivity(before)
  const rows = []
  for (let index = 0; index < ranked.length; index += 8) {
    const batch = ranked.slice(index, index + 8)
    const found = await Promise.all(batch.map(({ list }) => read(list)))
    for (const [at, row] of found.entries()) {
      const { cursor, engagement, list } = batch[at]!
      if (row)
        rows.push({
          ...row,
          key: discoverListKey(list),
          at: cursor.at,
          activity: { key: signRosterActivityKey(cursor.key), counts: engagement },
        })
      if (rows.length === ROSTER_DISCOVERY_PAGE_SIZE)
        return { rows, nextCursor: index + at + 1 < ranked.length || ranked.length === ROSTER_ACTIVITY_BATCH_SIZE ? cursor : null }
    }
  }
  return { rows, nextCursor: ranked.length === ROSTER_ACTIVITY_BATCH_SIZE ? ranked.at(-1)!.cursor : null }
}
