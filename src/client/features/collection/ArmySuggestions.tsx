import { ChevronRight, Plus, Star, Swords, Users } from 'lucide-react'
import { z } from 'zod'
import { Button } from '@/components/ui/button'
import { FactionReferenceLink } from '../../components/FactionReferenceLink'
import { parseStored, readStoredValue, useStoredValue, writeStoredValue } from '../../storedValue'
import { countLabel } from '../../text'
import type { Datasheet } from './CollectionEntry'

export type Suggestion =
  | { sheet: Datasheet; from: 'battles'; battles: number }
  | { sheet: Datasheet; from: 'players'; rosters: number; of: number }

const FOLDS_KEY = 'praetorium:collection-suggestion-folds'
const foldsSchema = z.record(z.string(), z.boolean())

const readFolds = (raw: string | null) => parseStored(foldsSchema, raw) ?? {}

/**
 * An army's suggestions fold into one line, so datasheets the player has not chosen take little room under those they have.
 * Whether a line is open is kept on the device, per army; until the player chooses, it opens only for an army with nothing
 * on the shelf or wanted, where the suggestions are all the army shows.
 */
export function ArmySuggestions({
  army,
  suggestions,
  openByDefault,
  onAdd,
  onWant,
}: {
  army: { catalogueId: string; faction: string }
  suggestions: readonly Suggestion[]
  openByDefault: boolean
  onAdd: (entryId: string) => void
  onWant: (entryId: string) => void
}) {
  const open = readFolds(useStoredValue(FOLDS_KEY))[army.catalogueId] ?? openByDefault
  const toggle = () => writeStoredValue(FOLDS_KEY, JSON.stringify({ ...readFolds(readStoredValue(FOLDS_KEY)), [army.catalogueId]: !open }))
  const fromBattles = suggestions.filter((suggestion) => suggestion.from === 'battles').length
  return (
    <div data-army-suggestions className="space-y-2.5">
      <button
        type="button"
        aria-expanded={open}
        className="flex min-h-8 items-center gap-1.5 text-sm text-dim hover:text-bone"
        onClick={toggle}
      >
        <ChevronRight aria-hidden className={`size-4 transition-transform motion-reduce:transition-none ${open ? 'rotate-90' : ''}`} />
        <span>
          {countLabel(suggestions.length, 'suggestion')}
          {fromBattles ? ` · ${fromBattles} from your battles` : ''}
        </span>
      </button>
      {open ? (
        <ul aria-label={`Suggested ${army.faction} datasheets`} className="flex flex-wrap gap-2">
          {suggestions.map((suggestion) => (
            <li
              key={suggestion.sheet.id}
              data-suggestion={suggestion.sheet.name}
              className="flex max-w-full min-w-0 flex-wrap items-center gap-1 rounded-2xl border border-dashed border-edge py-0.5 pr-1 pl-3 text-sm"
            >
              {suggestion.from === 'battles' ? (
                <Swords aria-hidden className="size-3.5 shrink-0 text-faint" />
              ) : (
                <Users aria-hidden className="size-3.5 shrink-0 text-faint" />
              )}
              <FactionReferenceLink
                to="/factions/$catalogueId/datasheets/$entryId"
                params={{ catalogueId: suggestion.sheet.catalogueId, entryId: suggestion.sheet.slug }}
                className="ml-0.5 min-w-0 truncate text-bone underline-offset-4 hover:text-info hover:underline"
              >
                {suggestion.sheet.name}
              </FactionReferenceLink>
              {/* With large text on a narrow phone, the reason and its buttons wrap under the name together. */}
              <span className="ml-auto flex items-center gap-1">
                <span className="text-xs text-faint">{reason(suggestion)}</span>
                <Button
                  size="icon-xs"
                  variant="ghost"
                  className="text-dim hover:text-bone"
                  aria-label={`Add ${suggestion.sheet.name} to your collection`}
                  onClick={() => onAdd(suggestion.sheet.id)}
                >
                  <Plus />
                </Button>
                <Button
                  size="icon-xs"
                  variant="ghost"
                  className="text-dim hover:text-info"
                  aria-label={`Add ${suggestion.sheet.name} to your wishlist`}
                  onClick={() => onWant(suggestion.sheet.id)}
                >
                  <Star />
                </Button>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

const reason = (suggestion: Suggestion) =>
  suggestion.from === 'battles'
    ? `fielded in ${countLabel(suggestion.battles, 'battle')}`
    : `in ${suggestion.rosters} of ${countLabel(suggestion.of, 'public roster')}`
