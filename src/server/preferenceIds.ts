import { decodeSimulatorState, encodeSimulatorState, type SimulatorSide } from '../contracts/simulatorState'
import { catalogueEditionId, editionFamilyId } from '../core/catalogueEdition'
import { currentFactionIds } from '../core/historyIds'

/**
 * Favourites and remembered pairings keep the IDs they were saved with, so each reads as its faction family today, and
 * removing one removes every stored row players read as it, except that a preview served beside the default rules goes
 * only with its own ID.
 */

/** Reads a stored faction ID as the ID players are served for it. */
export type ServedFactionId = (stored: string) => string

/** For a reader without the faction index. */
export const favouriteFactionFamily: ServedFactionId = (catalogueId) => currentFactionIds({ catalogueId, detachmentIds: [] }).catalogueId

type IndexedFaction = { id: string; isDefault?: boolean; edition?: { status: string } | null }

/** A preview is served beside the default rules, and each stored ID on one reads as saved. */
export const previewFactionIds = (factions: readonly IndexedFaction[]) =>
  factions.filter((faction) => !faction.isDefault && faction.edition && faction.edition.status !== 'retired').map(({ id }) => id)

/**
 * Two stored IDs read the same here exactly when players are served them as one faction (`servedFactionIds`), so a
 * removal on one rules version leaves a preview's rows alone.
 */
export function storedFactionRead(previews: readonly string[]): ServedFactionId {
  const kept = new Set(previews)
  return (stored) => (kept.has(stored) ? stored : favouriteFactionFamily(stored))
}

/**
 * An ID on a preview stays, since that version's page is where it was saved; any other reads as its family, under the
 * ID the index advertises for its default rules.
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
 * A pairing saved under another rules version's IDs opens on the units the simulator serves; a roster's side keeps what
 * its roster reads, which the simulator matches against that roster.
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
 * A forgotten pairing matches every row saved for it under any rules version's IDs; a roster's side, and one on a
 * preview, is kept as saved.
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
