import { useQueries, type QueryClient } from '@tanstack/react-query'
import { editionFamilyId } from '../../../core/catalogueEdition'
import { currentRosterIds } from '../../../core/retiredCatalogueIds'
import type { VsPick } from '../../../core/roster'
import { offeredPicksQuery } from '../../queries'
import type { CombatUnitIndex } from './benchmarks'
import type { SessionSide } from './simulatorSession'
import type { CombatRoster } from './useCombatant'

type Named = { entryId: string; catalogueId?: string; models?: number; vs?: VsPick }

/**
 * Whether the shelf fields a unit by VS Data while `pick` names it by its entry alone, as a link saved before VS picks,
 * the example matchup and a benchmark target do. Only a catalogue without the BSData tree offers such a pick a VS pick
 * (`vsOfferedPicksOf`), so the tree fields every other pick as it always has.
 *
 * A link saved before editions names a book by its bare family ID, while a catalogue without the tree shelves some books
 * only under their edition's ID, so a pick with no exact book reads its family's.
 */
const offersVs = (index: CombatUnitIndex, catalogueId: string, pick: Named) => {
  if (pick.vs) return false
  // A link naming a retired entry or a folded rules version is read under current IDs, as `offeredPicks` reads it. A
  // catalogue without the tree can still shelve a unit by an ID a migration retired, as Captain on Bike [Legends] by its
  // VS Data ID, so the unit answers to either.
  const current = currentRosterIds({ catalogueId, detachmentIds: [], picks: [pick] })
  const { entryId, catalogueId: allied } = current.picks[0]!
  const id = allied ?? current.catalogueId
  const shelved =
    index.find((book) => book.catalogueId === id) ?? index.find((book) => editionFamilyId(book.catalogueId) === editionFamilyId(id))
  return Boolean(shelved?.units.find((unit) => unit.id === entryId || unit.id === pick.entryId)?.vs)
}

const asked = (picks: readonly Named[]) => picks.map(({ entryId, catalogueId, models }) => ({ entryId, catalogueId, models }))

/** `pick` fielded by `vs`: its size and catalogue choices are the tree's words for what `vs` now holds. */
function withOffered<T extends Named & { choices?: unknown; spreads?: unknown }>(pick: T, vs: VsPick | null | undefined): T {
  if (!vs || pick.vs) return pick
  const { models: _models, choices: _choices, spreads: _spreads, ...rest } = pick
  return { ...rest, vs } as T
}

/**
 * Each standalone side with every pick the shelf fields by VS Data given the VS pick it is offered as. `pending` holds
 * while the shelf or an offer is still to come for a side that may need one, so the side mounts once, with its offers.
 */
export function useOfferedSides(sides: readonly (SessionSide | null)[] | undefined, shelf: { data?: CombatUnitIndex; isPending: boolean }) {
  const index = shelf.data
  const asks = (sides ?? []).map((side) =>
    side && !side.roster && [side.pick, ...(side.attached ?? [])].some((pick) => !pick.vs) ? side : null,
  )
  const needed = asks.map((side) =>
    side && index && [side.pick, ...(side.attached ?? [])].some((pick) => offersVs(index, side.catalogueId, pick)) ? side : null,
  )
  const offers = useQueries({
    queries: needed.flatMap((side) =>
      side
        ? [
            offeredPicksQuery({
              catalogueId: side.catalogueId,
              detachmentIds: side.detachmentIds ?? [],
              picks: asked([side.pick, ...(side.attached ?? [])]),
            }),
          ]
        : [],
    ),
  })
  const asking = needed.flatMap((side, position) => (side ? [position] : []))
  const offered = sides?.map((side, position) => {
    if (!side || !needed[position]) return side
    const vs = offers[asking.indexOf(position)]?.data
    if (!vs) return side
    return {
      ...side,
      pick: withOffered(side.pick, vs[0]),
      ...(side.attached ? { attached: side.attached.map((pick, member) => withOffered(pick, vs[member + 1])) } : {}),
    }
  })
  const pending = (shelf.isPending && asks.some(Boolean)) || offers.some((offer) => offer.isPending)
  return { sides: offered, pending }
}

/** A benchmark roster with each target the shelf fields by VS Data given the VS pick it is offered as. */
export async function offeredRoster(queryClient: QueryClient, roster: CombatRoster, index: CombatUnitIndex): Promise<CombatRoster> {
  if (!roster.picks.some((pick) => offersVs(index, roster.catalogueId, pick))) return roster
  const vs = await queryClient.query(
    offeredPicksQuery({ catalogueId: roster.catalogueId, detachmentIds: roster.detachmentIds, picks: asked(roster.picks) }),
  )
  return { ...roster, picks: roster.picks.map((pick, at) => withOffered(pick, vs[at])) }
}
