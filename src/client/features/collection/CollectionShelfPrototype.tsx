/**
 * PROTOTYPE, throwaway: three layouts for the owned shelf on /collection, switched with `?variant=`.
 * Question: how should the shelf look when it is more spacious and leads with the player's photos?
 * Only the owned armies change; the shelf summary, wishlist and suggestions keep today's layout.
 */
import { useQuery } from '@tanstack/react-query'
import { useNavigate, useRouterState } from '@tanstack/react-router'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect, type ReactNode } from 'react'
import { collectionPhotoPath } from '../../../contracts/collection'
import { DisclosureChevron } from '../../components/DisclosureChevron'
import { FactionReferenceLink } from '../../components/FactionReferenceLink'
import { collectionPhotosQuery } from '../../queries'
import { countLabel } from '../../text'
import { ArmyHeader } from './ArmyHeader'
import { CollectionCountsAs } from './CollectionCountsAs'
import { CollectionEntryCounts } from './CollectionEntryCounts'
import { CollectionCard, CollectionCardGrid } from './CollectionCard'
import { CollectionPhoto } from './CollectionPhoto'
import type { Datasheet } from './CollectionWishlist'
import { ShelfLine } from './ShelfLine'

type Totals = { owned: number; built: number; painted: number }

export type ShelfProps = {
  armies: { sheets: Datasheet[]; first: Datasheet }[]
  armySheets: Map<string, Datasheet[]>
  pending: boolean
  totalsOf: (entryIds: readonly string[]) => Totals
  menu: (sheet: Datasheet) => ReactNode
}

export const VARIANTS = [
  { key: 'today', name: 'Today' },
  { key: 'A', name: 'Gallery tiles' },
  { key: 'B', name: 'Roomy rows' },
  { key: 'C', name: 'Army showcase' },
  { key: 'D', name: 'Big photos, counters shown' },
] as const

export function useShelfVariant() {
  return useRouterState({ select: (state) => (state.location.search as { variant?: string }).variant }) ?? 'today'
}

export function PrototypeShelf({ variant, ...props }: ShelfProps & { variant: string }) {
  return (
    <div className={variant === 'today' ? 'space-y-8' : 'space-y-14'}>
      {props.armies.map((army) => (
        <section key={army.first.catalogueId} aria-label={army.first.faction} className="@container/army space-y-5">
          <ArmyHeader
            name={army.first.faction}
            faction={army.first.presentation}
            datasheets={army.sheets.length}
            totals={props.totalsOf(army.sheets.map((sheet) => sheet.id))}
            pending={props.pending}
          />
          {variant === 'A' ? (
            <GalleryTiles {...props} sheets={army.sheets} />
          ) : variant === 'B' ? (
            <RoomyRows {...props} sheets={army.sheets} />
          ) : variant === 'C' ? (
            <ArmyShowcase {...props} sheets={army.sheets} />
          ) : variant === 'D' ? (
            <BigPhotos {...props} sheets={army.sheets} />
          ) : (
            <Today {...props} sheets={army.sheets} />
          )}
        </section>
      ))}
    </div>
  )
}

type ArmyProps = ShelfProps & { sheets: Datasheet[] }

function SheetLink({ sheet, className }: { sheet: Datasheet; className?: string }) {
  return (
    <FactionReferenceLink
      to="/factions/$catalogueId/datasheets/$entryId"
      params={{ catalogueId: sheet.catalogueId, entryId: sheet.slug }}
      className={className ?? 'text-[0.9375rem] font-semibold text-bone underline-offset-4 hover:text-info hover:underline'}
    >
      {sheet.name}
    </FactionReferenceLink>
  )
}

function Line({ sheet, pending, totalsOf }: ArmyProps & { sheet: Datasheet }) {
  return pending ? null : <ShelfLine {...totalsOf([sheet.id])} />
}

/** Today's rows, for comparison. */
function Today(props: ArmyProps) {
  return (
    <CollectionCardGrid className="border-t-0">
      {props.sheets.map((sheet) => (
        <CollectionCard
          key={sheet.id}
          data-unit={sheet.name}
          name={sheet.name}
          sheet={sheet}
          photo={<CollectionPhoto entryId={sheet.id} name={sheet.name} army={props.armySheets.get(sheet.catalogueId)} />}
          action={props.menu(sheet)}
        >
          <Line {...props} sheet={sheet} />
          <CollectionEntryCounts entryId={sheet.id} name={sheet.name} />
          <CollectionCountsAs entryId={sheet.id} candidates={props.armySheets.get(sheet.catalogueId) ?? []} />
        </CollectionCard>
      ))}
    </CollectionCardGrid>
  )
}

