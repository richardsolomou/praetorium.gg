import type { Datasheet } from '../contracts/catalogue'
import { cachedIn, uniqueBy } from '../core/collections'
import { printedKeyword } from '../core/printedKeyword'
import { plainDashes } from '../core/text'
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
 * sorts them: the unit's, its faction keywords as `Faction: X`, and apart from them those only some of its models hold,
 * each set with the models holding it, as Celestine's CHARACTER beside her Geminae. Null where VS Data has no unit for the
 * datasheet, whose sheet keeps the catalogue's.
 */
export function vsReferenceKeywordsOf(loaded: LoadedCatalogue, catalogueId: string, entryId: string): VsReferenceKeywords | null {
  return cachedIn(keywordsCache, loaded, `${catalogueId}:${entryId}`, () => {
    const id = loaded.vs?.saved.unit(catalogueId, entryId)
    const definitions = loaded.vs?.definitions
    const unit = id ? definitions?.get('unit', id) : undefined
    if (!unit || !definitions) return null
    const factionKeywords = new Set(unit.data.factionKeywords ?? [])
    const keywords = sorted(
      (unit.data.keywords ?? []).map((keyword) => keywordOf(factionKeywords.has(keyword) ? `Faction: ${keyword}` : keyword)),
    )
    // Models of one name holding one set are one entry, as a Command Squad's four Veteran Guardsmen.
    const models = uniqueBy(
      definitions
        .modelsOf(unit.id)
        .flatMap((model) =>
          model.data.keywords?.length ? [{ name: plainDashes(model.name), keywords: sorted(model.data.keywords.map(keywordOf)) }] : [],
        ),
      (model) => `${model.name}\0${model.keywords.join('\0')}`,
    )
    const setOf = (model: (typeof models)[number]) => model.keywords.join('\0')
    const modelKeywords = uniqueBy(models, setOf).map((first) => ({
      models: models.filter((model) => setOf(model) === setOf(first)).map((model) => model.name),
      keywords: first.keywords,
    }))
    return { keywords, ...(modelKeywords.length ? { modelKeywords } : {}) }
  })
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
