import { useReferenceFaction } from './useReferenceFaction'
import { FactionReferenceLink } from '../../../components/FactionReferenceLink'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { FactionBreadcrumb } from './FactionBreadcrumb'
import { FileSearch } from 'lucide-react'
import { memo, useDeferredValue, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxTrigger,
} from '@/components/ui/combobox'
import type { FactionDatasheet } from '../../../../contracts/catalogue'
import { usableDatasheets } from '../../../../core/collection'
import { sameSet, toggled } from '../../../../core/collections'
import { collectionCountsAsQuery, collectionQuery, factionDatasheetsQuery, meQuery } from '../../../queries'
import { ACCOUNT_FILTERS, type AccountFilter, FilterChip } from '../../../components/FilterChip'
import {
  DATASHEET_SOURCES,
  datasheetChoiceCounts,
  filterDatasheets,
  keywordOptions,
  NO_DATASHEETS_BESIDE_FILTERS,
  sourceOf,
} from './datasheetFilters'
import { useSettled } from '../../../useSettled'
import { DEFAULT_HIDDEN_SOURCES, keepHiddenDatasheetSources, useHiddenDatasheetSources } from '../../../datasheetSources'
import { FactionMark } from '../../../components/FactionMark'
import { factionColour } from '../../../../core/factionColours'
import { FavouriteDatasheetToggle } from './FavouriteDatasheetToggle'
import { listedEntryId, type ListedEntries } from '../../../../core/listedUnits'
import { useFavouriteDatasheets } from '../../../favouriteDatasheets'
import { favouritesFirst } from '../../../favouriteFactions'
import { SearchField } from '../../../components/SearchField'
import { DatasheetMatchReasons } from '../../../components/DatasheetMatchReasons'
import { GROUPS } from '../../../unitGroups'
import { Section } from '../../rosters/builder/Section'
import { PageState } from '../../../components/PageState'
import { PageContent, PageHeader } from '../../../components/Page'
import { SectionHeading } from '../../../components/SectionHeading'
import { useHydrated } from '../../../useClientValue'

