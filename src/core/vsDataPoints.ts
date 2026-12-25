import { lookupPoints, type PointsLookup, type PointsRef, type PointsSnapshot as WholeSnapshot, sameMix } from 'vs-data/points'
import type { PointsCost, PointsSnapshot } from './vsDataConstruction'

/** The first snapshot that prices the reference: the update's own, then its Legends companion. */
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

/** Every cost row of the unit's tier for that copy, so a caller can tell compositions apart. */
export function unitCostRows(snapshots: readonly PointsSnapshot[], faction: string, unit: string, copy = 1): PointsCost[] | null {
  for (const snapshot of snapshots) {
    const found = snapshot.factions.find((candidate) => candidate.id === faction)?.units.find((candidate) => candidate.id === unit)
    if (found) return found.tiers.find(({ copies }) => copy >= copies.from && copy <= (copies.to ?? Infinity))?.costs ?? null
  }
  return null
}

/** Whether a cost row names the army, Detachment or other army it is for, rather than nothing or the models it holds. */
export const circumstance = (composition: string | undefined) =>
  composition !== undefined &&
  (composition.startsWith('in an army of ') || /^in the .+ Detachment$/.test(composition) || composition.startsWith('as '))
/** Whether two names are the same once case, spacing and punctuation are set aside. */
export const sameName = (left: string, right: string) =>
  left.toLowerCase().replace(/[^a-z0-9]/g, '') === right.toLowerCase().replace(/[^a-z0-9]/g, '')

/**
 * Which of a unit's cost rows at one size applies in a list with `detachments`, of an army that `armies` names: the row
 * naming one of those Detachments, else the one naming that army, else the one for another army (`as …`), else the one
 * whose `mix` the unit's model counts are, or, in a release without mixes, the one naming the unit's `models`, else the
 * one row naming none of these. Rows that leave it open, such as two model mixes at a size priced differently, give none.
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
