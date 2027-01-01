import type { QueryClient } from '@tanstack/react-query'
import { notFound } from '@tanstack/react-router'
import { rosterExposure, rosterPreview } from '../../linkPreview'
import {
  battleQuery,
  combatPatrolQuery,
  factionQuery,
  sealedEventRosterQuery,
  outdatedSealedEventEntriesQuery,
  setupPriceQuery,
  rosterAccessQuery,
  rosterBootstrapQuery,
  rosterChangesQuery,
} from '../../queries'
import { fieldedRoster } from './fieldedRoster'
import type { Roster } from '../../../core/battle'
import type { RosterPick } from '../../../core/roster'
import { patrolIdOf } from '../../../core/combatPatrol'
import { normalisePicks } from './rosterPicks'
import { peekGuestDraft } from './guestDraft'
import { preparePickerUnits } from '../../functions'

/**
 * What a battle's or sealed event's list is headed with and, for a Combat Patrol, drawn from. A device can hold both already,
 * so a page sent without them differs from its first render there, and React throws the page away.
 */
async function loadSnapshotReferences(queryClient: QueryClient, { built, frozenRules }: Pick<Roster, 'built' | 'frozenRules'>) {
  if (!built || frozenRules) return
  const patrolId = patrolIdOf(built)
  await Promise.allSettled([
    queryClient.query({ ...factionQuery(built.catalogueId), staleTime: 'static' }),
    ...(patrolId ? [queryClient.query({ ...combatPatrolQuery(built.catalogueId, patrolId), staleTime: 'static' })] : []),
  ])
}

export async function loadRoster(
  queryClient: QueryClient,
  id: string,
  deps: { battle?: string; sealedEvent?: string; event?: string },
  preload = false,
) {
  if (deps.sealedEvent) {
    const roster = await queryClient.query({ ...sealedEventRosterQuery(deps.sealedEvent, deps.event, id), staleTime: Infinity })
    if (!roster) throw notFound()
    await loadSnapshotReferences(queryClient, roster)
    return { editable: false, snapshot: true, sealedEvent: true }
  }
  if (deps.battle) {
    const screen = await queryClient.query({ ...battleQuery(deps.battle), staleTime: 'static' })
    if (!screen || screen.kind === 'unavailable') throw notFound()
    const roster = fieldedRoster(screen.view, id)
    if (!roster) throw notFound()
    await loadSnapshotReferences(queryClient, roster)
    return { editable: false, snapshot: true }
  }
  // A visitor's list lives in this browser under the id an account will save it with.
  if (!import.meta.env.SSR && peekGuestDraft()?.id === id) return { editable: false, snapshot: false, guestDraft: true }
  const bootstrapOptions = rosterBootstrapQuery(id)
  // A cached refusal is asked again: access can arrive since, through a loan or a visibility change.
  const cachedBootstrap = queryClient.getQueryData(bootstrapOptions.queryKey) ?? undefined
  const cachedUpdatedAt = cachedBootstrap === undefined ? undefined : queryClient.getQueryState(bootstrapOptions.queryKey)?.dataUpdatedAt
  const bootstrap = cachedBootstrap ?? (await queryClient.query({ ...bootstrapOptions, staleTime: 0 }))
  const seedBootstrap = (value: NonNullable<typeof bootstrap>, updatedAt: number) => {
    const current = queryClient.getQueryData(rosterAccessQuery(id).queryKey)
    if (current && current.roster.updatedAt > value.roster.updatedAt) return
    const seed = (key: readonly unknown[], data: unknown) => {
      if ((queryClient.getQueryState(key)?.dataUpdatedAt ?? 0) <= updatedAt) queryClient.setQueryData(key, data, { updatedAt })
    }
    const { roster, editable, variants, differences, revision, lentBy, faction, price, changes } = value
    // A copy an older app left on this device says so beside the roster (`accessFor`), which the builder's saves read.
    const olderCopy = value.olderCopy === undefined ? {} : { olderCopy: value.olderCopy }
    seed(rosterAccessQuery(id).queryKey, { roster, editable, variants, differences, revision, lentBy, faction, ...olderCopy })
    seed(rosterChangesQuery(id).queryKey, changes)
    // Keyed as the builder asks, so the editor opens on this answer, unless a price worked out on this device lacks an
    // owner's unit limits or the list was served translations, which the server's price of the stored list ignores.
    if (price && (!editable || price.unitLimits) && !roster.picks.some((pick: RosterPick) => pick.translatedVs))
      seed(setupPriceQuery(roster, normalisePicks(roster.picks), editable).queryKey, price)
  }
  if (cachedBootstrap !== undefined)
    void queryClient
      .query({ ...bootstrapOptions, staleTime: 0 })
      .then((fresh) => {
        if (fresh) seedBootstrap(fresh, queryClient.getQueryState(bootstrapOptions.queryKey)!.dataUpdatedAt)
      })
      .catch(() => {})
  if (!bootstrap) {
    // A roster made on a device that has not synced yet exists only in that browser's storage.
    if (import.meta.env.SSR) return { editable: false, snapshot: false, onDevice: true }
    throw notFound()
  }
  const updatedAt = cachedUpdatedAt ?? queryClient.getQueryState(bootstrapOptions.queryKey)!.dataUpdatedAt
  seedBootstrap(bootstrap, updatedAt)
  const { editable, price } = bootstrap
  let { roster, faction } = bootstrap
  if (editable) void queryClient.query({ ...outdatedSealedEventEntriesQuery(id), staleTime: 'static' }).catch(() => {})
  const patrolId = patrolIdOf(roster)
  // Sent with the page, so a Combat Patrol opens on its units; the screen says so where they can't be read.
  if (patrolId) await queryClient.query({ ...combatPatrolQuery(roster.catalogueId, patrolId), staleTime: 'static' }).catch(() => {})
  // The editor asks for this picker once it renders, so starting now hides most of a first build's seconds; a hovered
  // link preloads this route too, and starts nothing.
  if (editable && !preload && !patrolId)
    void preparePickerUnits({
      data: {
        catalogueId: roster.catalogueId,
        battleSize: roster.limit,
        waivedRules: roster.waivedRules,
        detachmentIds: roster.detachmentIds,
      },
    }).catch(() => {})
  const currentAccess = queryClient.getQueryData<
    Pick<NonNullable<typeof bootstrap>, 'roster' | 'editable' | 'variants' | 'differences' | 'faction'>
  >(rosterAccessQuery(id).queryKey)
  if (currentAccess) ({ roster, faction } = currentAccess)
  return {
    editable: currentAccess?.editable ?? editable,
    snapshot: false,
    preview: rosterPreview(roster, faction, price),
    exposure: rosterExposure(roster.visibility),
  }
}
