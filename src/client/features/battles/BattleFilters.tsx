import { useQuery } from '@tanstack/react-query'
import { ArrowDownUp } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { BATTLE_FILTER_FACETS, BATTLE_SEARCH_MAX_LENGTH, type BattleFacet, type BattleOrder } from '../../../core/battleFilter'
import type { BattleCountFeed } from '../../../contracts/schemas'
import { GAME_SIZES, battleSizeOptionLabel } from '../../../core/battle'
import { facetText } from '../../../core/listFilter'
import { countedDimension, FilterBar, type FilterDimension } from '../../components/FilterBar'
import { PlayerAvatar } from '../../components/PlayerAvatar'
import { type SearchableGroup, ungrouped } from '../../components/SearchableSelect'
import { useFavouriteFactions } from '../../favouriteFactions'
import {
  battleCountsQuery,
  deploymentsQuery,
  factionIndexQuery,
  friendshipsQuery,
  gameReferencesQuery,
  opponentsQuery,
} from '../../queries'
import { facetsOf, periodSearch } from '../../searchParams'
import { localWorkQuery, useOnline } from '../../offline/reads'
import { holdsBattleWork } from '../../../contracts/localState'
import { factionFamilies } from '../rosters/factionFamilies'
import { factionSelectGroups } from '../rosters/builder/factions'
import { battleFilterOf, type BattleListSearch } from './battleSearch'
import { DropdownMenuRadioItem } from '../../components/Menu'

const STATUS = ungrouped([
  { label: 'Setting up', value: 'setup' },
  { label: 'In progress', value: 'playing' },
  { label: 'Finished', value: 'finished' },
])
const RESULT = ungrouped([
  { label: 'Won', value: 'won' },
  { label: 'Lost', value: 'lost' },
  { label: 'Drawn', value: 'drawn' },
])
const ENDING = ungrouped([
  { label: 'Played to the end', value: 'completed' },
  { label: 'Finished early', value: 'finished-early' },
  { label: 'Conceded', value: 'conceded' },
])
const TYPES = [
  { label: 'Practice', value: 'practice' },
  { label: 'With a guest', value: 'guest' },
  { label: 'Team (2v1, 2v2)', value: 'team' },
  { label: 'Manual tracking', value: 'manual' },
  { label: 'Group or tournament', value: 'organised' },
]
const SIZE = ungrouped(GAME_SIZES.map((size) => ({ label: battleSizeOptionLabel(size), value: String(size.limit) })))

function BattleOrderMenu({ order, onOrder }: { order?: BattleOrder; onOrder: (order: BattleOrder | undefined) => void }) {
  const label = order ? 'Oldest first' : 'Newest first'
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="outline" aria-label={`Sort: ${label}`} />}>
        <ArrowDownUp />
        <span className="max-sm:hidden">{label}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-44">
        <DropdownMenuRadioGroup value={order ?? 'newest'} onValueChange={(chosen) => onOrder(chosen === 'oldest' ? 'oldest' : undefined)}>
          <DropdownMenuRadioItem value="newest" closeOnClick>
            Newest first
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="oldest" closeOnClick>
            Oldest first
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

const NO_BATTLES_BESIDE_FILTERS = 'No battles match this beside your other filters.'

type Person = { id: string; name: string; image: string | null }

