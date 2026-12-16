import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { collectionDatasheets } from '../../../core/collection'
import { rosterReadiness, type RosterReadiness as Readiness } from '../../../core/collectionReadiness'
import {
  collectionCountsQuery,
  collectionCountsAsQuery,
  collectionProgressQuery,
  collectionWishesQuery,
  combatUnitsQuery,
} from '../../queries'
import { useCollectionWantedMutation } from '../../useCollection'
import { useHydrated } from '../../useClientValue'
import { countLabel } from '../../text'
import { DisclosureChevron } from '../../components/DisclosureChevron'

type Row = Readiness['datasheets'][number]

/** Each step left, coloured the same in the bar, its legend and a row's chips, so a colour always means one step. */
const STEPS = [
  { key: 'short', label: 'short', text: 'text-rust', border: 'border-rust', fill: 'bg-rust' },
  { key: 'toBuild', label: 'to build', text: 'text-discarded', border: 'border-discarded', fill: 'bg-discarded' },
  { key: 'toPaint', label: 'to paint', text: 'text-info', border: 'border-info', fill: 'bg-info' },
] as const

/** The reader's own collection against this roster, closed until asked for; it never changes points or legality. */
export function RosterReadiness({
  units,
  list = false,
}: {
  units: readonly { entryId: string; name: string; models: number }[]
  /** Headed like the shelves above it when the roster is read as a list. */
  list?: boolean
}) {
  const counts = useQuery(collectionCountsQuery())
  const progress = useQuery(collectionProgressQuery())
  const wishes = useQuery(collectionWishesQuery())
  const countsAs = useQuery(collectionCountsAsQuery())
  const wanted = useCollectionWantedMutation()
  const linked = Object.keys(countsAs.data ?? {}).length > 0
  // Only borrowed models need names from outside the roster.
  const sheets = useQuery({ ...combatUnitsQuery(), enabled: linked, select: collectionDatasheets })
  // A launch from saved state has these before the server's page does, so the section waits for hydration.
  const hydrated = useHydrated()
  if (!hydrated || !counts.data || !progress.data || !wishes.data || !countsAs.data) return null
  const readiness = rosterReadiness(units, { counts: counts.data, progress: progress.data, wishes: wishes.data, countsAs: countsAs.data })
  // Wishes are totals, so each short datasheet is raised to what it lacks, never added to.
  const unwished = readiness.datasheets.filter((row) => row.short > row.wanted)
  const toWish = unwished.reduce((sum, row) => sum + row.short - row.wanted, 0)
  return (
    <ReadinessSection
      readiness={readiness}
      empty={!Object.keys(counts.data).length}
      list={list}
      nameOf={(entryId) => sheets.data?.get(entryId)?.name}
      wish={
        toWish
          ? {
              count: toWish,
              pending: wanted.isPending,
              add: () => {
                for (const row of unwished) wanted.mutate({ entryId: row.entryId, wanted: row.short })
              },
            }
          : undefined
      }
    />
  )
}

