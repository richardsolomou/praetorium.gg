import { Bookmark, BookmarkPlus, PackagePlus, ScrollText, Swords, Users } from 'lucide-react'
import { type CSSProperties, type ReactNode, useState } from 'react'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { MAX_COLLECTION_MODELS } from '../../../core/collection'
import { DisclosureChevron } from '../../components/DisclosureChevron'
import { FactionReferenceLink } from '../../components/FactionReferenceLink'
import { ModelCounter } from '../../components/ModelCounter'
import { parseStored, readStoredValue, useStoredValue, writeStoredValue } from '../../storedValue'
import { countLabel } from '../../text'
import { useCollectionWantedMutation } from '../../useCollection'
import type { Datasheet } from './CollectionEntry'
import { WishToCollection } from './WishToCollection'

/** Rows sit two to a line once the army's shelf is wide enough for two columns of cards; each row draws its own rule
 * below, as a divider between grid items would cross both columns. */
const ROWS = 'phone-bleed grid grid-cols-1 gap-x-6 border-t border-edge @2xl/army:grid-cols-2'

export type Suggestion =
  | { sheet: Datasheet; from: 'battles'; battles: number }
  | { sheet: Datasheet; from: 'yours'; rosters: number; of: number }
  | { sheet: Datasheet; from: 'players'; rosters: number; of: number }

/** A datasheet the player wants more of, with how many are on their shelf already, or null while that is loading. */
export type Wish = { sheet: Datasheet; wanted: number; onShelf: number | null }

const FOLDS_KEY = 'praetorium:collection-suggestion-folds'
const foldsSchema = z.record(z.string(), z.boolean())
const readFolds = (raw: string | null) => parseStored(foldsSchema, raw) ?? {}

/** The most suggestions an army lists before the player asks for the rest, as the old page's shelves did. */
const SUGGESTIONS_SHOWN = 6

/**
 * An army's wishlist and suggestions fold into one line under its shelf, so the shelf shows only what is on it. Whether the
 * line is open is kept on the device, per army; until the player chooses, it opens only where it is all the army shows.
 */