export function BattleFilters({
  feed,
  search,
  onChange,
  order,
  onOrder,
  signedIn,
  updating,
  people: listed,
}: {
  /**
   * Which list the bar narrows and counts: one of the battles page's feeds, or the battles of one player, group or
   * tournament. The battles page's own and a profile's are read from a seat, so they offer a result and name the other
   * side the opponent.
   */
  feed: BattleCountFeed
  search: BattleListSearch
  onChange: (next: BattleListSearch) => void
  order?: BattleOrder
  onOrder: (order: BattleOrder | undefined) => void
  signedIn: boolean
  /** The battles shown are the previous filter's while the new one loads. */
  updating: boolean
  /** Who the player choice offers, where the view is not one whose people the bar reads itself. */
  people?: readonly Person[]
}) {
  const { view } = feed
  const mine = view === 'mine'
  const seated = mine || view === 'player'
  const organised = view === 'group' || view === 'tournament'
  const { data: index } = useQuery(factionIndexQuery())
  const { data: references } = useQuery(gameReferencesQuery())
  const { data: deployments } = useQuery(deploymentsQuery())
  const { data: opponents } = useQuery({ ...opponentsQuery(), enabled: mine })
  const { data: friendships } = useQuery({ ...friendshipsQuery(), enabled: view === 'friends' })
  const { favourites } = useFavouriteFactions(signedIn)
  const facets = facetsOf(search, BATTLE_FILTER_FACETS)
  const online = useOnline()
  const { data: localWork } = useQuery({ ...localWorkQuery(), enabled: signedIn })
  const counted = useQuery({
    ...battleCountsQuery(feed, battleFilterOf(search)),
    enabled: online && (signedIn || (view !== 'mine' && view !== 'friends')),
  })
  // The previous filter's counts stay while this one's load, but they could refuse a choice this filter finds: no numbers
  // meanwhile. Offline, or with a battle change still to sync, the list holds battles the service's count has not seen.
  const counts = !online || holdsBattleWork(localWork) || counted.isPlaceholderData ? undefined : (counted.data ?? undefined)

  const factions = index?.factions ?? []
  const families = factionFamilies(factions)
  const factionGroups = factionSelectGroups(
    families.map((faction) => ({ ...faction, id: faction.slug })),
    new Set(families.filter((faction) => favourites.has(faction.id)).map((faction) => faction.slug)),
  )
  /** The detachments of the armies chosen, by the name a battle records. */
  const detachmentsOf = (chosen: readonly string[] | undefined): SearchableGroup[] => {
    const names = new Set(
      factions
        .filter((faction) => chosen?.includes(faction.slug))
        .flatMap((faction) => faction.detachments.map((detachment) => detachment.name)),
    )
    return ungrouped([...names].toSorted().map((name) => ({ label: name, value: name })))
  }
  const people = mine ? opponents : view === 'friends' ? friendships?.friends : listed

  const dimensions: FilterDimension[] = [
    { key: 'status', label: 'Status', groups: STATUS, pinned: true },
    ...(seated ? [{ key: 'result', label: 'Result', groups: RESULT, pinned: true }] : []),
    { key: 'faction', label: mine ? 'Your army' : 'Army', groups: factionGroups, pinned: true },
    { key: 'against', label: seated ? 'Opposing army' : 'Against army', groups: factionGroups, pinned: true },
    { key: 'detachment', label: mine ? 'Your detachment' : 'Detachment', groups: detachmentsOf(facets.faction?.in) },
    { key: 'againstDetachment', label: 'Opposing detachment', groups: detachmentsOf(facets.against?.in) },
    {
      key: 'player',
      label: seated ? 'Opponent' : view === 'friends' ? 'Friend' : 'Player',
      pinned: organised,
      groups: [
        {
          label: '',
          items: (people ?? []).map((person) => ({
            label: person.name,
            value: person.id,
            icon: <PlayerAvatar name={person.name} image={person.image} className="size-5 text-3xs" />,
          })),
        },
      ],
    },
    { key: 'size', label: 'Battle size', groups: SIZE, pinned: true },
    // Every battle of a group or tournament is organised, so asking for one would narrow nothing.
    { key: 'type', label: 'Kind of game', groups: ungrouped(organised ? TYPES.filter((type) => type.value !== 'organised') : TYPES) },
    {
      key: 'pack',
      label: 'Mission pack',
      groups: ungrouped((references?.packs ?? []).map((pack) => ({ label: pack.name, value: pack.id }))),
    },
    {
      key: 'deployment',
      label: 'Deployment',
      groups: ungrouped((deployments ?? []).map((zone) => ({ label: zone.name, value: zone.id }))),
    },
    { key: 'ending', label: 'How it ended', groups: ENDING },
  ]

  return (
    <FilterBar
      scope={`battles:${view}`}
      label="Battle"
      query={search.q ?? ''}
      onQuery={(next) => onChange({ ...search, q: next.trim() || undefined })}
      placeholder="Search players, armies, missions…"
      maxQueryLength={BATTLE_SEARCH_MAX_LENGTH}
      dimensions={dimensions.map((dimension) =>
        countedDimension(dimension, counts?.[dimension.key as BattleFacet], NO_BATTLES_BESIDE_FILTERS),
      )}
      value={facets}
      onChange={(key, facet) => onChange({ ...search, [key as BattleFacet]: facetText(facet) })}
      period={{
        label: view === 'friends' || view === 'public' ? 'Started' : 'Last played',
        value: periodSearch(search),
        onChange: (next) => onChange({ ...search, period: undefined, from: undefined, to: undefined, ...next }),
      }}
      onClear={() => onChange({})}
      sort={<BattleOrderMenu order={order} onOrder={onOrder} />}
      summary={updating ? 'Updating…' : null}
    />
  )
}
