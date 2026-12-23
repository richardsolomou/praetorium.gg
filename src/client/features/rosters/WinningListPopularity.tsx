import { useQuery } from '@tanstack/react-query'
import { type ReactNode, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { listFamilyId } from '../../../core/catalogueEdition'
import { uniqueBy } from '../../../core/collections'
import { takenBy } from '../../../core/listPopularity'
import { DisclosureChevron } from '../../components/DisclosureChevron'
import { FactionReferenceLink } from '../../components/FactionReferenceLink'
import { useDateFormatting } from '../../dates'
import { type factionIndexQuery, type QueryData, tournamentUnitPagesQuery } from '../../queries'
import { countLabel, percentLabel } from '../../text'
import type { WinningList } from './WinningListsPage'

type Faction = NonNullable<QueryData<typeof factionIndexQuery>>['factions'][number]
type Page = { catalogueId: string; slug: string }
type SampledList = {
  list: WinningList
  faction?: Faction
  /** By slug, so a Detachment several chapters share is one, as the page's filter reads it. */
  detachments: readonly { slug: string; name: string; page?: Page | null }[]
}

/** Below this many lists one list moves a share by more than five points, so only the counts are shown. */
const SHARE_SAMPLE = 20
/** How many rows a table shows before the reader asks for the rest. */
const TABLE_ROWS = 10

/**
 * How often the lists on the page take each Detachment and, once they are all one faction's, each unit. The lists are
 * published top finishes, so this says what they hold and nothing about how well any of it does.
 */
export function WinningListPopularity({ sample }: { sample: readonly SampledList[] }) {
  const [open, setOpen] = useState(false)
  if (!sample.length) return null
  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      render={<section aria-label="Detachments and units taken" data-list-popularity={sample.length} />}
      className="mt-3 phone-bleed border-t border-edge"
    >
      <h3 className="rubric text-base">
        <CollapsibleTrigger className="flex min-h-11 w-full items-center gap-2 bleed-px-0 text-left hover:text-bone">
          <DisclosureChevron />
          <span className="mr-auto">Detachments and units taken</span>
          <span className="readout font-sans text-xs font-normal text-dim">in {countLabel(sample.length, 'list')}</span>
        </CollapsibleTrigger>
      </h3>
      <CollapsibleContent>
        <Popularity sample={sample} />
      </CollapsibleContent>
    </Collapsible>
  )
}

function Popularity({ sample }: { sample: readonly SampledList[] }) {
  const { date } = useDateFormatting()
  const factions = uniqueBy(sample, ({ list }) => listFamilyId(list))
  const only = factions.length === 1 ? factions[0]! : undefined
  const pages = useQuery({ ...tournamentUnitPagesQuery(only?.faction?.id ?? only?.list.catalogueId ?? ''), enabled: Boolean(only) }).data
  const played = sample.map(({ list }) => Date.parse(list.event.date)).toSorted((left, right) => left - right)
  const [first, last] = [date(played[0]!), date(played.at(-1)!)]
  const outdated = sample.filter(({ list }) => list.problem).length
  const of = sample.length
  const detachments = takenBy(sample, (entry) => entry.detachments.map((detachment) => ({ ...detachment, id: detachment.slug })))
  const units = only ? takenBy(sample, ({ list }) => list.datasheets) : []
  return (
    <div className="space-y-4 bleed-px-0 pb-5">
      <div className="space-y-1 text-xs text-dim">
        <p>
          Counted from the {countLabel(of, 'list')} below, played {first === last ? first : `${first} to ${last}`}
          {outdated ? `, ${outdated} of them no longer legal` : ''}. They are published top finishes, not every list played, so this shows
          what they take, not how well it does.
        </p>
        {of < SHARE_SAMPLE ? <p className="font-semibold text-bone">Small sample: too few lists to read as a trend.</p> : null}
      </div>
      <div className="grid grid-cols-1 items-start gap-x-8 gap-y-5 lg:grid-cols-2">
        <Shares
          label="Detachments"
          note={
            only
              ? 'A list can take more than one.'
              : 'Shares are of every list below, so they also depend on how many lists each faction has. A list can take more than one.'
          }
          of={of}
          rows={detachments.map(({ id, lists, taken, by }) => ({
            id,
            lists,
            name: taken.page ? (
              <FactionReferenceLink
                to="/factions/$catalogueId/detachments/$detachmentId"
                params={{ catalogueId: taken.page.catalogueId, detachmentId: taken.page.slug }}
                className={NAME_LINK}
              >
                {taken.name}
              </FactionReferenceLink>
            ) : (
              taken.name
            ),
            detail: only
              ? undefined
              : uniqueBy(by, ({ list }) => listFamilyId(list))
                  .map(({ faction }) => faction?.displayName)
                  .filter(Boolean)
                  .join(' · '),
          }))}
        />
        {only ? (
          <Shares
            label="Units"
            note="A list counts once, however many copies it takes."
            of={of}
            rows={units.map(({ id, lists, taken }) => {
              const page = pages?.[id]
              return {
                id,
                lists,
                name: page ? (
                  <FactionReferenceLink
                    to="/factions/$catalogueId/datasheets/$entryId"
                    params={{ catalogueId: page.catalogueId, entryId: page.slug }}
                    className={NAME_LINK}
                  >
                    {taken.name}
                  </FactionReferenceLink>
                ) : (
                  taken.name
                ),
              }
            })}
          />
        ) : (
          <div>
            <h4 className="eyebrow">Units</h4>
            <p className="mt-1 text-xs text-dim">Units are counted when the lists below are all from one faction.</p>
          </div>
        )}
      </div>
    </div>
  )
}

const NAME_LINK = 'underline decoration-runner-hi underline-offset-4 hover:text-info'

/** One share a row: the name, its share as a thin bar, and the count it rests on; the count alone for a small sample. */
function Shares({
  label,
  note,
  of,
  rows,
}: {
  label: string
  note: string
  of: number
  rows: readonly { id: string; lists: number; name: ReactNode; detail?: string }[]
}) {
  const [all, setAll] = useState(false)
  const shares = of >= SHARE_SAMPLE
  return (
    <div data-popularity={label}>
      <h4 className="eyebrow">{label}</h4>
      <p className="mt-0.5 text-xs text-dim">{note}</p>
      <ul className="mt-2 border-t border-edge">
        {(all ? rows : rows.slice(0, TABLE_ROWS)).map((row) => (
          <li key={row.id} className="border-b border-edge py-2 text-sm">
            <div className="flex items-baseline gap-3">
              <span className="min-w-0 flex-1 break-words text-bone">{row.name}</span>
              <span className="readout shrink-0 text-xs text-dim">
                {row.lists} of {of}
              </span>
              {shares ? (
                <span className="readout w-10 shrink-0 text-right font-semibold text-bone">{shareLabel(row.lists / of)}</span>
              ) : null}
            </div>
            {row.detail ? <p className="truncate text-xs text-dim">{row.detail}</p> : null}
            {shares ? (
              <span className="mt-1.5 block h-1 bg-edge" aria-hidden>
                <span className="block h-full bg-info" style={{ width: `${(row.lists / of) * 100}%` }} />
              </span>
            ) : null}
          </li>
        ))}
      </ul>
      {rows.length > TABLE_ROWS ? (
        <Button variant="link" size="sm" className="mt-1 px-0 text-info" onClick={() => setAll((shown) => !shown)}>
          {all ? 'Show fewer' : `Show all ${rows.length}`}
        </Button>
      ) : null}
    </div>
  )
}

/** A share a list does take never reads as none. */
const shareLabel = (share: number) => (share < 0.005 ? '<1%' : percentLabel(share))
