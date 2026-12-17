import { ScrollText, Swords, Users } from 'lucide-react'
import { useState } from 'react'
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
          <span className="-ml-1.5 flex size-6 shrink-0 items-center justify-center">
            <DisclosureChevron />
          </span>
          <span className="mr-auto">{title}</span>
          <span className="ml-auto pl-3 text-xs font-normal text-dim" data-fold-summary>
            {summary}
          </span>
        </CollapsibleTrigger>
      </h3>
      <CollapsibleContent>
        <div className="space-y-4 pt-1 pb-2">
          {wishes.length ? (
            <ul aria-label={`${army.faction} datasheets you want`} className={ROWS}>
              {wishes.map((wish) => (
                <WishRow key={wish.sheet.id} wish={wish} />
              ))}
            </ul>
          ) : null}
          {suggestions.length ? (
            <div className="space-y-1.5">
              {wishes.length ? <p className="text-xs text-dim">Suggested</p> : null}
              <ul aria-label={`Suggested ${army.faction} datasheets`} className={ROWS}>
                {shown.map((suggestion) => (
                  <SuggestionRow key={suggestion.sheet.id} suggestion={suggestion} onAdd={onAdd} onWant={onWant} />
                ))}
              </ul>
              {suggestions.length > shown.length ? (
                <Button variant="ghost" size="sm" className="h-auto min-h-7 whitespace-normal text-dim" onClick={() => setAll(true)}>
                  Show {countLabel(suggestions.length - shown.length, 'more suggestion')}
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}

/** One wanted datasheet: its count at a glance, its counter and the move to the shelf a tap away. */
function WishRow({ wish: { sheet, wanted, onShelf } }: { wish: Wish }) {
  const mutation = useCollectionWantedMutation()
  return (
    <Collapsible render={<li data-wish={sheet.name} />} className="border-b border-edge">
      <CollapsibleTrigger className="flex w-full flex-wrap items-center gap-x-2 gap-y-1 bleed-px-3 py-2 text-left text-sm hover:bg-raised">
        <DisclosureChevron className="-ml-1" />
        <span className="min-w-32 flex-1">
          <span className="block font-semibold break-words text-bone">{sheet.name}</span>
          <span className="block text-xs text-dim">{onShelf ? `${onShelf} on your shelf` : 'None on your shelf yet'}</span>
        </span>
        <span className="ml-auto border border-info px-1.5 py-0.5 text-xs whitespace-nowrap text-info">{wanted} wanted</span>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="flex flex-wrap items-center gap-2 bg-panel bleed-px-3 py-2.5">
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
      </CollapsibleContent>
    </Collapsible>
  )
}

/** One suggested datasheet, why it is here, and the two things the player can do with it, named in words. */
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
    <li data-suggestion={sheet.name} className="flex flex-wrap border-b border-edge items-center gap-x-3 gap-y-1.5 bleed-px-3 py-2 text-sm">
      <span className="min-w-32 flex-1">
        <FactionReferenceLink
          to="/factions/$catalogueId/datasheets/$entryId"
          params={{ catalogueId: sheet.catalogueId, entryId: sheet.slug }}
          className="font-semibold break-words text-bone underline-offset-4 hover:text-info hover:underline"
        >
          {sheet.name}
        </FactionReferenceLink>
        <span className="flex items-center gap-1 text-xs text-dim">
          {suggestion.from === 'battles' ? (
            <Swords aria-hidden className="size-3.5 shrink-0" />
          ) : suggestion.from === 'yours' ? (
            <ScrollText aria-hidden className="size-3.5 shrink-0" />
          ) : (
            <Users aria-hidden className="size-3.5 shrink-0" />
          )}
          {reason(suggestion)}
        </span>
      </span>
      <span className="ml-auto flex items-center gap-1.5">
        {/* Labelled outright: Chromium reads a visually hidden span as a separate word, so ": name" would gain a space. */}
        <Button variant="outline" size="xs" aria-label={`I have it: ${sheet.name}`} onClick={() => onAdd(sheet.id)}>
          I have it
        </Button>
        <Button variant="outline" size="xs" aria-label={`Want it: ${sheet.name}`} onClick={() => onWant(sheet.id)}>
          Want it
        </Button>
      </span>
    </li>
  )
}

function reason(suggestion: Suggestion) {
  if (suggestion.from === 'battles') return `You fielded it in ${countLabel(suggestion.battles, 'battle')}`
  if (suggestion.from === 'yours')
    return suggestion.of === 1 ? 'In your roster' : `In ${suggestion.rosters} of your ${countLabel(suggestion.of, 'roster')}`
  return `In ${suggestion.rosters} of ${countLabel(suggestion.of, 'list')} on Discover`
}
