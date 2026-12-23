import { decodeSimulatorState, encodeSimulatorState, type SimulatorSide } from '../contracts/simulatorState'
import { catalogueEditionId, editionFamilyId } from '../core/catalogueEdition'
import { currentFactionIds } from '../core/historyIds'

/**
 * Favourites and remembered simulator pairings keep the IDs they were saved with, which name a faction rather than a
 * rules version: the faction index's ID when they were saved, qualified by the default version then. Each reads as its
 * faction family today (`currentFactionIds`), and players get the ID the faction index advertises for that family
 * (`servedFactionIds`), so one saved under a retired, folded or earlier default version's ID neither disappears nor
 * comes back once removed: removing one removes every stored row players read as it (`storedFactionRead`), which is its
 * family apart from a row on a preview served beside the default rules, which goes only with its own ID.
 */

/** Reads a stored faction ID as the ID players are served for it. */
export type ServedFactionId = (stored: string) => string

/** A stored faction ID on its faction family, for a reader without the faction index. */
export const favouriteFactionFamily: ServedFactionId = (catalogueId) => currentFactionIds({ catalogueId, detachmentIds: [] }).catalogueId

type IndexedFaction = { id: string; isDefault?: boolean; edition?: { status: string } | null }

/** The IDs the faction index serves beside the default rules under their own ID (a preview), each read as saved. */
export const previewFactionIds = (factions: readonly IndexedFaction[]) =>
  factions.filter((faction) => !faction.isDefault && faction.edition && faction.edition.status !== 'retired').map(({ id }) => id)

/**
 * A stored faction ID as players tell it apart: one on a preview (`previewFactionIds`) as saved, any other as its family.
 * Two stored IDs read the same here exactly when players are served them as one faction (`servedFactionIds`), so a
 * removal or a remembered pairing on one rules version leaves the other's rows alone.
 */
export function storedFactionRead(previews: readonly string[]): ServedFactionId {
  const kept = new Set(previews)
  return (stored) => (kept.has(stored) ? stored : favouriteFactionFamily(stored))
}

/**
 * The faction index's ID for each stored one: an ID on a rules version the index serves beside the default (a preview)
 * stays, since that version's page is where it was saved; any other reads as its family, under the ID the index
 * advertises for that family's default rules when it has one.
 */
export function servedFactionIds(factions: readonly IndexedFaction[]): ServedFactionId {
  const byFamily = new Map(factions.filter((faction) => faction.isDefault).map((faction) => [editionFamilyId(faction.id), faction.id]))
  const kept = new Set(previewFactionIds(factions))
  return (stored) => {
    if (kept.has(stored)) return stored
    const family = favouriteFactionFamily(stored)
    return byFamily.get(family) ?? family
  }
}

export function favouriteDetachmentFamily(catalogueId: string, detachmentId: string) {
  const read = currentFactionIds({ catalogueId, detachmentIds: [detachmentId] })
  return { catalogueId: read.catalogueId, detachmentId: read.detachmentIds[0]! }
}

/**
 * A remembered link with each picked datasheet's side on the faction it names today, so a pairing saved under another
 * rules version's IDs opens on the units the simulator serves. A roster's side keeps what its roster reads, which the
 * simulator matches against that roster.
 */
export function currentMatchup(shared: string, served: ServedFactionId = favouriteFactionFamily) {
  const state = decodeSimulatorState(shared)
  if (!state) return shared
  const read = <Side extends SimulatorSide | null>(side: Side) => (side && !side.roster ? currentSide(side, served) : side) as Side
  const sides = state.sides.map(read) as typeof state.sides
  const others = state.others?.map((other) => ({ ...other, side: read(other.side) }))
  return JSON.stringify([sides, others]) === JSON.stringify([state.sides, state.others])
    ? shared
    : encodeSimulatorState({ ...state, sides, ...(others ? { others } : {}) })
}

function currentSide(side: SimulatorSide, served: ServedFactionId): SimulatorSide {
  // A side on a version the index serves under its own ID reads as saved: the history reader maps no edition-qualified IDs.
  if (catalogueEditionId(side.catalogueId) && served(side.catalogueId) === side.catalogueId) return side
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
 * a pairing a player forgets matches every row saved for it under any rules version's IDs. A roster's side is kept, and
 * so is a side on a preview (`previews`), which players are served as saved.
 */
export function pairingFamily(pairing: string, previews: readonly string[] = []) {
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
      if (roster.length || !catalogueId || !entryId || previews.includes(catalogueId)) return side
      const read = currentFactionIds({ catalogueId, detachmentIds: [], picks: [{ entryId }] })
      return [read.catalogueId, read.picks[0]!.entryId]
    }),
  ])
}
