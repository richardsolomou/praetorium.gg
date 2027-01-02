import { useQueries } from '@tanstack/react-query'
import { GAME_SIZES } from '../../../core/battleFormat'
import { byId, chunks, groupBy } from '../../../core/collections'
import { isLoadout } from '../../../core/fieldedUnits'
import type { Facet } from '../../../core/listFilter'
import { ROSTER_PICKS_MAX } from '../../../core/roster'
import { routeSlug } from '../../../core/slug'
import { detachmentRefusal } from '../../components/rosterSetup'
import { showsOptionalDatasheet, useHiddenDatasheetSources } from '../../datasheetSources'
import { type factionIndexQuery, type factionQuery, priceQuery, type QueryData, type unitsQuery } from '../../queries'
import type { factionSlugGroups } from './builder/factions'
import { loadoutNames, loadoutParts, settableUnits, unitOf, withLoadouts } from './loadoutDimensions'

type IndexedFactions = NonNullable<QueryData<typeof factionIndexQuery>>['factions']
/** Undefined where one faction is chosen, whose every choice would wear the same emblem, which tells none apart. */
type EmblemOf = (slug: string) => ReturnType<typeof factionSlugGroups>[number]['items'][number]['faction']

/** The Detachments of the chosen factions with what each one's own data says they cost, and which cannot be taken together. */
export function detachmentFilter(
  factions: IndexedFactions,
  details: readonly (QueryData<typeof factionQuery> | undefined)[],
  size: Facet | undefined,
  emblemOf: EmblemOf,
) {
  const offered = byId(
    factions.flatMap((faction, index) => {
      const detail = details[index]
      const priced = byId(detail?.detachments ?? [])
      return faction.detachments.map(({ id, name }) => ({
        ...priced.get(id),
        id,
        name,
        faction: faction.displayName,
        emblem: emblemOf(routeSlug(faction.displayName)),
        battleSizes: detail?.battleSizes,
      }))
    }),
  )
  // A list at any battle size the filter allows could take a combination, so it is refused only when every one refuses
  // it, with the largest's reason, and only within its own faction.
  const sizeLimits = size?.in.length ? size.in.map(Number) : GAME_SIZES.map(({ limit }) => limit)
  const refuse = (value: string, others: readonly string[]) => {
    const detachment = offered.get(value)
    const chosen = others.flatMap((id) => offered.get(id) ?? []).filter((other) => other.faction === detachment?.faction)
    if (!detachment || !chosen.length) return null
    const refusals = sizeLimits.map((limit) => detachmentRefusal(detachment, chosen, limit, [], detachment.battleSizes))
    return refusals.every(Boolean) ? refusals.at(-1)!.reason : null
  }
  const groups = [...groupBy(offered.values(), (detachment) => detachment.faction)].map(([label, detachments]) => ({
    label,
    items: detachments
      .toSorted((left, right) => (left.points ?? Infinity) - (right.points ?? Infinity) || left.name.localeCompare(right.name))
      .map(({ id, name, points, emblem }) => ({
        label: name,
        value: id,
        faction: emblem,
        ...(points == null
          ? {}
          : {
              content: (
                <>
                  {name}
                  <span className="text-faint"> · {points} DP</span>
                </>
              ),
            }),
      })),
  }))
  return { refuse, groups }
}

/** The units of the chosen factions, each with the loadouts the filter holds of it, and which have a loadout to set. */
export function useUnitFilter({
  factions,
  units,
  unit,
  detachment,
  emblemOf,
}: {
  factions: IndexedFactions
  units: readonly (QueryData<typeof unitsQuery>[number] & { catalogueId: string; from: string })[]
  unit: Facet | undefined
  detachment: Facet | undefined
  emblemOf: EmblemOf
}) {
  const hidden = useHiddenDatasheetSources()
  const values = [...(unit?.in ?? []), ...(unit?.out ?? [])]
  // Keep a saved filter editable even when its unit's source is hidden for new choices, or no row lists it (`unitAddressing`).
  const selectedIds = new Set(values.map(unitOf))
  const available = units.filter((entry) => selectedIds.has(entry.id) || (!entry.listedAs && showsOptionalDatasheet(entry, hidden)))
  // The Detachments chosen for one faction, which offer its Enhancements.
  const detachmentsOf = (catalogueId: string) =>
    (detachment?.in ?? []).filter((id) =>
      factions.find((faction) => faction.id === catalogueId)?.detachments.some((entry) => entry.id === id),
    )
  // A datasheet no catalogue tree builds, as in a rules version VS Data alone holds, prices only from the pick the empty
  // list's limits say it starts as.
  const emptyLists = useQueries({
    queries: factions.map((faction) => priceQuery(faction.id, detachmentsOf(faction.id), null, 2_000, [], [], null, [], true)),
  })
  // Price the visible units in roster-sized batches. This supplies loadout choices and names, not a playable roster.
  const priceBatches = factions.flatMap((faction, index) => {
    const empty = emptyLists[index]
    const firstPicks = new Map(empty?.data?.unitLimits?.flatMap((limit) => (limit.vs ? [[limit.id, limit.vs] as const] : [])))
    const picks = available.filter((entry) => entry.catalogueId === faction.id && !entry.alliedFaction)
    return chunks(picks, ROSTER_PICKS_MAX).map((batch) => ({
      faction: faction.id,
      query: {
        ...priceQuery(
          faction.id,
          detachmentsOf(faction.id),
          null,
          2_000,
          batch.map(({ id }) => ({ entryId: id, ...(firstPicks.has(id) ? { vs: firstPicks.get(id)! } : {}) })),
        ),
        enabled: Boolean(empty?.isSuccess),
      },
    }))
  })
  const priced = useQueries({ queries: priceBatches.map(({ query }) => query) })
  const settable = new Set(
    priced.flatMap(({ data }, index) => (data ? settableUnits(data.units, available, priceBatches[index]!.faction) : [])),
  )
  const likeNames = loadoutNames(priced.flatMap(({ data }) => data?.units ?? []))
  const own = new Map(factions.map((faction) => [faction.displayName, emblemOf(routeSlug(faction.displayName))]))
  const groups = [...groupBy(available, (entry) => entry.from)]
    .toSorted(([left], [right]) => Number(own.has(right)) - Number(own.has(left)) || left.localeCompare(right))
    .map(([label, entries]) => ({
      label,
      items: entries
        .map(({ id, name }) => ({ label: name, value: id, faction: own.get(label) }))
        .toSorted((left, right) => left.label.localeCompare(right.label)),
    }))
  const unitName = (id: string) => units.find((entry) => entry.id === id)?.name
  return {
    groups: withLoadouts(groups, values, (text) => loadoutParts(text, unitName, likeNames)),
    settable: (value: string) => isLoadout(value) || settable.has(value),
    listed: units.filter((entry) => !entry.listedAs || selectedIds.has(entry.id)),
    detachmentsOf,
  }
}
