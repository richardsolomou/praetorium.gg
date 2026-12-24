import { formatList } from './text.ts'

type UnitKey = string | number
type Attached<Key extends UnitKey> = { key: Key; attachedTo?: Key }

export type Deployable<Key extends UnitKey> = Attached<Key> & {
  formationOptions?: readonly string[]
  prebattleRules?: readonly string[]
  /** The transport it is embarked within, by key, as a battle's unit holds it. */
  embarkedIn?: Key
  keywords?: readonly string[]
}

/**
 * One attached unit, as the game counts units rather than as a list stores them.
 *
 * The joined unit is the host: an attached unit keeps the bodyguard's name and its
 * place on the shelf, which is where a player looks for it.
 */
export type AttachedUnit<T> = {
  host: T
  /** The characters attached to it, in the order the list keeps them. */
  joined: T[]
  formationOptions: string[]
  prebattleRules: string[]
}

/**
 * Every entry one attached unit is kept in, the host first.
 *
 * A character and the unit it joined are one unit once the armies are set, so where
 * they start is one answer for all of them. Asking it of the entry a player happened
 * to press would leave a Lord of Contagion in deep strike and his Plague Marines on
 * the battlefield — two halves of one unit in two places.
 *
 * A unit naming a host the log does not hold stands alone rather than disappearing.
 */
export function attachedUnits<T extends Attached<UnitKey>>(units: readonly T[], key: T['key']): T[] {
  const unit = units.find((candidate) => candidate.key === key)
  if (!unit) return []
  const host = attachedHost(units, unit)
  return [host, ...units.filter((candidate) => candidate !== host && attachedHost(units, candidate) === host)]
}

/**
 * The bodyguard unit at the bottom of a chain of attachments. A Loyal Protector joins a
 * Command Squad before that squad leads its bodyguard unit, so all three are one unit.
 * A loop has no bottom, so each unit in it stands alone.
 */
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

/**
 * An army folded into the units it is actually played as, in list order. A Dedicated Transport makes the Scouts move
 * where it carries only units that have Scouts (`scoutingPassengers`).
 */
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
      ? { ...unit, prebattleRules: [...unit.prebattleRules, 'scouts'] }
      : unit,
  )
}

const isDedicatedTransport = (unit: Deployable<UnitKey>) =>
  Boolean(unit.keywords?.some((keyword) => keyword.toLowerCase() === 'dedicated transport'))

/**
 * The units a Dedicated Transport makes the Scouts move for: those embarked within it, where every one has Scouts, as the
 * Scouts core rule lets it. Empty where it is no Dedicated Transport, carries nothing, or carries a unit without Scouts.
 */
export function scoutingPassengers<T extends Deployable<UnitKey>>(
  units: readonly Pick<AttachedUnit<T>, 'host' | 'joined' | 'prebattleRules'>[],
  transport: T,
) {
  if (!isDedicatedTransport(transport)) return []
  const aboard = units.filter(({ host }) => host.embarkedIn !== undefined && host.embarkedIn === transport.key)
  return aboard.every((unit) => unit.prebattleRules.includes('scouts')) ? aboard : []
}

/** The leaders and support standing with a unit, as a player reads them after its name. */
export const joinedWith = (joined: readonly string[]) => `with ${formatList(joined)}`

/** An attached unit in words: the unit the others joined, then who joined it. */
export const attachedUnitName = (name: string, joined: readonly string[]) => (joined.length ? `${name} ${joinedWith(joined)}` : name)

export const attachedUnitCount = (units: readonly Attached<UnitKey>[]) => attachedUnitList(units).length

/** A list's picks in the space their `attachedTo` is written in: each one's position. */
const byPosition = (picks: readonly { attachedTo?: number }[]) => picks.map(({ attachedTo }, key) => ({ key, attachedTo }))

/** How many units a list fields, its picks named by position. */
export const listUnitCount = (picks: readonly { attachedTo?: number }[]) => attachedUnitCount(byPosition(picks))

/** How many units a saved list fields, from its stored picks. */
export const savedListUnitCount = (picks: string) => listUnitCount(JSON.parse(picks) as { attachedTo?: number }[])

/**
 * The other units in the list that are the same unit as this one, by position.
 *
 * An Attached unit is one unit however many entries the list keeps it in: the
 * bodyguard unit, its Leader, and its Support unit. So a
 * character reaches its siblings through the unit they all joined rather than
 * through each other — asking only what this entry is attached to would tell a
 * Chronomancer nothing about the Overlord standing beside it, and an enhancement
 * that speaks of the bearer's unit means every model in it.
 */
export function attachedUnit(units: readonly { attachedTo?: number }[], position: number): number[] {
  return attachedUnits(byPosition(units), position).flatMap(({ key }) => (key === position ? [] : [key]))
}

/**
 * A battle's picks as its simulator fields them: an attachment holds only while both units stand, so a member that falls
 * or leaves the battlefield is cut from its unit at both ends, and those left with it stand alone.
 */
export function standingAttachments<T extends { attachedTo?: number }>(picks: readonly T[], stands: (index: number) => boolean): T[] {
  return picks.map((pick, index) => ({
    ...pick,
    attachedTo: stands(index) && pick.attachedTo !== undefined && stands(pick.attachedTo) ? pick.attachedTo : undefined,
  }))
}

/** The position of the bodyguard unit a list entry is part of, following a Loyal Protector through its Command Squad. */
export function attachmentHost(units: readonly { attachedTo?: number }[], position: number): number {
  const positioned = byPosition(units)
  return positioned[position] ? attachedHost(positioned, positioned[position]).key : position
}

/** The list without one unit; anything attached to it stands alone rather than pointing at a gap. */
export function withoutUnit<T extends Attached<UnitKey>>(units: readonly T[], key: T['key']): T[] {
  return units.flatMap((unit) => (unit.key === key ? [] : [unit.attachedTo === key ? { ...unit, attachedTo: undefined } : unit]))
}

/**
 * What is left of an army, as its battle's Units list draws it: the units standing, and every destroyed unit a standing one
 * is attached through, its bodyguard and a Command Squad a Loyal Protector joined on the way. So the characters a destroyed
 * bodyguard leaves stay one unit with it, where the player last saw them. A loop has no bottom, so its units stand alone,
 * as `attachedHost` draws them, and none is held.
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

/**
 * Counts the units an army plays after attached datasheets have formed one unit.
 *
 * What stands is counted from `remainingUnits`, as the Units list groups it, so the readout and the list agree: the
 * characters left by a destroyed bodyguard read as the one unit they joined rather than one more each.
 */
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

/**
 * What the whole unit can do, which is only what every unit in it can do.
 *
 * Deep Strike, Infiltrators and Scouts each ask that every model in the unit has the
 * ability, so a character carrying one brings nothing to a bodyguard unit without it,
 * and a character without one takes it from a bodyguard unit that has it.
 */
const shared = <T extends Deployable<UnitKey>>(units: readonly T[], field: 'formationOptions' | 'prebattleRules'): string[] =>
  [...(units[0]?.[field] ?? [])].filter((ability) => units.every((unit) => unit[field]?.includes(ability)))
