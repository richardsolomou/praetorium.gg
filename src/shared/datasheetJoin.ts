import { plainQuotes, plainDashes } from '../core/text'
import { cachedIn, remember } from '../core/collections'
import { nameOf, targetOf } from '../core/catalogue'
import { normalizedName, normalizedNameVariants } from '../core/name'
import type { LoadedCatalogue } from './catalogueIndex'
import type { DatasheetDetails, FactionContent } from './datacards'
import { factionContentsOf } from './factionNames'

/**
 * The one join between a catalogue datasheet and its Game Datacards card.
 *
 * The book's own faction file is checked by name, then identical cards shared by
 * other files.
 */
type DatacardJoin = { details: DatasheetDetails; own: boolean }

const cardIndexes = new WeakMap<FactionContent, Map<string, DatasheetDetails>>()
const joins = new WeakMap<LoadedCatalogue, Map<string, DatacardJoin | null>>()

/** Catalogue and datacard sources use different apostrophe and hyphen glyphs in otherwise identical names. */
const comparable = (name: string) => normalizedName(plainDashes(plainQuotes(name.normalize('NFKC'))))

/** A datasheet name in every form a card may print it, read once however many files are asked. */
const cardNames = (name: string) => normalizedNameVariants(comparable(name))

function cardIn(content: FactionContent, names: readonly string[]): DatasheetDetails | null {
  const index = remember(
    cardIndexes,
    content,
    () => new Map([...content.datasheetDetails].map(([cardName, details]) => [comparable(cardName), details])),
  )
  for (const candidate of names) {
    const card = index.get(candidate)
    if (card) return card
  }
  return null
}

export function datacardOf(loaded: LoadedCatalogue, catalogueId: string, entryId: string): DatacardJoin | null {
  return cachedIn(joins, loaded, `${catalogueId}:${entryId}`, () => join(loaded, catalogueId, entryId))
}

function join(loaded: LoadedCatalogue, catalogueId: string, entryId: string): DatacardJoin | null {
  const entry = loaded.index.definitions.get(entryId)
  const book = loaded.index.catalogues.get(catalogueId)
  if (!entry || !book) return null
  const definition = targetOf(entry, loaded.index.definitions)
  if (loaded.datacardExcludedCatalogueIds?.has(loaded.index.catalogueOf.get(definition.id) ?? '')) return null
  const names = cardNames(nameOf(entry, loaded.index.definitions))
  // An allied datasheet's card is in the file of the book it is borrowed from; the
  // book's own file, and the files of the books it is a supplement to, come after.
  const source = loaded.index.alliedDatasheets.get(catalogueId)?.get(entryId)?.name
  const nearby = [...new Set([...(source ? factionContentsOf(loaded, source) : []), ...factionContentsOf(loaded, book.name)])]
  for (const content of nearby) {
    const card = cardIn(content, names)
    if (card) return { details: card, own: true }
  }
  const cards = [...new Set(loaded.factionContents.values())].flatMap((content) =>
    nearby.includes(content) ? [] : (cardIn(content, names) ?? []),
  )
  const agreed = cards.length > 0 && cards.every((card) => JSON.stringify(card) === JSON.stringify(cards[0]))
  return agreed ? { details: cards[0]!, own: false } : null
}