/** The section from a collection already counted against the roster, as the home showcase draws a made-up one. */
export function ReadinessSection({
  readiness,
  empty,
  list = false,
  nameOf,
  wish,
  defaultOpen,
}: {
  readiness: Readiness
  /** Nothing counted in the collection at all. */
  empty: boolean
  list?: boolean
  /** The name of a datasheet outside the roster whose models count as one in it. */
  nameOf: (entryId: string) => string | undefined
  /** Raises each short datasheet's wish to what it lacks. */
  wish?: { count: number; pending: boolean; add: () => void }
  defaultOpen?: boolean
}) {
  const pending = readiness.datasheets.filter((row) => row.short || row.toBuild || row.toPaint)
  const ready = readiness.datasheets.filter((row) => !row.short && !row.toBuild && !row.toPaint)
  return (
    // On a phone its rules run to the screen's edges with its text kept on the gutter, and the last shelf's rule, which
    // reaches them too, is its top rule rather than a second one a few pixels below.
    <Collapsible
      render={<section aria-label="Your collection" data-roster-readiness />}
      defaultOpen={defaultOpen}
      className="phone-bleed border-t border-edge bleed-px-0 pt-1.5 max-sm:border-t-0"
    >
      {/* The whole row opens the section, since players tap the heading or the summary as often as the chevron. Its visible
          text names the button, so the summary is read with it. */}
      <h2 className={list ? 'eyebrow text-dim' : 'rubric'}>
        <CollapsibleTrigger className={`group flex w-full items-center gap-1 text-left hover:text-bone ${list ? 'py-0.5' : 'py-1.5'}`}>
          {/* The chevron keeps the footprint of the icon button it used to sit in, so the row lines up as before. */}
          <span className="-ml-1.5 flex size-6 shrink-0 items-center justify-center">
            <DisclosureChevron />
          </span>
          <span className="mr-auto">Your collection</span>
          <span className="ml-3 font-sans text-xs font-normal tracking-normal text-dim normal-case" data-readiness-summary>
            {empty ? 'Not counted yet' : summary(readiness)}
          </span>
        </CollapsibleTrigger>
      </h2>
      {empty ? null : <ReadinessBar readiness={readiness} />}
      <CollapsibleContent>
        <div className="space-y-2 pt-1 pb-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <p className="mr-auto text-xs text-dim">
              <Link to="/docs/$docId" params={{ docId: 'copy-and-share' }} hash="your-collection" className="text-info underline">
                How models are counted
              </Link>
              {' · '}
              <Link to="/collection" className="text-info underline">
                Count your models
              </Link>
            </p>
            {wish ? (
              <Button variant="outline" size="xs" disabled={wish.pending} onClick={wish.add}>
                Add {wish.count} to wishlist
              </Button>
            ) : null}
          </div>
          <ul className="phone-bleed divide-y divide-edge border border-edge max-sm:border-x-0">
            {pending.map((row) => (
              <ReadinessRow key={row.entryId} row={row} nameOf={nameOf} />
            ))}
            {ready.length ? <ReadyRows rows={ready} more={pending.length > 0} nameOf={nameOf} /> : null}
          </ul>
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}

/** The bar's legend under it names every step left, so the summary only says how far the painting has got. */
function summary(readiness: Readiness) {
  if (!readiness.short && !readiness.toBuild && !readiness.toPaint) return 'Ready to field'
  return `${readiness.painted} of ${countLabel(readiness.needed, 'model')} painted`
}

/** The roster's models from painted to missing, so the closed section shows how far it is from the table without opening. */
function ReadinessBar({ readiness }: { readiness: Readiness }) {
  const segments = [
    { key: 'painted', label: 'painted', models: readiness.painted, fill: 'bg-achieved', text: 'text-achieved' },
    ...STEPS.toReversed().map((step) => ({ ...step, models: readiness[step.key] })),
  ].filter((segment) => segment.models > 0)
  return (
    <div className="pb-1.5 pl-[1.125rem]" data-readiness-bar>
      <div aria-hidden className="flex h-1.5 overflow-hidden bg-sunken">
        {segments.map((segment) => (
          <span key={segment.key} className={segment.fill} style={{ width: `${(segment.models / readiness.needed) * 100}%` }} />
        ))}
      </div>
      <p className="mt-1 flex flex-wrap gap-x-3 text-2xs text-dim">
        {segments.map((segment) => (
          <span key={segment.key} className="inline-flex items-center gap-1">
            <span aria-hidden className={`size-1.5 ${segment.fill}`} />
            {segment.models} {segment.label}
          </span>
        ))}
      </p>
    </div>
  )
}

function Chip({ className, children }: { className: string; children: string }) {
  return <span className={`border px-1.5 py-0.5 text-xs whitespace-nowrap ${className}`}>{children}</span>
}

/** One line a datasheet: its name and the steps it has left, with the counts behind them a tap away. */
function ReadinessRow({ row, nameOf }: { row: Row; nameOf: (entryId: string) => string | undefined }) {
  const steps = STEPS.filter((step) => row[step.key])
  return (
    <Collapsible render={<li data-readiness-unit={row.name} />}>
      {/* The name keeps a readable width and the chips drop below it instead, so a long name with three steps never breaks
          into a column of syllables on a narrow phone. */}
      <CollapsibleTrigger className="flex w-full flex-wrap items-center gap-x-2 gap-y-1 bleed-px-3 py-2 text-left text-sm hover:bg-raised">
        <DisclosureChevron className="-ml-1" />
        <span className="min-w-32 flex-1 font-semibold break-words text-bone">
          {row.name}
          {row.units > 1 ? <span className="ml-1 text-xs font-normal text-dim normal-case">× {row.units}</span> : null}
        </span>
        <span className="ml-auto flex flex-wrap justify-end gap-1">
          {/* A ready row sits under the fold's own Ready line, so it needs no chip of its own. */}
          {steps.map((step) => (
            <Chip key={step.key} className={`${step.border} ${step.text}`}>
              {`${row[step.key]} ${step.label}`}
            </Chip>
          ))}
        </span>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="space-y-0.5 bg-panel pt-1 pr-[max(--spacing(3),var(--phone-bleed,0px))] pb-2 pl-[calc(max(--spacing(3),var(--phone-bleed,0px))+--spacing(6))] text-xs text-dim">
          <p className="readout">
            {row.needed} needed · {row.owned} owned · {row.built} built · {row.painted} painted
          </p>
          {row.from.length ? (
            <p data-readiness-from>
              {row.from.map(({ entryId, models }) => `${models} from your ${nameOf(entryId) ?? 'other datasheets'}`).join(' · ')}
            </p>
          ) : null}
          {row.wanted ? <p>{row.wanted} on your wishlist</p> : null}
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}

/** Datasheets with nothing left fold into one line, so the rows that need something stay in view. */
function ReadyRows({ rows, more, nameOf }: { rows: Row[]; more: boolean; nameOf: (entryId: string) => string | undefined }) {
  return (
    <Collapsible render={<li />}>
      <CollapsibleTrigger className="flex w-full items-center gap-2 bleed-px-3 py-2 text-left text-sm text-dim hover:bg-raised hover:text-bone">
        <DisclosureChevron className="-ml-1" />
        <span className="flex-1">
          {more ? `${countLabel(rows.length, 'more datasheet')} ready` : `All ${countLabel(rows.length, 'datasheet')} ready`}
        </span>
        <Chip className="border-achieved text-achieved">Ready</Chip>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <ul className="divide-y divide-edge border-t border-edge">
          {rows.map((row) => (
            <ReadinessRow key={row.entryId} row={row} nameOf={nameOf} />
          ))}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  )
}
