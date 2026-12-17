import type { Datasheet } from '../contracts/catalogue'
import { nameOf } from '../core/catalogue'
import { cachedIn, uniqueBy } from '../core/collections'
import { printedKeyword } from '../core/printedKeyword'
import { plainDashes } from '../core/text'
import { modelOnlyKeywords } from './catalogue'
import type { LoadedCatalogue } from './catalogueIndex'

/** The keywords a reference datasheet prints, from its VS Data unit. */
export type VsReferenceKeywords = Pick<Datasheet, 'keywords' | 'modelKeywords'>

const keywordsCache = new WeakMap<LoadedCatalogue, Map<string, VsReferenceKeywords | null>>()

/** A VS Data keyword as a datasheet prints it (`printedKeyword`), as Jump Pack, with any dash a plain hyphen. */
const keywordOf = (keyword: string) => printedKeyword(plainDashes(keyword))

// Sorted as the catalogue's keywords were (`keywordsOf`), so a page lists them in the same order.
const sorted = (keywords: readonly string[]) => [...new Set(keywords)].toSorted()

/**
 * The keywords a reference datasheet prints, from the VS Data unit its frozen entry ID stands for, in the order a page
 * sorts them. As the catalogue's (`keywordsOf`), `keywords` holds every keyword the unit or any of its models holds,
 * faction keywords as `Faction: X`, and `modelKeywords` those only some of its models hold, each set with the models
 * holding it, as Celestine's CHARACTER beside her Geminae. Null where VS Data has no unit for the datasheet, whose sheet
 * keeps the catalogue's.
 */
export function vsReferenceKeywordsOf(loaded: LoadedCatalogue, catalogueId: string, entryId: string): VsReferenceKeywords | null {
  return cachedIn(keywordsCache, loaded, `${catalogueId}:${entryId}`, () => {
    const id = loaded.vs?.saved.unit(catalogueId, entryId)
    const definitions = loaded.vs?.definitions
    const unit = id ? definitions?.get('unit', id) : undefined
    if (!unit || !definitions) return null
    const factionKeywords = new Set(unit.data.factionKeywords ?? [])
    // The keyword naming the datasheet prints as the page's frozen name, so Centaur RSV keeps its acronym.
    const entry = loaded.index.definitions.get(entryId)
    const name = entry ? nameOf(entry, loaded.index.definitions) : undefined
    const keywordOfUnit = (keyword: string) => (name?.toUpperCase() === plainDashes(keyword).toUpperCase() ? name : keywordOf(keyword))
    const printed = (keywords: readonly string[] = []) =>
      sorted(keywords.map((keyword) => (factionKeywords.has(keyword) ? keywordOf(`Faction: ${keyword}`) : keywordOfUnit(keyword))))
    const own = printed(unit.data.keywords)
    // Every model counts, one with no keywords beyond the unit's too, so a keyword one model lacks stays the others'.
    // Models of one name holding one set are one entry, as a Command Squad's four Veteran Guardsmen.
    const models = uniqueBy(
      definitions.modelsOf(unit.id).map((model) => ({
        name: plainDashes(model.name),
        keywords: printed(model.data.keywords).filter((keyword) => !own.includes(keyword)),
      })),
      (model) => `${model.name}\0${model.keywords.join('\0')}`,
    )
    const modelKeywords = modelOnlyKeywords(models)
    return {
      keywords: sorted([...own, ...models.flatMap((model) => model.keywords)]),
      ...(modelKeywords.length ? { modelKeywords } : {}),
    }
  })
}

/** What search reads of a reference datasheet, with the keywords its page prints (`vsReferenceKeywordsOf`). */
export function withVsReferenceSearchKeywords<Fields extends Pick<Datasheet, 'keywords'>>(
  loaded: LoadedCatalogue,
  catalogueId: string,
  entryId: string,
  fields: Fields,
): Fields {
  const read = vsReferenceKeywordsOf(loaded, catalogueId, entryId)
  return read ? { ...fields, keywords: read.keywords } : fields
}

/** A reference datasheet with the keywords its VS Data unit prints (`vsReferenceKeywordsOf`), or as it was where it has none. */
export function withVsReferenceKeywords<Sheet extends VsReferenceKeywords>(
  loaded: LoadedCatalogue,
  catalogueId: string,
  entryId: string,
  sheet: Sheet,
): Sheet {
  const read = vsReferenceKeywordsOf(loaded, catalogueId, entryId)
  if (!read) return sheet
  const { modelKeywords: _catalogue, ...rest } = sheet
  return { ...rest, ...read } as Sheet
}
