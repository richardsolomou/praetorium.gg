import { decodeSimulatorState, encodeSimulatorState, type SimulatorSide } from '../contracts/simulatorState'
import { editionFamilyId } from '../core/catalogueEdition'
import { currentFactionIds } from '../core/historyIds'

/**
 * Favourites and remembered simulator pairings keep the IDs they were saved with, which name a faction rather than a
 * rules version: the faction index's ID when they were saved, qualified by the default version then. Each reads as its
 * faction family today (`currentFactionIds`), and players get the ID the faction index advertises for that family
 * (`servedFactionIds`), so one saved under a retired, folded or earlier default version's ID neither disappears nor
 * comes back once removed: removing one removes every stored row on the same family.
 */

/** Maps a faction family to the ID the faction index advertises for its default rules, or keeps it. */
export type ServedFactionId = (family: string) => string

/** The advertised ID of each family the index's default rules serve. */
export function servedFactionIds(factions: readonly { id: string; isDefault?: boolean }[]): ServedFactionId {
  const byFamily = new Map(factions.filter((faction) => faction.isDefault).map((faction) => [editionFamilyId(faction.id), faction.id]))
  return (family) => byFamily.get(family) ?? family
}

export const favouriteFactionFamily = (catalogueId: string) => currentFactionIds({ catalogueId, detachmentIds: [] }).catalogueId

export function favouriteDetachmentFamily(catalogueId: string, detachmentId: string) {
  const read = currentFactionIds({ catalogueId, detachmentIds: [detachmentId] })
  return { catalogueId: read.catalogueId, detachmentId: read.detachmentIds[0]! }
}

/**
 * A remembered link with each picked datasheet's side on the faction it names today, so a pairing saved under another
 * rules version's IDs opens on the units the simulator serves. A roster's side keeps what its roster reads, which the
 * simulator matches against that roster.
 */
export function currentMatchup(shared: string, served: ServedFactionId = (family) => family) {
  const state = decodeSimulatorState(shared)
  if (!state) return shared
  const sides = state.sides.map((side) => (side && !side.roster ? currentSide(side, served) : side)) as typeof state.sides
  return JSON.stringify(sides) === JSON.stringify(state.sides) ? shared : encodeSimulatorState({ ...state, sides })
}

function currentSide(side: SimulatorSide, served: ServedFactionId): SimulatorSide {
  const { attached, detachmentIds } = side
  const read = currentFactionIds({
    catalogueId: side.catalogueId,
    detachmentIds: detachmentIds ?? [],
    picks: [side.pick, ...(attached ?? [])],
  })
  const [pick, ...units] = read.picks.map((unit) => (unit.catalogueId ? { ...unit, catalogueId: served(unit.catalogueId) } : unit))
  return {
    ...side,
    catalogueId: served(read.catalogueId),
    pick: pick!,
    ...(attached ? { attached: units } : {}),
    ...(detachmentIds ? { detachmentIds: [...read.detachmentIds] } : {}),
  }
}

/**
 * A stored pairing (`simulatorPairing`) on its sides' faction families, as `currentMatchup` reads a datasheet side, so
 * a pairing a player forgets matches every row saved for it under any rules version's IDs. A roster's side is kept.
 */
export function pairingFamily(pairing: string) {
  let parsed: [boolean, string[][]]
  try {
    parsed = JSON.parse(pairing) as [boolean, string[][]]
  } catch {
    return pairing
  }
  const [swapped, sides] = parsed
  if (!Array.isArray(sides)) return pairing
  return JSON.stringify([
    swapped,
    sides.map((side) => {
      const [catalogueId, entryId, ...roster] = side
      if (roster.length || !catalogueId || !entryId) return side
      const read = currentFactionIds({ catalogueId, detachmentIds: [], picks: [{ entryId }] })
      return [read.catalogueId, read.picks[0]!.entryId]
    }),
  ])
}
