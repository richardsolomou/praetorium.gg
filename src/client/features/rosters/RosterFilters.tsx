import type { FilterDimension } from '../../components/FilterBar'
import { ungrouped } from '../../components/SearchableSelect'
import { countBy, groupBy } from '../../../core/collections'
import { ROSTER_POINTS_BANDS } from '../../../core/rosterDiscovery'
import { ArrowDownUp, Rows3 } from 'lucide-react'
import { Fragment } from 'react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import type { RosterGrouping } from '../../../core/rosterGrouping'
import type { RosterSort } from '../../../core/rosterSort'
import { DropdownMenuLabel, DropdownMenuRadioItem } from '../../components/Menu'
import { factionSelectGroups, shortName } from './builder/factions'

const SORT_GROUPS: { label: string; items: { label: string; value: RosterSort }[] }[] = [
  {
    label: 'Updated',
    items: [
      { label: 'Recently updated', value: 'updated-desc' },
      { label: 'Least recently updated', value: 'updated-asc' },
    ],
  },
  {
    label: 'Created',
    items: [
      { label: 'Recently created', value: 'created-desc' },
      { label: 'Least recently created', value: 'created-asc' },
    ],
  },
  {
    label: 'Name',
    items: [
      { label: 'A to Z', value: 'name-asc' },
      { label: 'Z to A', value: 'name-desc' },
    ],
  },
  {
    label: 'Battle size',
    items: [
      { label: 'High to low', value: 'size-desc' },
      { label: 'Low to high', value: 'size-asc' },
    ],
  },
]

const DISCOVER_ORDERS = { recent: 'Recent activity', trending: 'Trending' } as const

