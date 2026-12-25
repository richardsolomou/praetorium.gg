import type { Selection } from '../core/roster'
import type { LoadedCatalogue } from './catalogueIndex'
import { vsDataBook } from './vsDataLegality'
import { offeredDetachmentIds } from './vsDataOffers'
import { keywordName } from '../core/text'

/**
 * Only those its book offers; one the offer leaves out, as a Titan army holding a Chaos Daemons
 * Detachment, stays stored for the player to remove, as one the catalogue no longer has does.
 */
export function boughtDetachmentIds<T extends readonly string[]>(
  loaded: LoadedCatalogue,
  catalogueId: string,
  detachmentIds: T,
): T | string[] {
  const offered = offeredDetachmentIds(loaded, catalogueId)
  const bought = detachmentIds.filter((id) => offered.has(id))
  return bought.length === detachmentIds.length ? detachmentIds : bought
}

declare const fought: unique symbol
export type FoughtList<T> = T & { readonly [fought]: true }

/**
 * Holding only the Detachments it buys (`boughtDetachmentIds`), so one it only holds gives its
 * units no keyword, rule, Stratagem, attachment or characteristic; the same object where it buys
 * every one it holds.
 */
export function foughtList<T extends { catalogueId: string; detachmentIds: string[] }>(loaded: LoadedCatalogue, list: T): FoughtList<T> {
  const detachmentIds = boughtDetachmentIds(loaded, list.catalogueId, list.detachmentIds)
  return (detachmentIds === list.detachmentIds ? list : { ...list, detachmentIds }) as FoughtList<T>
}

/**
 * Every stored Detachment, whether the book offers it or not: the catalogue evaluates a list as it
 * is stored, and only its costs and Enhancements read what it buys.
 */
export function rosterDetachments(loaded: LoadedCatalogue, catalogueId: string, detachmentIds: readonly string[]) {
  const detachment = loaded.detachments.get(catalogueId)
  const chosen = detachmentIds.flatMap((id) => {
    const option = detachment?.options.find((candidate) => candidate.id === id)
    return option ? [option] : []
  })
  const selections: Selection[] = chosen.flatMap((option, index) =>
    index
      ? [{ id: option.id, count: 1 }]
      : detachment
        ? [
            {
              id: detachment.wrapperId,
              count: 1,
              selections: [{ id: detachment.groupId, count: 1, selections: [{ id: option.id, count: 1 }] }],
            },
          ]
        : [],
  )
  return { chosen, selections }
}

/**
 * Each Detachment's partners in its VS Data group, named by a keyword, as a second Space Marine
 * Tacticus task force; setup disables them, and VS Data's checker refuses a list holding both.
 */
export function exclusiveDetachments(loaded: LoadedCatalogue, catalogueId: string) {
  const data = loaded.vsRoster
  const definitions = vsDataBook(data, catalogueId)?.definitions
  const grouped = (loaded.detachments.get(catalogueId)?.options ?? []).flatMap((option) => {
    const id = data?.detachments[option.id]
    const group = id && definitions?.get('detachment', id)?.data.group
    return group ? [{ id: option.id, group: keywordName(group) }] : []
  })
  const exclusive = new Map<string, { id: string; limit: string }[]>()
  for (const first of grouped)
    for (const second of grouped)
      if (first.id !== second.id && first.group === second.group)
        exclusive.set(first.id, [...(exclusive.get(first.id) ?? []), { id: second.id, limit: first.group }])
  return exclusive
}