/** A: each datasheet is its photo, with the name and shelf line under it; the counters fold away under the figures. */
function GalleryTiles(props: ArmyProps) {
  return (
    <ul className="grid grid-cols-1 gap-x-5 gap-y-8 @md/army:grid-cols-2 @3xl/army:grid-cols-3">
      {props.sheets.map((sheet) => {
        const totals = props.totalsOf([sheet.id])
        return (
          <li key={sheet.id} data-unit={sheet.name} className="@container/card flex flex-col gap-2.5">
            <CollectionPhoto entryId={sheet.id} name={sheet.name} army={props.armySheets.get(sheet.catalogueId)} look="tile" />
            <div className="flex items-start gap-2">
              <span className="min-w-0 flex-1 break-words">
                <SheetLink sheet={sheet} className="text-base font-semibold text-bone underline-offset-4 hover:text-info hover:underline" />
                {props.pending ? null : (
                  <span className="mt-0.5 block text-xs text-dim">
                    {totals.owned} owned · {totals.built} built · {totals.painted} painted
                  </span>
                )}
              </span>
              {props.menu(sheet)}
            </div>
            <Line {...props} sheet={sheet} />
            <details className="group">
              <summary className="flex cursor-pointer list-none items-center gap-1 text-xs text-dim hover:text-bone">
                <DisclosureChevron /> Update counts
              </summary>
              <div className="mt-2 space-y-2">
                <CollectionEntryCounts entryId={sheet.id} name={sheet.name} />
                <CollectionCountsAs entryId={sheet.id} candidates={props.armySheets.get(sheet.catalogueId) ?? []} />
              </div>
            </details>
          </li>
        )
      })}
    </ul>
  )
}

/** B: today's rows given room: a large photo beside each datasheet, its counters always in reach, one row per line. */
function RoomyRows(props: ArmyProps) {
  return (
    <ul className="grid grid-cols-1 divide-y divide-edge border-b border-edge @4xl/army:grid-cols-2 @4xl/army:gap-x-8 @4xl/army:divide-y-0">
      {props.sheets.map((sheet) => (
        <li key={sheet.id} data-unit={sheet.name} className="@container/card py-5 @4xl/army:border-b @4xl/army:border-edge">
          {/* The counters sit beside the photo when the row is wide enough, and under photo and name on a phone. */}
          <div className="grid grid-cols-[auto_1fr] items-start gap-x-4 gap-y-4 @lg/card:gap-x-5">
            <div className="@lg/card:row-span-2">
              <CollectionPhoto entryId={sheet.id} name={sheet.name} army={props.armySheets.get(sheet.catalogueId)} look="square" />
            </div>
            <div className="flex min-w-0 flex-col gap-3">
              <div className="flex items-start gap-2">
                <span className="min-w-0 flex-1 break-words">
                  <SheetLink sheet={sheet} className="text-base font-semibold text-bone underline-offset-4 hover:text-info hover:underline" />
                </span>
                {props.menu(sheet)}
              </div>
              <Line {...props} sheet={sheet} />
            </div>
            <div className="col-span-2 space-y-2 @lg/card:col-span-1 @lg/card:col-start-2">
              <CollectionEntryCounts entryId={sheet.id} name={sheet.name} />
              <CollectionCountsAs entryId={sheet.id} candidates={props.armySheets.get(sheet.catalogueId) ?? []} />
            </div>
          </div>
        </li>
      ))}
    </ul>
  )
}

