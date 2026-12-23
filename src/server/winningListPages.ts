import { editionFamilyId, listFamilyId } from '../core/catalogueEdition'
import { app } from './app'
import { activeReferenceCorpus, currentFactionIds } from './referenceApi'
import { datasheetRoute } from './referenceCorpus'
import { factionDatasheets } from './referenceService'

/**
 * The page of each unit a faction's tournament lists field, by datasheet id. An allied unit reads on its own faction's
 * page, and one with no page is left out, so no reader links to a page that isn't there. Null while the pages can't be read.
 */
export async function winningListUnitPages(catalogueId: string) {
  const [corpus, loaded, current] = await Promise.all([activeReferenceCorpus(), app().catalogueFor(catalogueId), currentFactionIds()])
  if (!corpus || !loaded) return null
  const sheets = factionDatasheets(corpus, loaded, catalogueId, current)
  const family = editionFamilyId(catalogueId)
  const lists = (app().winningLists.lists().lists ?? []).filter((list) => listFamilyId(list) === family)
  return Object.fromEntries(
    [...new Set(lists.flatMap((list) => list.datasheets.map(({ id }) => id)))].flatMap((id) => {
      const sheet = sheets.get(id)
      return sheet ? [[id, datasheetRoute(sheet)] as const] : []
    }),
  )
}