export function DiscoverSortMenu({ trending, onChange }: { trending: boolean; onChange: (trending: boolean) => void }) {
  const value = trending ? 'trending' : 'recent'
  const label = DISCOVER_ORDERS[value]
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="outline" aria-label={`Sort: ${label}`} data-onboarding="discover-sort" />}>
        <ArrowDownUp />
        <span className="max-sm:hidden">{label}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-max whitespace-nowrap">
        <DropdownMenuRadioGroup value={value} onValueChange={(order) => onChange(order === 'trending')}>
          {Object.entries(DISCOVER_ORDERS).map(([id, name]) => (
            <DropdownMenuRadioItem key={id} value={id} closeOnClick>
              {name}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** The order a roster list is shown in, for the library and the friends' and public rosters alike. */
export function RosterSortMenu({ value, onChange }: { value: RosterSort; onChange: (sort: RosterSort) => void }) {
  const label = SORT_GROUPS.flatMap((group) => group.items).find((item) => item.value === value)?.label ?? ''
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="outline" aria-label={`Sort: ${label}`} />}>
        <ArrowDownUp />
        <span className="max-sm:hidden">{label}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-56">
        <DropdownMenuRadioGroup value={value} onValueChange={(chosen) => onChange(chosen as RosterSort)}>
          {SORT_GROUPS.map((group) => (
            <Fragment key={group.label}>
              <DropdownMenuLabel>{group.label}</DropdownMenuLabel>
              {group.items.map((item) => (
                <DropdownMenuRadioItem key={item.value} value={item.value} closeOnClick>
                  {item.label}
                </DropdownMenuRadioItem>
              ))}
            </Fragment>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

const GROUPINGS: { label: string; value: RosterGrouping }[] = [
  { label: 'No grouping', value: 'none' },
  { label: 'By faction', value: 'faction' },
  { label: 'By detachment', value: 'detachment' },
  { label: 'By battle size', value: 'size' },
  { label: 'By play', value: 'play' },
]

/** What a roster list is gathered under, each group keeping the chosen sort. */
export function RosterGroupMenu({ value, onChange }: { value: RosterGrouping; onChange: (grouping: RosterGrouping) => void }) {
  const label = GROUPINGS.find((item) => item.value === value)?.label ?? ''
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="outline" aria-label={`Group: ${label}`} />}>
        <Rows3 />
        <span className="max-sm:hidden">{value === 'none' ? 'Group' : label}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-56">
        <DropdownMenuRadioGroup value={value} onValueChange={(chosen) => onChange(chosen as RosterGrouping)}>
          {GROUPINGS.map((item) => (
            <DropdownMenuRadioItem key={item.value} value={item.value} closeOnClick>
              {item.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export const ROSTER_POINTS_DIMENSION: FilterDimension = {
  key: 'points',
  label: 'Points',
  groups: ungrouped(ROSTER_POINTS_BANDS.map(({ label, value }) => ({ label, value }))),
}

/** The filters that need a roster's price, on every roster list. */
export const ROSTER_ASSESSMENT_DIMENSIONS: FilterDimension[] = [
  {
    key: 'legality',
    label: 'Legality',
    pinned: true,
    groups: ungrouped([
      { label: 'Legal', value: 'legal' },
      { label: 'Over the points limit', value: 'over-limit' },
      { label: 'Not legal', value: 'not-legal' },
    ]),
  },
  ROSTER_POINTS_DIMENSION,
]

type FilterableFaction = Parameters<typeof factionSelectGroups>[0][number] & {
  slug: string
  detachments: readonly { id: string; name: string }[]
}

/**
 * The faction and detachment filters of `rosters`, each list under the faction it is filed under now (`factionOf`), so one
 * saved on an older book still finds its faction.
 */
export function rosterArmyDimensions<R extends { catalogueId: string; detachmentIds: readonly string[] }>(
  rosters: readonly R[],
  factionOf: (roster: R) => { id: string } | undefined,
  factions: readonly FilterableFaction[],
  favourites: ReadonlySet<string>,
): FilterDimension[] {
  const filed = rosters.map((roster) => ({
    catalogueId: factionOf(roster)?.id ?? roster.catalogueId,
    detachmentIds: roster.detachmentIds,
  }))
  return [rosterFactionDimension(filed, factions, favourites), rosterDetachmentDimension(filed, factions)]
}

/** The factions `rosters` are built for, each saying how many, chosen by slug. */
function rosterFactionDimension(
  rosters: readonly { catalogueId: string }[],
  factions: readonly FilterableFaction[],
  favourites: ReadonlySet<string>,
): FilterDimension {
  const perFaction = countBy(rosters, (roster) => roster.catalogueId)
  return {
    key: 'faction',
    label: 'Faction',
    pinned: true,
    groups: factionSelectGroups(
      factions.filter((faction) => perFaction.has(faction.id)),
      favourites,
    ).map((group) => ({
      ...group,
      items: group.items.map((item) => ({
        ...item,
        value: factions.find((faction) => faction.id === item.value)?.slug ?? item.value,
        detail: String(perFaction.get(item.value) ?? 0),
      })),
    })),
  }
}

/**
 * The detachments `rosters` use, each saying how many, under the faction heading Discover shows them under. Chapters
 * share their base book's detachment IDs, so a detachment goes under the faction most of the lists using it are for.
 */
function rosterDetachmentDimension(
  rosters: readonly { catalogueId: string; detachmentIds: readonly string[] }[],
  factions: readonly FilterableFaction[],
): FilterDimension {
  const uses = rosters.flatMap((roster) => roster.detachmentIds.map((id) => ({ id, catalogueId: roster.catalogueId })))
  const perDetachment = countBy(uses, (use) => use.id)
  const perFaction = countBy(uses, (use) => `${use.id} ${use.catalogueId}`)
  const factionById = new Map(factions.map((faction) => [faction.id, faction]))
  const detachmentNames = new Map(
    factions.flatMap((faction) => faction.detachments.map((detachment) => [detachment.id, detachment.name] as const)),
  )
  const homeOf = (id: string) => {
    const offering = [...new Set(uses.filter((use) => use.id === id).map((use) => use.catalogueId))]
      .flatMap((catalogueId) => factionById.get(catalogueId) ?? [])
      .filter((faction) => faction.detachments.some((detachment) => detachment.id === id))
    const home =
      // The most lists wins, and a tie goes to the name first A–Z, so the heading doesn't follow the lists' order.
      offering.toSorted(
        (left, right) =>
          (perFaction.get(`${id} ${right.id}`) ?? 0) - (perFaction.get(`${id} ${left.id}`) ?? 0) || left.name.localeCompare(right.name),
      )[0] ?? factions.find((faction) => faction.detachments.some((detachment) => detachment.id === id))
    return home ? (home.displayName ?? shortName(home.name)) : OTHER_DETACHMENTS
  }
  const byFaction = groupBy(perDetachment, ([id]) => homeOf(id))
  return {
    key: 'detachment',
    label: 'Detachment',
    pinned: true,
    multiple: true,
    groups: [...byFaction]
      .toSorted(([left], [right]) => Number(left === OTHER_DETACHMENTS) - Number(right === OTHER_DETACHMENTS) || left.localeCompare(right))
      .map(([label, entries]) => ({
        label,
        items: entries
          .map(([id, count]) => ({ label: detachmentNames.get(id) ?? id, value: id, detail: String(count) }))
          .toSorted((left, right) => left.label.localeCompare(right.label)),
      })),
  }
}

/** The heading, after every faction's, for detachments that no faction offers any more. */
const OTHER_DETACHMENTS = 'Other'

/** Why a filter value or tag chip that counts its lists beside the other filters cannot be chosen. */
export const NO_MATCHES_BESIDE_FILTERS = 'No lists match this beside your other filters.'