export function FactionDatasheets() {
  const faction = useReferenceFaction()
  const [query, setQuery] = useState('')
  const settledQuery = useSettled(query.trim())
  const {
    data: found = [],
    isPending,
    isPlaceholderData,
  } = useQuery({
    ...factionDatasheetsQuery(faction?.id ?? '', settledQuery),
    placeholderData: keepPreviousData,
  })
  // Filters offer what the whole faction has, not only what the search left.
  const { data: all = [] } = useQuery(factionDatasheetsQuery(faction?.id ?? '', ''))
  const listedAs = faction?.listedAs
  const { data: me } = useQuery(meQuery())
  const signedIn = Boolean(me)
  const { favourites, loading: favouritesLoading } = useFavouriteDatasheets(signedIn)
  const { data: owned, isPending: ownedPending } = useQuery({ ...collectionQuery(), enabled: signedIn })
  const { data: countsAs, isPending: countsAsPending } = useQuery({ ...collectionCountsAsQuery(), enabled: signedIn })
  // The server never loads the collection, and the offline cache can restore it before this page hydrates.
  const hydrated = useHydrated()
  const collection = useMemo(
    () => (hydrated ? usableDatasheets(owned ?? [], countsAs ?? {}) : new Set<string>()),
    [hydrated, owned, countsAs],
  )
  const hidden = useHiddenDatasheetSources()
  const [keywords, setKeywords] = useState<ReadonlySet<string>>(new Set())
  const [account, setAccount] = useState<ReadonlySet<AccountFilter>>(new Set())
  const sources = DATASHEET_SOURCES.filter((source) => source.id === 'matched' || all.some((unit) => sourceOf(unit) === source.id))
  const keywordChoices = useMemo(() => keywordOptions(all), [all])
  const accountSets = useMemo(() => {
    // A favourite and an owned datasheet can each name a unit by any of its entry IDs, so each reads as its row's.
    const asRows = (ids: ReadonlySet<string>) => new Set([...ids].map((id) => listedEntryId(id, listedAs)))
    return { favourite: asRows(favourites), owned: asRows(collection) }
  }, [favourites, collection, listedAs])
  // The previous search's datasheets stand in while the next loads, so they say nothing about what a filter would leave;
  // nor does a collection still loading, or one whose counts-as links have yet to arrive.
  const accountLoading = signedIn && (!hydrated || ownedPending || countsAsPending || favouritesLoading)
  const counts = useMemo(
    () =>
      isPending || isPlaceholderData || accountLoading
        ? undefined
        : datasheetChoiceCounts(found, { hidden, keywords, only: [...account].map((filter) => accountSets[filter]) }, accountSets),
    [isPending, isPlaceholderData, accountLoading, found, hidden, keywords, account, accountSets],
  )
  const leavesNone = (count: number | undefined) => (count === 0 ? NO_DATASHEETS_BESIDE_FILTERS : undefined)
  // Every row mounts or redraws when the list changes, so it renders behind the tap or keystroke instead of before its paint.
  const units = useDeferredValue(
    useMemo(
      () => filterDatasheets(found, { hidden, keywords, only: [...account].map((filter) => accountSets[filter]) }),
      [found, hidden, keywords, account, accountSets],
    ),
  )
  const listQuery = useDeferredValue(settledQuery)
  const filtered = !sameSet([...hidden], [...DEFAULT_HIDDEN_SOURCES]) || keywords.size > 0 || account.size > 0
  const clearFilters = () => {
    keepHiddenDatasheetSources(DEFAULT_HIDDEN_SOURCES)
    setKeywords(new Set())
    setAccount(new Set())
  }
  if (!faction) return null

  return (
    <main className="w-full">
      <PageHeader tint={factionColour(faction.slug, faction.displayName)} title="Datasheets" media={<FactionMark faction={faction} />} />
      <PageContent className="space-y-6">
        <FactionBreadcrumb faction={faction} />
        <SearchField
          value={query}
          onChange={setQuery}
          placeholder="Find a datasheet"
          label="Find a datasheet"
          clearLabel="Empty the datasheet filter"
        />
        <div className="flex flex-wrap items-center gap-1.5">
          {signedIn
            ? ACCOUNT_FILTERS.map((filter) => (
                <FilterChip
                  key={filter.id}
                  label={filter.label}
                  hint={filter.hint}
                  icon={filter.icon}
                  pressed={account.has(filter.id)}
                  onToggle={() => setAccount(toggled(account, filter.id))}
                  unavailable={accountSets[filter.id].size ? leavesNone(counts?.account[filter.id]) : filter.empty}
                />
              ))
            : null}
          {sources.length > 1
            ? sources.map((source) => (
                <FilterChip
                  key={source.id}
                  label={source.label}
                  hint={source.hint}
                  pressed={!hidden.has(source.id)}
                  onToggle={() => keepHiddenDatasheetSources(toggled(hidden, source.id))}
                  unavailable={leavesNone(counts?.sources[source.id])}
                />
              ))
            : null}
          {keywordChoices.length ? (
            <KeywordFilter choices={keywordChoices} counts={counts?.keywords} chosen={keywords} onChange={setKeywords} />
          ) : null}
          {filtered ? (
            <Button variant="ghost" size="sm" className="h-7 px-1.5 text-xs text-dim" onClick={clearFilters}>
              Clear filters
            </Button>
          ) : null}
        </div>
        <section>
          {/* The faction's own count is an estimate from its cards, so it only stands in until the list itself arrives. */}
          <SectionHeading title="Datasheets" count={isPending ? faction.references[0]?.datasheets : units.length} />
          <div>
            {units.length ? (
              GROUPS.map((group) => {
                const rows = favouritesFirst(
                  units.filter((unit) => unit.group === group.id),
                  accountSets.favourite,
                )
                return rows.length ? (
                  <Section key={group.id} title={group.plural} count={rows.length}>
                    <div className="phone-bleed grid sm:grid-cols-2 sm:gap-x-6">
                      {rows.map((unit) => (
                        <FactionDatasheetRow key={unit.id} catalogueId={faction.slug} unit={unit} listedAs={listedAs} query={listQuery} />
                      ))}
                    </div>
                  </Section>
                ) : null
              })
            ) : (
              <PageState
                headingLevel={2}
                loading={isPending}
                icon={FileSearch}
                title={isPending ? 'Loading datasheets' : query.trim() || found.length ? 'No datasheets match' : 'No datasheets available'}
                explanation={
                  isPending
                    ? 'Loading datasheets and points.'
                    : found.length
                      ? 'Change a filter or clear the search.'
                      : query.trim()
                        ? 'Try another datasheet name or clear the search.'
                        : 'This faction has no datasheets in the current data.'
                }
              />
            )}
          </div>
        </section>
      </PageContent>
    </main>
  )
}