export function ArmyFold({
  army,
  wishes,
  suggestions,
  openByDefault,
  onAdd,
  onWant,
}: {
  army: { catalogueId: string; faction: string }
  wishes: readonly Wish[]
  suggestions: readonly Suggestion[]
  openByDefault: boolean
  onAdd: (entryId: string) => void
  onWant: (entryId: string) => void
}) {
  const open = readFolds(useStoredValue(FOLDS_KEY))[army.catalogueId] ?? openByDefault
  const setOpen = (next: boolean) =>
    writeStoredValue(FOLDS_KEY, JSON.stringify({ ...readFolds(readStoredValue(FOLDS_KEY)), [army.catalogueId]: next }))
  const [all, setAll] = useState(false)
  const shown = all ? suggestions : suggestions.slice(0, SUGGESTIONS_SHOWN)
  const wanted = wishes.reduce((sum, wish) => sum + wish.wanted, 0)
  const title = wishes.length && suggestions.length ? 'Wishlist and suggestions' : wishes.length ? 'Wishlist' : 'Suggestions'
  const summary = [wishes.length ? `${wanted} wanted` : null, suggestions.length ? `${suggestions.length} suggested` : null]
    .filter(Boolean)
    .join(' · ')
  return (
    <Collapsible open={open} onOpenChange={setOpen} render={<div data-army-fold />} className="border-t border-edge">
      {/* The whole line opens the list, as the roster's own collection line does; its summary is read with the title. */}
      <h3 className="text-sm font-semibold">
        <CollapsibleTrigger className="group flex w-full flex-wrap items-center gap-x-1 py-2 text-left text-bone">
          <Lead>
            <DisclosureChevron />
          </Lead>
          <span className="mr-auto">{title}</span>
          <span className="ml-auto pl-3 text-xs font-normal text-dim" data-fold-summary>
            {summary}
          </span>
        </CollapsibleTrigger>
      </h3>
      <CollapsibleContent>
        <div className="space-y-4 pt-1 pb-2">
          {wishes.length ? (
            <div className="space-y-1.5">
              {suggestions.length ? (
                <GroupHeading title="Wanted" count={wishes.length} icon={<Bookmark aria-hidden className="size-4 text-faint" />} />
              ) : null}
              <ul aria-label={`${army.faction} datasheets you want`} className={ROWS}>
                {wishes.map((wish) => (
                  <WishRow key={wish.sheet.id} wish={wish} />
                ))}
              </ul>
            </div>
          ) : null}
          {SOURCES.map(({ from, title: heading, icon: Icon }) => {
            const group = shown.filter((suggestion) => suggestion.from === from)
            return group.length ? (
              <div key={from} className="space-y-1.5">
                <GroupHeading
                  title={heading}
                  count={suggestions.filter((suggestion) => suggestion.from === from).length}
                  icon={<Icon aria-hidden className="size-4 text-faint" />}
                />
                <ul aria-label={`${heading}: suggested ${army.faction} datasheets`} className={ROWS}>
                  {group.map((suggestion) => (
                    <SuggestionRow key={suggestion.sheet.id} suggestion={suggestion} onAdd={onAdd} onWant={onWant} />
                  ))}
                </ul>
              </div>
            ) : null
          })}
          {suggestions.length > shown.length ? (
            <div className="flex items-center gap-x-1">
              <Lead />
              <Button
                variant="ghost"
                size="sm"
                className="-ml-2 h-auto min-h-7 px-2 whitespace-normal text-dim"
                onClick={() => setAll(true)}
              >
                Show {countLabel(suggestions.length - shown.length, 'more suggestion')}
              </Button>
            </div>
          ) : null}
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}

/**
 * The fold's leading column: the line's chevron, each group's icon and each wish's chevron sit in it, and a suggestion leaves it
 * empty, so every heading, name and meter in the fold starts at the same left edge.
 */
function Lead({ children }: { children?: ReactNode }) {
  return <span className="-ml-1.5 flex size-6 shrink-0 items-center justify-center">{children}</span>
}

/** A group of rows within the fold: a section heading's small form, the title with its count in Faint. */
function GroupHeading({ title, count, icon }: { title: string; count: number; icon: ReactNode }) {
  return (
    <h4 className="flex items-center gap-x-1 text-sm font-semibold text-bone">
      <Lead>{icon}</Lead>
      {title}
      <span className="readout ml-1 text-faint">{count}</span>
    </h4>
  )
}

/** One wanted datasheet: its count at a glance, its counter and the move to the shelf a tap away. */
function WishRow({ wish: { sheet, wanted, onShelf } }: { wish: Wish }) {
  const mutation = useCollectionWantedMutation()
  return (
    <Collapsible render={<li data-wish={sheet.name} />} className="border-b border-edge">
      <CollapsibleTrigger className="flex w-full items-center gap-x-1 bleed-px-0 py-2 text-left text-sm">
        <Lead>
          <DisclosureChevron />
        </Lead>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold break-words text-bone">{sheet.name}</span>
          <span className="block text-xs text-dim">{onShelf ? `${onShelf} on your shelf` : 'None on your shelf yet'}</span>
        </span>
        <span className="ml-auto flex items-baseline gap-x-1.5">
          <span className="text-xs text-dim">Wanted</span>
          <span className="figure text-lg text-info">{wanted}</span>
        </span>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="flex items-center bg-panel bleed-px-0 py-2.5">
          {/* The counter starts at the fold's left edge too, under the name it counts. */}
          <Lead />
          <div className="ml-1 flex flex-1 flex-wrap items-center gap-2 pr-3">
            <ModelCounter
              count={wanted}
              label={`wanted ${sheet.name}`}
              inputLabel={`${sheet.name} models wanted`}
              min={0}
              max={MAX_COLLECTION_MODELS}
              blocked={`Up to ${MAX_COLLECTION_MODELS.toLocaleString()} models`}
              onChange={(next) => mutation.mutateAsync({ entryId: sheet.id, wanted: next })}
            />
            <WishToCollection entryId={sheet.id} name={sheet.name} wanted={wanted} onShelf={onShelf} labelled />
            <FactionReferenceLink
              to="/factions/$catalogueId/datasheets/$entryId"
              params={{ catalogueId: sheet.catalogueId, entryId: sheet.slug }}
              className="ml-auto text-xs text-info underline underline-offset-4"
            >
              Open datasheet
            </FactionReferenceLink>
          </div>
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}

/** Where suggestions come from, in the order the army lists them; each source heads its own group of rows. */
const SOURCES = [
  { from: 'battles', title: 'From your battles', icon: Swords },
  { from: 'yours', title: 'From your rosters', icon: ScrollText },
  { from: 'players', title: 'From public rosters', icon: Users },
] as const

/** Up to this many rosters get a tick each; beyond it the line is split by share instead, as the shelf line does. */
const TICKED_ROSTERS = 12

/**
 * How many of the rosters counted field a datasheet, as a line of ticks in Chart Blue: secondary information, never an action.
 * The figures beside it say the same in words, so the line is hidden from screen readers.
 */
function ShareLine({ rosters, of }: { rosters: number; of: number }) {
  const style = { '--line-colour': 'var(--color-info)' } as CSSProperties
  if (of > TICKED_ROSTERS)
    return (
      <span aria-hidden className="flex h-1.5 w-full gap-1">
        {rosters ? <span data-line="done" className="line-segment min-w-1" style={{ ...style, flexGrow: rosters }} /> : null}
        {of - rosters ? <span data-line="todo" className="line-segment min-w-1" style={{ flexGrow: of - rosters }} /> : null}
      </span>
    )
  return (
    <span aria-hidden className="flex h-1.5 w-full gap-0.5">
      {Array.from({ length: of }, (_, index) => (
        <span
          key={index}
          data-line={index < rosters ? 'done' : 'todo'}
          className="line-segment flex-1"
          style={index < rosters ? style : undefined}
        />
      ))}
    </span>
  )
}

/** One suggested datasheet, how strongly its source names it, and the two things the player can do with it, named in words. */
function SuggestionRow({
  suggestion,
  onAdd,
  onWant,
}: {
  suggestion: Suggestion
  onAdd: (entryId: string) => void
  onWant: (entryId: string) => void
}) {
  const { sheet } = suggestion
  return (
    <li data-suggestion={sheet.name} className="flex flex-wrap items-center gap-y-2 border-b border-edge bleed-px-0 py-2.5 text-sm">
      <Lead />
      <span className="ml-1 flex min-w-0 flex-[1_1_8rem] flex-col gap-1.5">
        <span className="flex flex-wrap items-baseline gap-x-2">
          <FactionReferenceLink
            to="/factions/$catalogueId/datasheets/$entryId"
            params={{ catalogueId: sheet.catalogueId, entryId: sheet.slug }}
            className="mr-auto font-semibold break-words text-bone underline-offset-4 hover:text-info hover:underline"
          >
            {sheet.name}
          </FactionReferenceLink>
          <span data-suggestion-reason className="readout shrink-0 text-xs text-dim">
            {reason(suggestion)}
          </span>
        </span>
        {suggestion.from === 'battles' ? null : <ShareLine rosters={suggestion.rosters} of={suggestion.of} />}
      </span>
      <span className="ml-auto flex flex-wrap items-center justify-end gap-1 pl-4">
        {/* Labelled outright: Chromium reads a visually hidden span as a separate word, so ": name" would gain a space. */}
        <Button variant="outline" size="xs" aria-label={`I have it: ${sheet.name}`} onClick={() => onAdd(sheet.id)}>
          <PackagePlus aria-hidden />
          I have it
        </Button>
        <Button variant="outline" size="xs" aria-label={`Want it: ${sheet.name}`} onClick={() => onWant(sheet.id)}>
          <BookmarkPlus aria-hidden />
          Want it
        </Button>
      </span>
    </li>
  )
}

/** Why a row is here, short enough to sit beside its name: its group's heading names the source. */
function reason(suggestion: Suggestion) {
  if (suggestion.from === 'battles') return `Fielded in ${countLabel(suggestion.battles, 'battle')}`
  if (suggestion.from === 'yours') return suggestion.of === 1 ? 'In your roster' : `In ${suggestion.rosters} of ${suggestion.of}`
  return `In ${suggestion.rosters} of ${suggestion.of}`
}
