import type { ScoutsTransport } from './scoutsTransport'
import { formatList } from './text.ts'

type UnitKey = string | number
type Attached<Key extends UnitKey> = { key: Key; attachedTo?: Key }

export type Deployable<Key extends UnitKey> = Attached<Key> & {
  formationOptions?: readonly string[]
  prebattleRules?: readonly string[]
  embarkedIn?: Key
  scoutsTransport?: ScoutsTransport
  keywords?: readonly string[]
}

/** The joined unit is the host, so an attached unit keeps the bodyguard's name and place. */
export type AttachedUnit<T> = {
  host: T
  joined: T[]
  formationOptions: string[]
  prebattleRules: string[]
  scoutsTransport?: ScoutsTransport
}

/** Host first; they share one starting place, and a unit naming a host the log does not hold stands alone rather than disappearing. */
export function attachedUnits<T extends Attached<UnitKey>>(units: readonly T[], key: T['key']): T[] {
  const unit = units.find((candidate) => candidate.key === key)
  if (!unit) return []
  const host = attachedHost(units, unit)
  return [host, ...units.filter((candidate) => candidate !== host && attachedHost(units, candidate) === host)]
}

/** Follows a chain, as a Loyal Protector joins a Command Squad that leads a bodyguard; a loop has no bottom, so its units stand alone. */
export function attachedHost<T extends Attached<UnitKey>>(units: readonly T[], unit: T): T {
  const seen = new Set<T>([unit])
  let host = unit
  for (;;) {
    const next = host.attachedTo === undefined ? undefined : units.find((candidate) => candidate.key === host.attachedTo)
    if (!next) return host
    if (seen.has(next)) return unit
    seen.add(next)
    host = next
  }
}

/** A Dedicated Transport makes the Scouts move where it carries only units that have Scouts (`scoutingPassengers`). */
export function attachedUnitList<T extends Deployable<UnitKey>>(units: readonly T[]): AttachedUnit<T>[] {
  const folded = units.flatMap((unit) => {
    const [host, ...joined] = attachedUnits(units, unit.key)
    if (!host || host.key !== unit.key) return []
    return [
      {
        host,
        joined,
        formationOptions: shared([host, ...joined], 'formationOptions'),
        prebattleRules: shared([host, ...joined], 'prebattleRules'),
      },
    ]
  })
  return folded.map((unit) =>
    !unit.prebattleRules.includes('scouts') && scoutingPassengers(folded, unit.host).length
      ? {
          ...unit,
          prebattleRules: [...unit.prebattleRules, 'scouts'],
          ...(unit.host.scoutsTransport ? { scoutsTransport: unit.host.scoutsTransport } : {}),
        }
      : unit,
  )
}

const legacyScoutsTransport: ScoutsTransport = {
  keyword: 'DEDICATED TRANSPORT',
  passengers: 'every-model-has-scouts',
  whollyWithin: 'own-deployment-zone',
}

/** Those embarked in a Dedicated Transport where every one has Scouts, else none, as the Scouts core rule says. */
export function scoutingPassengers<T extends Deployable<UnitKey>>(
  units: readonly Pick<AttachedUnit<T>, 'host' | 'joined' | 'prebattleRules'>[],
  transport: T,
) {
  const { keyword, passengers } = transport.scoutsTransport ?? legacyScoutsTransport
  if (!transport.keywords?.some((held) => held.toUpperCase() === keyword)) return []
  const aboard = units.filter(({ host }) => host.embarkedIn !== undefined && host.embarkedIn === transport.key)
  return passengers === 'every-model-has-scouts' && aboard.every((unit) => unit.prebattleRules.includes('scouts')) ? aboard : []
}

export const joinedWith = (joined: readonly string[]) => `with ${formatList(joined)}`

export const attachedUnitName = (name: string, joined: readonly string[]) => (joined.length ? `${name} ${joinedWith(joined)}` : name)

export const attachedUnitCount = (units: readonly Attached<UnitKey>[]) => attachedUnitList(units).length

const byPosition = (picks: readonly { attachedTo?: number }[]) => picks.map(({ attachedTo }, key) => ({ key, attachedTo }))

export const listUnitCount = (picks: readonly { attachedTo?: number }[]) => attachedUnitCount(byPosition(picks))

export const savedListUnitCount = (picks: string) => listUnitCount(JSON.parse(picks) as { attachedTo?: number }[])

/** By position, through the unit they all joined, since a Chronomancer's own link says nothing about the Overlord beside it. */
export function attachedUnit(units: readonly { attachedTo?: number }[], position: number): number[] {
  return attachedUnits(byPosition(units), position).flatMap(({ key }) => (key === position ? [] : [key]))
}

/**
 * An attachment holds only while both units stand, so a member that falls or leaves the battlefield is cut from its unit at both ends.
 */
export function standingAttachments<T extends { attachedTo?: number }>(picks: readonly T[], stands: (index: number) => boolean): T[] {
  return picks.map((pick, index) => ({
    ...pick,
    attachedTo: stands(index) && pick.attachedTo !== undefined && stands(pick.attachedTo) ? pick.attachedTo : undefined,
  }))
}

export function attachmentHost(units: readonly { attachedTo?: number }[], position: number): number {
  const positioned = byPosition(units)
  return positioned[position] ? attachedHost(positioned, positioned[position]).key : position
}

/** Anything attached to it stands alone rather than pointing at a gap. */
export function withoutUnit<T extends Attached<UnitKey>>(units: readonly T[], key: T['key']): T[] {
  return units.flatMap((unit) => (unit.key === key ? [] : [unit.attachedTo === key ? { ...unit, attachedTo: undefined } : unit]))
}

/**
 * The units standing and every destroyed unit a standing one is attached through, so characters stay with their destroyed bodyguard,
 * where the player last saw them.
 */
export function remainingUnits<T extends Attached<UnitKey> & { destroyed: boolean }>(units: readonly T[]): T[] {
  const held = new Set<T>()
  for (const unit of units) {
    if (unit.destroyed) continue
    const host = attachedHost(units, unit)
    // The same lookup `attachedHost` walks, so this reaches the host it found.
    for (let next = unit; next !== host;) {
      const joined = units.find((candidate) => candidate.key === next.attachedTo)
      if (!joined) break
      held.add(joined)
      next = joined
    }
  }
  return units.filter((unit) => !unit.destroyed || held.has(unit))
}

/** Counted from `remainingUnits`, as the Units list groups it, so the readout and the list agree. */
export function battleUnitCounts<T extends Deployable<UnitKey> & { destroyed: boolean; deployed: boolean }>(units: readonly T[]) {
  const remaining = remainingUnits(units)
  const standing = ({ host, joined }: AttachedUnit<T>) => [host, ...joined].some((unit) => !unit.destroyed)
  return {
    total: attachedUnitCount(units),
    standing: attachedUnitCount(remaining),
    // Grouped only through units on the battlefield, so one still in reserves never joins two deployed ones.
    deployed: attachedUnitList(remaining.filter((unit) => unit.deployed)).filter(standing).length,
  }
}

/** Deep Strike, Infiltrators and Scouts each need every model in the attached unit to have the ability. */
const shared = <T extends Deployable<UnitKey>>(units: readonly T[], field: 'formationOptions' | 'prebattleRules'): string[] =>
  [...(units[0]?.[field] ?? [])].filter((ability) => units.every((unit) => unit[field]?.includes(ability)))