const FactionDatasheetRow = memo(function FactionDatasheetRow({
  catalogueId,
  unit,
  listedAs,
  query,
}: {
  catalogueId: string
  unit: FactionDatasheet
  listedAs?: ListedEntries
  query: string
}) {
  return (
    <div
      data-datasheet={unit.name}
      className="flex w-full min-w-0 items-center border-b border-edge pr-[max(--spacing(1),var(--phone-bleed,0px))] transition-colors [contain:layout_style] hover:bg-raised"
    >
      <FactionReferenceLink
        to="/factions/$catalogueId/datasheets/$entryId"
        params={{ catalogueId, entryId: unit.slug }}
        className="flex min-h-12 min-w-0 flex-1 items-center py-2.5 pr-1 pl-[max(--spacing(2),var(--phone-bleed,0px))]"
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{unit.name}</span>
          <DatasheetMatchReasons query={query} reasons={unit.matchReasons} fuzzy={unit.fuzzy} />
        </span>
        {unit.points === null ? null : (
          <span className="figure ml-3 shrink-0 text-xl leading-none text-bone">
            {unit.points}
            <span className="sr-only"> pts</span>
          </span>
        )}
      </FactionReferenceLink>
      <FavouriteDatasheetToggle entryId={unit.id} listedAs={listedAs} name={unit.name} />
    </div>
  )
})

type KeywordChoice = ReturnType<typeof keywordOptions>[number]

/**
 * A datasheet must carry every keyword chosen here; typing narrows a long faction's list of them. Each keyword says how
 * many datasheets it would leave beside the search and other filters, and one leaving none cannot be added, though a
 * chosen one can always be taken off. While that is unknown no keyword says a number.
 */
function KeywordFilter({
  choices,
  counts,
  chosen,
  onChange,
}: {
  choices: KeywordChoice[]
  counts: ReadonlyMap<string, number> | undefined
  chosen: ReadonlySet<string>
  onChange: (keywords: ReadonlySet<string>) => void
}) {
  return (
    <Combobox
      multiple
      items={choices}
      value={choices.filter((choice) => chosen.has(choice.keyword))}
      onValueChange={(picked) => onChange(new Set(picked.map((choice) => choice.keyword)))}
      itemToStringLabel={(choice) => choice.keyword}
      itemToStringValue={(choice) => choice.keyword}
      isItemEqualToValue={(choice, candidate) => choice.keyword === candidate.keyword}
    >
      <ComboboxTrigger
        aria-label="Keywords"
        className={`inline-flex h-7 items-center gap-1 rounded-md border px-2 text-xs font-medium transition-colors ${
          chosen.size ? 'border-parchment bg-parchment/15 text-parchment' : 'border-runner text-dim hover:border-dim hover:text-bone'
        }`}
      >
        {chosen.size ? `Keywords · ${chosen.size}` : 'Keywords'}
      </ComboboxTrigger>
      <ComboboxContent className="w-64 min-w-64 transition-none">
        <ComboboxInput placeholder="Find a keyword" showTrigger={false} />
        <ComboboxEmpty className="text-dim">No keywords match.</ComboboxEmpty>
        <ComboboxList>
          {(choice: KeywordChoice) => {
            const left = counts ? (counts.get(choice.keyword) ?? 0) : undefined
            return (
              <ComboboxItem
                key={choice.keyword}
                value={choice}
                aria-label={choice.keyword}
                disabled={left === 0 && !chosen.has(choice.keyword)}
                className="data-highlighted:bg-edge"
              >
                <span className="min-w-0 flex-1 truncate">{choice.keyword}</span>
                {left === undefined ? null : <span className="readout text-2xs text-faint">{left}</span>}
              </ComboboxItem>
            )
          }}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}
