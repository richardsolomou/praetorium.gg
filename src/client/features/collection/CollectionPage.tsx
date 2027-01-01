import { boundedProgress, collectionDatasheets, usableDatasheets, type CollectionEntry as ShelfEntry } from '../../../core/collection'
import { useQuery } from '@tanstack/react-query'
import { Boxes, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { HobbyKitCard } from '../../components/HobbyKitCard'
import { PageContent, PageHeader } from '../../components/Page'
import { PageState } from '../../components/PageState'
import { SectionHeading } from '../../components/SectionHeading'
import { SignInRequired } from '../../components/SignInRequired'
import { UnitPicker } from '../../components/UnitPicker'
import { showsOptionalDatasheet, useHiddenDatasheetSources } from '../../datasheetSources'
import {
  collectionCountsQuery,
  collectionCountsAsQuery,
  collectionPhotosQuery,
  collectionProgressQuery,
  collectionQuery,
  collectionWishesQuery,
  collectionUnitsQuery,
  factionIndexQuery,
  fieldedDatasheetsQuery,
  meQuery,
  wishlistSuggestionsQuery,
  ownRosterSuggestionsQuery,
} from '../../queries'
import type { collectionUnits } from '../../functions'
import { useCollectionMutation, useCollectionWantedMutation } from '../../useCollection'
import { parseStored, readStoredValue, useStoredValue, writeStoredValue } from '../../storedValue'
import { useMediaQuery } from '../../useMediaQuery'
import { ArmyHeader } from './ArmyHeader'
import { ArmyFold, type Suggestion, type Wish } from './ArmyFold'
import { CollectionEntry, type Datasheet } from './CollectionEntry'
import { CollectionExchange } from './CollectionExchange'
import { CountsAsDialog } from './CollectionCountsAs'
import { RemoveFromCollection } from './RemoveFromCollection'
import { ShelfLine } from './ShelfLine'
import { WantedCounter } from './WantedCounter'
import { WishToCollection } from './WishToCollection'
import { groupBy } from '../../../core/collections'
import { countLabel, percentLabel } from '../../text'
import { GuideHelp } from '../onboarding/GuideHelp'
import { advanceOnboarding } from '../onboarding/onboarding'

type Army = {
  catalogueId: string
  faction: string
  presentation?: Datasheet['presentation']
  entries: Datasheet[]
  wishes: Wish[]
  suggestions: Suggestion[]
}

/** The rows drawn with their controls at once: a desktop's first screen, or a phone's when the page opens within the app. */
const FIRST_ROWS = 12
const FIRST_PHONE_ROWS = 4

/** The armies the player folded, kept on the device; every other army starts open. */
const FOLDED_KEY = 'praetorium:collection-folded-armies'
const foldedSchema = z.array(z.string())
const readFolded = (raw: string | null) => new Set(parseStored(foldedSchema, raw))

function setArmyOpen(catalogueId: string, open: boolean) {
  const folded = readFolded(readStoredValue(FOLDED_KEY))
  if (open !== folded.has(catalogueId)) return
  if (open) folded.delete(catalogueId)
  else folded.add(catalogueId)
  writeStoredValue(FOLDED_KEY, JSON.stringify([...folded]))
}

const noSheets: readonly Datasheet[] = []

export function CollectionPage() {
  const { data: me } = useQuery(meQuery())
  const collection = useQuery({ ...collectionQuery(), enabled: Boolean(me) })
  const counts = useQuery({ ...collectionCountsQuery(), enabled: Boolean(me) })
  const progress = useQuery({ ...collectionProgressQuery(), enabled: Boolean(me) })
  const wishes = useQuery({ ...collectionWishesQuery(), enabled: Boolean(me) })
  const countsAs = useQuery({ ...collectionCountsAsQuery(), enabled: Boolean(me) })
  const photos = useQuery({ ...collectionPhotosQuery(), enabled: Boolean(me) })
  const fielded = useQuery({ ...fieldedDatasheetsQuery(), enabled: Boolean(me) })
  const yours = useQuery({ ...ownRosterSuggestionsQuery(), enabled: Boolean(me) })
  const popular = useQuery({ ...wishlistSuggestionsQuery(), enabled: Boolean(me) })
  const units = useQuery(collectionUnitsQuery())
  const hidden = useHiddenDatasheetSources()
  const factions = useQuery(factionIndexQuery())
  const { mutate: setOwned } = useCollectionMutation()
  const want = useCollectionWantedMutation()
  const folded = readFolded(useStoredValue(FOLDED_KEY))
  const [removing, setRemoving] = useState<Datasheet | null>(null)
  const [linking, setLinking] = useState<Datasheet | null>(null)
  // A page the server drew cannot know the screen, so it hydrates as the desktop's.
  const [firstCount] = useState(useMediaQuery('(width < 40rem)') ? FIRST_PHONE_ROWS : FIRST_ROWS)
  // Every datasheet of every army: read again only when the books change, not on each count.
  const { datasheets, armySheets } = useMemo(() => {
    const presentations = new Map((factions.data?.factions ?? []).map((entry) => [entry.id, entry]))
    const sheets = new Map<string, Datasheet>(
      [...collectionDatasheets(units.data ?? [])].map(([id, sheet]) => [
        id,
        { ...sheet, presentation: presentations.get(sheet.catalogueId) },
      ]),
    )
    const named = [...sheets.values()].toSorted((a, b) => a.name.localeCompare(b.name))
    return { datasheets: sheets, armySheets: groupBy(named, (sheet) => sheet.catalogueId) }
  }, [units.data, factions.data])
  const addable = useMemo(() => {
    const owned = new Set(collection.data)
    return pickable(units.data, (id) => owned.has(id))
  }, [units.data, collection.data])
  const wantable = useMemo(() => pickable(units.data, (id) => Boolean(wishes.data?.[id])), [units.data, wishes.data])
  if (!me) return <SignInRequired title="Your collection" explanation="Sign in to keep track of the models you own." next="/collection" />

  const presentation = (catalogueId: string) => factions.data?.factions.find((entry) => entry.id === catalogueId)
  const owned = new Set(collection.data ?? [])
  const wanted = wishes.data ?? {}
  const countOf = (entryId: string) => counts.data?.[entryId] ?? 1
  const usable = usableDatasheets(owned, countsAs.data ?? {})

  const armies = new Map<string, Army>()
  const armyOf = (sheet: Datasheet) => {
    const existing = armies.get(sheet.catalogueId)
    if (existing) return existing
    const army: Army = {
      catalogueId: sheet.catalogueId,
      faction: sheet.faction,
      presentation: sheet.presentation,
      entries: [],
      wishes: [],
      suggestions: [],
    }
    armies.set(sheet.catalogueId, army)
    return army
  }
  for (const id of new Set([...owned, ...Object.keys(wanted)])) {
    const sheet = datasheets.get(id)
    if (!sheet) continue
    if (owned.has(id)) armyOf(sheet).entries.push(sheet)
    // The army's wishlist lists every datasheet wanted, those on the shelf too, so the player can shop from one list.
    if (wanted[id])
      armyOf(sheet).wishes.push({ sheet, wanted: wanted[id], onShelf: !owned.has(id) ? 0 : counts.isPending ? null : countOf(id) })
  }
  // Suggestions leave out what the player can already field or already wants; a datasheet several sources name shows once, from the first.
  const suggestible = (sheet: Datasheet) => showsOptionalDatasheet(sheet, hidden) && !usable.has(sheet.id) && !wanted[sheet.id]
  const suggested = new Set<string>()
  for (const { entryId, battles } of fielded.data ?? []) {
    const sheet = datasheets.get(entryId)
    if (!sheet || !suggestible(sheet)) continue
    suggested.add(entryId)
    armyOf(sheet).suggestions.push({ sheet, from: 'battles', battles })
  }
  // The player's own rosters' datasheets come ahead of those other players' lists field.
  const fromRosters = [
    ...(yours.data ?? []).map((row) => ({ ...row, from: 'yours' as const })),
    ...(popular.data ?? []).map((row) => ({ ...row, from: 'players' as const })),
  ]
  for (const { entryId, catalogueId, rosters, of, from } of fromRosters) {
    const base = datasheets.get(entryId)
    const army = presentation(catalogueId)
    if (!base || !army || !suggestible(base) || suggested.has(entryId)) continue
    suggested.add(entryId)
    // A datasheet many armies share is suggested as part of the army that fields it.
    const sheet = { ...base, catalogueId: army.id, faction: army.displayName, presentation: army }
    armyOf(sheet).suggestions.push({ sheet, from, rosters, of })
  }
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name)
  // Armies with models on the shelf lead; those only wanted or suggested follow.
  const sortedArmies = [...armies.values()]
    .map((army) => ({ ...army, entries: army.entries.toSorted(byName), wishes: army.wishes.toSorted((a, b) => byName(a.sheet, b.sheet)) }))
    .toSorted((a, b) => Number(!a.entries.length) - Number(!b.entries.length) || a.faction.localeCompare(b.faction))

  const firstRows = new Set(
    sortedArmies.flatMap((army) => (folded.has(army.catalogueId) ? [] : army.entries.map((sheet) => sheet.id))).slice(0, firstCount),
  )

  const countsPending = counts.isPending || progress.isPending
  const retired = [...new Set([...owned, ...Object.keys(wanted)])].filter((id) => !datasheets.has(id))
  const totals = (entryIds: readonly string[]) =>
    entryIds.reduce(
      (total, entryId) => {
        const ownedModels = countOf(entryId)
        const { built, painted } = boundedProgress(ownedModels, progress.data?.[entryId] ?? { built: 0, painted: 0 })
        return { owned: total.owned + ownedModels, built: total.built + built, painted: total.painted + painted }
      },
      { owned: 0, built: 0, painted: 0 },
    )
  const shelf = totals([...owned])
  const modelsOf = (army: Army) => army.entries.reduce((models, sheet) => models + countOf(sheet.id), 0)
  const shelved = sortedArmies
    .filter((army) => army.entries.length)
    .toSorted((one, other) => modelsOf(other) - modelsOf(one))
    .flatMap((army) => army.presentation ?? [])
  const exchanged = new Map<string, ShelfEntry>()
  for (const id of new Set([...owned, ...Object.keys(wanted)]))
    exchanged.set(id, {
      models: owned.has(id) ? countOf(id) : 0,
      built: progress.data?.[id]?.built ?? 0,
      painted: progress.data?.[id]?.painted ?? 0,
      wanted: wanted[id] ?? 0,
      countsAs: countsAs.data?.[id],
    })
  const pending = collection.isPending || units.isPending
  // A datasheet added to a folded army would otherwise land out of sight.
  const showArmyOf = (entryId: string) => {
    const sheet = datasheets.get(entryId)
    if (sheet) setArmyOpen(sheet.catalogueId, true)
  }
  const add = (entryId: string) => {
    setOwned({ entryId, owned: true })
    showArmyOf(entryId)
    advanceOnboarding('collection', 'collection-add', 'collection-counts')
  }
  const wish = (entryId: string) => {
    void want.mutateAsync({ entryId, wanted: 1 }).catch(() => undefined)
    showArmyOf(entryId)
  }
  return (
    <main className="w-full">
      <PageHeader
        icon={Boxes}
        listed={shelved}
        title="Collection"
        description="The models on your shelf, from sprue to painted, counted by datasheet, with those you want under each. Add them here or from any datasheet’s page."
        actions={<CollectionExchange sheets={[...datasheets.values()]} current={exchanged} />}
        help={<GuideHelp task="collection">Collection guide</GuideHelp>}
      />
      <PageContent className="space-y-8">
        <div className="space-y-4">
          {owned.size ? (
            // First under the page's header, so on a phone it sits on the header's bottom rule rather than drawing a second one under it.
            <section aria-label="Your shelf" className="phone-bleed space-y-3 border-y border-edge pb-3 max-sm:-mt-4 max-sm:border-t-0">
              {/* Columns sized by the text, so large text stacks the stages instead of pushing the page sideways. */}
              <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,5rem),1fr))] divide-x divide-edge">
                <Stage
                  label="Owned"
                  value={pending ? null : shelf.owned}
                  detail={pending ? null : countLabel(owned.size, 'datasheet')}
                  tally="models"
                />
                <Stage label="Built" value={pending || progress.isPending ? null : shelf.built} detail={share(shelf.built, shelf.owned)} />
                <Stage
                  label="Painted"
                  value={pending || progress.isPending ? null : shelf.painted}
                  detail={share(shelf.painted, shelf.owned)}
                />
              </dl>
              <div className="bleed-px-1">{pending || progress.isPending ? <Skeleton className="h-1.5" /> : <ShelfLine {...shelf} />}</div>
            </section>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <div data-onboarding="collection-add" className="w-full sm:w-72">
              <UnitPicker
                ariaLabel="Add a datasheet to your collection"
                className="w-full"
                popupClassName="min-w-[min(22rem,var(--available-width))]"
                placeholder="Add a datasheet…"
                searchPlaceholder="Search datasheets…"
                loading={units.isPending}
                onUnitChange={(_, entryId) => add(entryId)}
                index={addable}
              />
            </div>
            <div data-onboarding="collection-wishlist" className="w-full sm:w-72">
              <UnitPicker
                ariaLabel="Add a datasheet to your wishlist"
                className="w-full"
                popupClassName="min-w-[min(22rem,var(--available-width))]"
                placeholder="Want a datasheet…"
                searchPlaceholder="Search datasheets…"
                loading={units.isPending}
                onUnitChange={(_, entryId) => wish(entryId)}
                index={wantable}
              />
            </div>
          </div>
        </div>

        {pending ? (
          <div className="space-y-4">
            <Skeleton className="h-40" />
            <Skeleton className="h-40" />
          </div>
        ) : !sortedArmies.length && !retired.length ? (
          <PageState
            headingLevel={2}
            icon={Boxes}
            title="Your shelf is empty"
            explanation="Search for a datasheet above, or add one from its page, then set how many models you have."
          />
        ) : (
          <div>
            {sortedArmies.map((army) => {
              const ownedHere = army.entries.map((sheet) => sheet.id)
              const wantedHere = army.wishes.reduce((sum, { wanted: models }) => sum + models, 0)
              const wantedOnly = army.wishes.filter(({ sheet }) => !owned.has(sheet.id)).length
              const open = !folded.has(army.catalogueId)
              return (
                <section
                  key={army.catalogueId}
                  aria-label={army.faction}
                  className={`@container/army space-y-5 ${open ? 'mb-14' : 'mb-6'}`}
                >
                  <ArmyHeader
                    name={army.faction}
                    faction={army.presentation}
                    detail={
                      ownedHere.length
                        ? countLabel(ownedHere.length, 'datasheet')
                        : wantedOnly
                          ? `${countLabel(wantedOnly, 'datasheet')} wanted`
                          : undefined
                    }
                    totals={{ ...(ownedHere.length ? totals(ownedHere) : {}), ...(wantedHere ? { wanted: wantedHere } : {}) }}
                    pending={countsPending}
                    fold={{ open, onOpenChange: (next) => setArmyOpen(army.catalogueId, next) }}
                  />
                  {/* Columns start wide enough for a photo, a caption and a counter side by side; a card too narrow for that
                      wraps its details under the photo. */}
                  {open && army.entries.length ? (
                    <ul className="phone-bleed grid grid-cols-1 gap-x-6 @2xl/army:grid-cols-2 @[61rem]/army:grid-cols-3">
                      {army.entries.map((sheet) => (
                        <CollectionEntry
                          key={sheet.id}
                          sheet={sheet}
                          army={armySheets.get(sheet.catalogueId) ?? noSheets}
                          first={firstRows.has(sheet.id)}
                          models={counts.isPending ? null : countOf(sheet.id)}
                          built={countsPending ? null : (progress.data?.[sheet.id]?.built ?? 0)}
                          painted={countsPending ? null : (progress.data?.[sheet.id]?.painted ?? 0)}
                          wanted={wishes.isPending ? null : (wanted[sheet.id] ?? 0)}
                          photos={photos.data?.[sheet.id]}
                          countsAs={countsAs.data?.[sheet.id]}
                          onCountsAs={setLinking}
                          onRemove={setRemoving}
                        />
                      ))}
                    </ul>
                  ) : null}
                  {open && (army.wishes.length || army.suggestions.length) ? (
                    <ArmyFold
                      army={army}
                      wishes={army.wishes}
                      suggestions={army.suggestions}
                      openByDefault={!army.entries.length}
                      onAdd={add}
                      onWant={wish}
                    />
                  ) : null}
                </section>
              )
            })}
            {retired.length ? (
              <section aria-label="Retired datasheets" className="mb-14">
                <SectionHeading title="No longer in the rules" count={retired.length} />
                <ul className="phone-bleed divide-y divide-edge border-y border-edge">
                  {retired.map((entryId) => (
                    <li key={entryId} className="flex min-h-12 flex-wrap items-center gap-2 bleed-px-1 py-1.5 text-sm text-dim">
                      <span className="min-w-0 flex-1">A datasheet from earlier rules</span>
                      {/* A retired wish keeps its counter and its move to the shelf, as models bought for it still arrive. */}
                      {wanted[entryId] ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs text-info">Wanted</span>
                          <WantedCounter
                            entryId={entryId}
                            wanted={wanted[entryId]}
                            label="wanted models of this datasheet"
                            inputLabel="Models of this datasheet wanted"
                          />
                          <WishToCollection
                            entryId={entryId}
                            name="this datasheet"
                            wanted={wanted[entryId]}
                            onShelf={owned.has(entryId) ? (counts.isPending ? null : countOf(entryId)) : 0}
                          />
                        </div>
                      ) : null}
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="text-faint hover:text-destructive"
                        aria-label={
                          owned.has(entryId) ? 'Remove this datasheet from your collection' : 'Remove this datasheet from your wishlist'
                        }
                        onClick={() =>
                          owned.has(entryId)
                            ? setRemoving({ id: entryId, slug: entryId, name: 'this datasheet', catalogueId: '', faction: '' })
                            : void want.mutateAsync({ entryId, wanted: 0 }).catch(() => undefined)
                        }
                      >
                        <Trash2 />
                      </Button>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
            <HobbyKitCard
              title="Print your hobby gear"
              description="A free, open-source companion to Praetorium for your 3D printer."
              links={[
                { label: 'Army holders', to: '/holders' },
                { label: 'Spray trays', to: '/spray-tray' },
                { label: 'Paint racks', to: '/paint-racks' },
              ]}
            />
          </div>
        )}
      </PageContent>
      <RemoveFromCollection datasheet={removing} onClose={() => setRemoving(null)} />
      <CountsAsDialog
        datasheet={linking}
        candidates={linking ? (armySheets.get(linking.catalogueId) ?? []).filter((other) => other.id !== linking.id) : []}
        onClose={() => setLinking(null)}
      />
    </main>
  )
}

/**
 * A unit only VS Data defines (`vs`) is the simulator's alone, and a download saved before the collection had its own list
 * still reads the simulator's shelves (`collectionUnits`).
 */
const pickable = (books: Awaited<ReturnType<typeof collectionUnits>> = [], leaveOut: (entryId: string) => boolean) =>
  books.map((book) => ({ ...book, units: book.units.filter((unit) => !unit.vs && !leaveOut(unit.id)) }))

const share = (part: number, whole: number) => (whole ? percentLabel(part / whole) : null)

function Stage({ label, value, detail, tally }: { label: string; value: number | null; detail: string | null; tally?: string }) {
  return (
    <div className="min-w-0 px-3 pt-3 first:pl-1 max-sm:first:pl-(--phone-bleed) max-sm:last:pr-(--phone-bleed)">
      <dt className="eyebrow">{label}</dt>
      <dd className="mt-1 flex flex-wrap items-baseline gap-x-2">
        {value === null ? (
          <Skeleton className="h-8 w-10" aria-label={`Loading ${label.toLowerCase()}`} />
        ) : (
          <span key={value} data-tally={tally} className="figure animate-figure text-3xl leading-none text-bone motion-reduce:animate-none">
            {value}
          </span>
        )}
        {detail ? <span className="text-xs text-dim">{detail}</span> : null}
      </dd>
    </div>
  )
}
