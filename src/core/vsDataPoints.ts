import { lookupPoints, type PointsLookup, type PointsRef, type PointsSnapshot as WholeSnapshot, sameMix } from 'vs-data/points'
import type { PointsCost, PointsSnapshot } from './vsDataConstruction'

/** The update's own snapshot first, then its Legends companion. */
export function pointsAt(snapshots: readonly PointsSnapshot[], ref: PointsRef): PointsLookup {
  let first: PointsLookup = { ok: false, reason: 'unknown-faction' }
  for (const [at, snapshot] of snapshots.entries()) {
    // The lookup reads only the fields the app's snapshots keep.
    const found = lookupPoints(snapshot as WholeSnapshot, ref)
    if (found.ok || (found.reason !== 'unknown-faction' && found.reason !== 'unknown-unit' && found.reason !== 'unknown-detachment'))
      return found
    if (at === 0) first = found
  }
  return first
}

/** All of the copy's tier, so a caller can tell compositions apart. */
export function unitCostRows(snapshots: readonly PointsSnapshot[], faction: string, unit: string, copy = 1): PointsCost[] | null {
  for (const snapshot of snapshots) {
    const found = snapshot.factions.find((candidate) => candidate.id === faction)?.units.find((candidate) => candidate.id === unit)
    if (found) return found.tiers.find(({ copies }) => copy >= copies.from && copy <= (copies.to ?? Infinity))?.costs ?? null
  }
  return null
}

/** Rather than nothing, or the models it holds. */
export const circumstance = (composition: string | undefined) =>
  composition !== undefined &&
  (composition.startsWith('in an army of ') || /^in the .+ Detachment$/.test(composition) || composition.startsWith('as '))
/** Case, spacing and punctuation set aside. */
export const sameName = (left: string, right: string) =>
  left.toLowerCase().replace(/[^a-z0-9]/g, '') === right.toLowerCase().replace(/[^a-z0-9]/g, '')

/**
 * In order: a row naming one of the list's Detachments, its army, another army (`as …`), the unit's `mix` (or `models` in a
 * release without mixes), then the one row naming none of these; rows that leave it open give none.
 */
export function costRowFor(
  rows: readonly PointsCost[],
  context: { detachments: readonly string[]; armies: readonly string[]; mix?: Readonly<Record<string, number>>; models?: string },
): PointsCost | undefined {
  const named = (test: (composition: string) => boolean) => rows.filter((row) => row.composition !== undefined && test(row.composition))
  const army = 'in an army of '
  const found = [
    named((composition) => context.detachments.some((name) => composition === `in the ${name} Detachment`)),
    named((composition) => composition.startsWith(army) && context.armies.some((name) => sameName(composition.slice(army.length), name))),
    named((composition) => composition.startsWith('as ')),
    context.mix ? rows.filter((row) => row.mix && sameMix(row.mix, context.mix!)) : [],
    context.models ? named((composition) => composition === context.models) : [],
    rows.filter((row) => !circumstance(row.composition)),
  ].find((candidates) => candidates.length)
  return found && new Set(found.map((row) => JSON.stringify(row.points))).size === 1 ? found[0] : undefined
}