/** C: the army's photos lead as a strip under its heading, captioned by datasheet; the rows beneath keep today's counters. */
function ArmyShowcase(props: ArmyProps) {
  const { data: photos } = useQuery(collectionPhotosQuery())
  const shots = props.sheets.flatMap((sheet) => (photos?.[sheet.id] ?? []).map((photoId) => ({ photoId, sheet })))
  return (
    <div className="space-y-5">
      {shots.length ? (
        <ul className="-mx-1 flex snap-x gap-3 overflow-x-auto px-1 pb-2" aria-label={`Photos of your ${props.sheets[0]?.faction}`}>
          {shots.map(({ photoId, sheet }) => (
            <li key={photoId} className="w-64 shrink-0 snap-start @3xl/army:w-80">
              <figure className="space-y-1.5">
                <img
                  src={collectionPhotoPath(photoId)}
                  alt=""
                  loading="lazy"
                  className="aspect-[4/3] w-full rounded-xl border border-edge bg-sunken object-cover"
                />
                <figcaption className="truncate text-xs text-dim">{sheet.name}</figcaption>
              </figure>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-dim">No photos of this army yet. Add them from a datasheet’s photo.</p>
      )}
      <CollectionCardGrid className="border-t-0 @xl/army:gap-x-8">
        {props.sheets.map((sheet) => (
          <CollectionCard
            key={sheet.id}
            data-unit={sheet.name}
            name={sheet.name}
            sheet={sheet}
            className="gap-3 py-4"
            photo={<CollectionPhoto entryId={sheet.id} name={sheet.name} army={props.armySheets.get(sheet.catalogueId)} />}
            action={props.menu(sheet)}
            description={countLabel((photos?.[sheet.id] ?? []).length, 'photo')}
          >
            <Line {...props} sheet={sheet} />
            <CollectionEntryCounts entryId={sheet.id} name={sheet.name} />
            <CollectionCountsAs entryId={sheet.id} candidates={props.armySheets.get(sheet.catalogueId) ?? []} />
          </CollectionCard>
        ))}
      </CollectionCardGrid>
    </div>
  )
}

/** D: A's large photos with B's counters always on screen; a datasheet without a photo gets a short add strip instead of an empty frame. */
function BigPhotos(props: ArmyProps) {
  return (
    <ul className="grid grid-cols-1 gap-x-6 @xl/army:grid-cols-2 @3xl/army:grid-cols-3">
      {props.sheets.map((sheet) => (
        <li key={sheet.id} data-unit={sheet.name} className="@container/card flex flex-col gap-3 border-b border-edge pt-2 pb-6 @xl/army:pt-4">
          <CollectionPhoto entryId={sheet.id} name={sheet.name} army={props.armySheets.get(sheet.catalogueId)} look="tile" />
          <div className="flex items-start gap-2">
            <span className="min-w-0 flex-1 break-words">
              <SheetLink sheet={sheet} className="text-base font-semibold text-bone underline-offset-4 hover:text-info hover:underline" />
            </span>
            {props.menu(sheet)}
          </div>
          <Line {...props} sheet={sheet} />
          <CollectionEntryCounts entryId={sheet.id} name={sheet.name} />
          <CollectionCountsAs entryId={sheet.id} candidates={props.armySheets.get(sheet.catalogueId) ?? []} />
        </li>
      ))}
    </ul>
  )
}

/** PROTOTYPE switcher: arrows or ← → cycle the variants and write `?variant=` so a link opens the same one. Hidden in production. */
export function PrototypeSwitcher({ current }: { current: string }) {
  const navigate = useNavigate()
  const index = Math.max(
    0,
    VARIANTS.findIndex((variant) => variant.key === current),
  )
  const go = (step: number) => {
    const next = VARIANTS[(index + step + VARIANTS.length) % VARIANTS.length]!
    void navigate({ to: '.', search: { variant: next.key } as never, replace: true, resetScroll: false })
  }
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (target?.closest('input, textarea, [contenteditable]')) return
      if (event.key === 'ArrowLeft') go(-1)
      if (event.key === 'ArrowRight') go(1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })
  if (import.meta.env.PROD) return null
  const variant = VARIANTS[index]!
  return (
    <div className="fixed bottom-20 left-1/2 z-50 flex -translate-x-1/2 items-center gap-1 rounded-full bg-[#f5e663] px-2 py-1 text-sm font-semibold text-black shadow-lg lg:bottom-6">
      <button type="button" aria-label="Previous variant" className="rounded-full p-1 hover:bg-black/10" onClick={() => go(-1)}>
        <ChevronLeft className="size-4" />
      </button>
      <span className="px-2">
        {variant.key} ({variant.name})
      </span>
      <button type="button" aria-label="Next variant" className="rounded-full p-1 hover:bg-black/10" onClick={() => go(1)}>
        <ChevronRight className="size-4" />
      </button>
    </div>
  )
}
