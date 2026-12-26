import { remember } from '../core/collections'
import { listForgeSimpleBaseNames } from '../core/listForge'
import type { TextRoster } from '../core/textRoster'
import { bookNameIn, catalogueFactionName } from './factionNames'
import { englishNames, NO_TRANSLATIONS, translationsOf, type CatalogueTranslations } from './catalogueTranslations'
import type { ImportNames } from './importNames'
import { normalized, factionOfDatasheets, type ImportReach } from './importMismatch'
import type { LoadedCatalogue } from './catalogueIndex'
import { vsOnlyUnitsIn } from './vsDataOffers'

type DetachmentOption = LoadedCatalogue['detachments'] extends ReadonlyMap<string, { options: readonly (infer Option)[] }> ? Option : never
const reaches = new WeakMap<LoadedCatalogue, ImportReach<DetachmentOption>>()

/**
 * Names come from VS Data for a unit, and the loaded books for a book (`bookNameIn`), where the
 * rules carry no frozen names.
 */
export const importReachOf = (loaded: LoadedCatalogue): ImportReach<DetachmentOption> =>
  remember(reaches, loaded, () => {
    const vs = vsReach(loaded)
    return {
      ...(loaded.edition ? { edition: loaded.edition } : {}),
      factions: loaded.factions,
      detachments: loaded.detachments,
      ...(loaded.vsRoster ? { vsRoster: loaded.vsRoster } : {}),
      datasheets: vs.datasheets,
      entriesOf: (catalogueId) => [...(vs.datasheets.get(catalogueId) ?? [])],
      catalogueName: (id) => vs.names.get(id) ?? bookNameIn(loaded, id),
    }
  })

/**
 * Allies count, as a list stating Space Marines whose Roboute Guilliman only Ultramarines offers
 * reads as Ultramarines.
 */
function vsReach(loaded: LoadedCatalogue) {
  const datasheets = new Map<string, string[]>()
  const names = new Map<string, string>()
  for (const { id: catalogueId } of loaded.factions) {
    const offered = vsOnlyUnitsIn(loaded, catalogueId)
    datasheets.set(
      catalogueId,
      offered.map(({ entryId }) => entryId),
    )
    for (const { entryId, unit } of offered) if (!names.has(entryId)) names.set(entryId, unit.name)
  }
  return { datasheets, names }
}

export const unitCandidates = (names: readonly string[], translations: CatalogueTranslations) =>
  names.map((name) => [name, ...englishNames(name, translations)])

export const unitFaction = (parsed: TextRoster, loaded: LoadedCatalogue, names: ImportNames, translations: CatalogueTranslations) => {
  const units = parsed.units.map((unit) => unit.name)
  const id =
    factionOfDatasheets(unitCandidates(units, translations), importReachOf(loaded), names) ??
    (parsed.defaultLoadouts
      ? factionOfDatasheets(
          unitCandidates(
            units.map((name) => listForgeSimpleBaseNames(name)[0] ?? name),
            translations,
          ),
          importReachOf(loaded),
          names,
        )
      : null)
  return loaded.factions.find((faction) => faction.id === id) ?? null
}

export type ImportFactionNames = { bookNames: readonly string[]; vsFaction?: { name: string } | null }

/**
 * Matches any name or translation of the VS Data faction the book plays, whole or in its last part,
 * as New Recruit prints "Chaos - Chaos Space Marines", and the catalogue's own name, for a book
 * whose VS Data faction is its parent's.
 */
export function matchesImportFaction(stated: string, book: ImportFactionNames, translations: CatalogueTranslations = NO_TRANSLATIONS) {
  if (book.bookNames.some((name) => matchesBookName(stated, name, translations))) return true
  if (!book.vsFaction) return false
  const wanted = new Set([stated, stated.split(' - ').at(-1)!].map(unaccented))
  // A faction's names are grouped together in the translations, and the community's translate each
  // of them.
  return translationsOf(book.vsFaction.name, translations)
    .flatMap((name) => translationsOf(name, translations))
    .some((name) => wanted.has(unaccented(name)))
}

function matchesBookName(stated: string, name: string, translations: CatalogueTranslations) {
  const wanted = new Set([stated, catalogueFactionName(stated)].map(unaccented))
  const leaf = name.split(' - ').at(-1) ?? ''
  return [...translationsOf(name, translations), ...translationsOf(leaf, translations)].some((candidate) =>
    [candidate, candidate.split(' - ').at(-1) ?? ''].some((part) => wanted.has(unaccented(part))),
  )
}

/** Translations spell names with and without accents, as "Tiranidos" for "Tiránidos". */
const unaccented = (value: string) => normalized(value).normalize('NFD').replace(/\p{M}/gu, '')
