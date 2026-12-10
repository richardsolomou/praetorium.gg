import { decodeSimulatorState, encodeSimulatorState, type SimulatorSide } from '../contracts/simulatorState'
import { currentFactionIds } from '../core/historyIds'

/**
 * Favourites and remembered simulator pairings keep the IDs they were saved with. Players read them on the faction each
 * names today (`currentFactionIds`), and removing one removes every stored row that reads as it, so a favourite saved
 * under a retired or folded rules version's IDs neither disappears nor comes back.
 */

export const currentFavouriteFaction = (catalogueId: string) => currentFactionIds({ catalogueId, detachmentIds: [] }).catalogueId

export function currentFavouriteDetachment(catalogueId: string, detachmentId: string) {
  const read = currentFactionIds({ catalogueId, detachmentIds: [detachmentId] })
  return { catalogueId: read.catalogueId, detachmentId: read.detachmentIds[0]! }
}

/**
 * A remembered link with each picked datasheet's side on the faction it names today, so a pairing saved under another
 * rules version's IDs opens on the units the simulator serves. A roster's side keeps what its roster reads, which the
 * simulator matches against that roster.
 */
export function currentMatchup(shared: string) {
  const state = decodeSimulatorState(shared)
  if (!state) return shared
  const sides = state.sides.map((side) => (side && !side.roster ? currentSide(side) : side)) as typeof state.sides
  return JSON.stringify(sides) === JSON.stringify(state.sides) ? shared : encodeSimulatorState({ ...state, sides })
}

function currentSide(side: SimulatorSide): SimulatorSide {
  const { attached, detachmentIds } = side
  const read = currentFactionIds({
    catalogueId: side.catalogueId,
    detachmentIds: detachmentIds ?? [],
    picks: [side.pick, ...(attached ?? [])],
  })
  const [pick, ...units] = read.picks
  return {
    ...side,
    catalogueId: read.catalogueId,
    pick: pick!,
    ...(attached ? { attached: units } : {}),
    ...(detachmentIds ? { detachmentIds: [...read.detachmentIds] } : {}),
  }
}
