import type { EvaluationError, Selection } from '../core/evaluate'
import type { LoadedCatalogue } from './catalogueIndex'
import { vsDataBook } from './vsDataLegality'
import { offeredDetachmentIds } from './vsDataOffers'
import { keywordName } from '../core/text'

/**
 * The stored Detachments a list buys: where the rules version reads VS Data, only those its book offers, so one the offer
 * leaves out, as a Titan army holding a Chaos Daemons Detachment, or one of another book entirely, stays stored for the
 * player to remove, as one the catalogue no longer has does. A catalogue loaded without VS Data, as a download saved
 * before its roster data carried the release's construction is, keeps the catalogue's.
 */
export function boughtDetachmentIds<T extends readonly string[]>(
  loaded: LoadedCatalogue,
  catalogueId: string,
  detachmentIds: T,
): T | string[] {
  if (!loaded.vs) return detachmentIds
  const offered = offeredDetachmentIds(loaded, catalogueId)
  const bought = detachmentIds.filter((id) => offered.has(id))
  return bought.length === detachmentIds.length ? detachmentIds : bought
}

declare const fought: unique symbol
/** A list holding only the Detachments it buys, as `foughtList` gives it, and any list spread from it. */
export type FoughtList<T> = T & { readonly [fought]: true }

/**
 * The list as its units fight: holding only the Detachments it buys (`boughtDetachmentIds`), so one it only holds gives
 * them no keyword, rule, Stratagem, attachment or characteristic. The same list where it buys every one it holds.
 */
export function foughtList<T extends { catalogueId: string; detachmentIds: string[] }>(loaded: LoadedCatalogue, list: T): FoughtList<T> {
  const detachmentIds = boughtDetachmentIds(loaded, list.catalogueId, list.detachmentIds)
  return (detachmentIds === list.detachmentIds ? list : { ...list, detachmentIds }) as FoughtList<T>
}

/**
 * The stored Detachments as the catalogue holds them, whether the book offers them or not, and the roster selections that
 * hold them: the catalogue evaluates a list as it is stored, and only its costs and Enhancements read what it buys.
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

/** A profile-backed roster can hold several detachments: the points budget limits them, not the wrapper's single-selection constraint. */
export const isDetachmentWrapperLimit = (error: EvaluationError, chosen: number) =>
  chosen > 1 && error.entryName.toLowerCase().includes('detachment') && error.limit?.max === 1

/**
 * Each Detachment's partners that share its VS Data group, such as a second Space Marine Tacticus task force or Necron
 * Dynasty Detachment, named by that group as a keyword. Setup disables these partners, and VS Data's checker refuses a list holding
 * both.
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
