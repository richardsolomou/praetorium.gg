import { type AttachedUnit, attachedUnitList, type Deployable } from './attachedUnits'
import { countBy, groupBy, uniqueBy } from './collections'
import { defaultSnapshot, type FieldedCombatant, unitTotal } from './combatantSnapshot'
import type { CombatantSnapshot } from './combatMatchup'
import { combatUnitTarget } from './combatUnit'
import { datasheetProfilesByKind } from './datasheetStructure'
import { awardTotal, type MissionAward } from './scoring'

/** At full strength; null where its datasheet, or one attached to it, can't be read. */
export type MeasuredUnit = { name: string; snapshot: CombatantSnapshot | null }

/** A unit attached to another is counted in the one it joined. */
export const measuredUnits = (
  names: readonly string[],
  combatants: readonly ((FieldedCombatant & { attachmentErrors: readonly object[] }) | null | undefined)[],
): MeasuredUnit[] =>
  names.map((name, at) => {
    const combatant = combatants[at]
    return {
      name,
      snapshot: combatant && !combatant.attachmentErrors.some((error) => 'unloaded' in error) ? defaultSnapshot(combatant) : null,
    }
  })

export const ROSTER_FIGURES = ['units', 'models', 'wounds', 'objectiveControl'] as const
export type RosterFigure = (typeof ROSTER_FIGURES)[number]

const TOTALS: Record<RosterFigure, (unit: CombatantSnapshot) => number | null> = {
  units: () => 1,
  models: (unit) => total([unit, ...(unit.companions ?? [])].map(({ models }) => models)),
  wounds: (unit) => unitTotal(unit, 'wounds'),
  objectiveControl: (unit) => unitTotal(unit, 'objective-control'),
}

/** `uncounted` names units whose datasheet doesn't say, so a total short of them is never read as whole. */
export function rosterFigures(units: readonly MeasuredUnit[]): Record<RosterFigure, { total: number; uncounted: string[] }> {
  const figure = (read: (unit: CombatantSnapshot) => number | null) => {
    const totals = units.map(({ name, snapshot }) => ({ name, value: snapshot && read(snapshot) }))
    return {
      total: total(totals.map(({ value }) => value ?? 0)),
      uncounted: totals.flatMap(({ name, value }) => (value === null ? [name] : [])),
    }
  }
  return {
    // A unit counts as one whether or not its datasheet can be read.
    units: { total: units.length, uncounted: [] },
    models: figure(TOTALS.models),
    wounds: figure(TOTALS.wounds),
    objectiveControl: figure(TOTALS.objectiveControl),
  }
}

/** As "Boyz ×3, Trukk", in the order each first comes. */
export const countedNames = (names: readonly string[]) =>
  [...countBy(names, (name) => name)].map(([name, count]) => (count > 1 ? `${name} ×${count}` : name)).join(', ')

/** Split by attack, as a Knight's is only against ranged ones. */
export type InvulnerableSave = { ranged: number | null; melee: number | null }
/** In an attached unit `datasheet` can be a leader's. */
type DefenceGroup = { datasheet: string; models: number; toughness: number; wounds: number; save: number; invulnerable: InvulnerableSave }
export type UnitDefences = { name: string; groups: readonly DefenceGroup[] }

/** As the simulator fields them, so an Enhancement's or wargear's wounds and saves count; null where it can't tell. */
function defencesOf(unit: CombatantSnapshot): DefenceGroup[] | null {
  const [printed, ranged, melee] = [undefined, 'ranged' as const, 'melee' as const].map(
    (phase) => combatUnitTarget(unit, phase).target?.groups,
  )
  if (!printed || !ranged || !melee || ranged.length !== melee.length) return null
  const { members } = combatUnitTarget(unit, 'ranged')
  const sheets = [unit, ...(unit.companions ?? [])].map(({ sheet }) => sheet.name)
  return ranged.map((group, at) => {
    // A characteristic only one kind of attack changes is the unit's as printed.
    const either = (kind: 'toughness' | 'save') => (group[kind] === melee[at]![kind] ? group : (printed[at] ?? group))[kind]
    return {
      datasheet: sheets[members[at] ?? 0]!,
      models: group.models,
      wounds: group.wounds,
      toughness: either('toughness'),
      save: either('save'),
      invulnerable: { ranged: group.invulnerable ?? null, melee: melee[at]!.invulnerable ?? null },
    }
  })
}

/** A unit whose defences can't be read is named in `unread` rather than left out unsaid. */
export function rosterDefences(units: readonly MeasuredUnit[]) {
  const read = units.map(({ name, snapshot }) => ({ name, groups: snapshot && defencesOf(snapshot) }))
  return {
    units: read.flatMap(({ name, groups }): UnitDefences[] => (groups ? [{ name, groups }] : [])),
    unread: read.flatMap(({ name, groups }) => (groups ? [] : [name])),
  }
}

const total = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0)

/** The toughest first and, within a Toughness, the best save. */
export function durability(units: readonly UnitDefences[]) {
  const rank = ({ ranged, melee }: InvulnerableSave) => (ranged ?? 7) + (melee ?? 7)
  const held = units.flatMap(({ groups }, unit) => groups.map((group) => ({ unit, group })))
  const alike = groupBy(held, ({ group }) =>
    JSON.stringify([group.toughness, group.save, group.invulnerable.ranged, group.invulnerable.melee]),
  )
  return [...alike]
    .map(([key, members]) => {
      const { toughness, save, invulnerable } = members[0]!.group
      return {
        key,
        toughness,
        save,
        invulnerable,
        models: total(members.map(({ group }) => group.models)),
        wounds: total(members.map(({ group }) => group.models * group.wounds)),
        // Models of one unit split by their Wounds are still the one datasheet.
        datasheets: uniqueBy(members, ({ unit, group }) => `${unit}:${group.datasheet}`).map(({ group }) => group.datasheet),
      }
    })
    .toSorted(
      (left, right) => right.toughness - left.toughness || left.save - right.save || rank(left.invulnerable) - rank(right.invulnerable),
    )
}

/**
 * A unit moves together, so mixed or attached models go by the slowest; `move` is as printed, a dash included, and units
 * with no distance come last.
 */
export function unitsByMove(units: readonly MeasuredUnit[]) {
  const moves = units.flatMap(({ name, snapshot }) => {
    const printed = (snapshot ? [snapshot, ...(snapshot.companions ?? [])] : []).flatMap(({ sheet }) =>
      datasheetProfilesByKind(sheet).unit.map((profile) => profile.values.find(({ kind }) => kind === 'movement')?.value.trim() ?? '-'),
    )
    const slowest = printed
      .map((move) => ({ move, inches: Number.parseInt(move, 10) || 0 }))
      .toSorted((left, right) => left.inches - right.inches)[0]
    return slowest ? [{ ...slowest, name }] : []
  })
  return [...groupBy(moves, ({ move }) => move)]
    .map(([move, held]) => ({ move, inches: held[0]!.inches, units: held.map(({ name }) => name) }))
    .toSorted((left, right) => right.inches - left.inches)
}

export const DEPLOYMENTS = ['deep-strike', 'infiltrators', 'scouts', 'embarked'] as const

/**
 * An ability is the unit's only where everything in it has it (`attachedUnitList`), and a transport carrying only Scouts
 * units has their Scouts move.
 */
export function deployments(units: readonly Deployable<number>[]): Record<(typeof DEPLOYMENTS)[number], number[]> {
  const list: AttachedUnit<Deployable<number>>[] = attachedUnitList(units)
  const keys = (holds: (unit: AttachedUnit<Deployable<number>>) => boolean) => list.filter(holds).map(({ host }) => host.key)
  return {
    'deep-strike': keys((unit) => unit.formationOptions.includes('deep-strike')),
    infiltrators: keys((unit) => unit.prebattleRules.includes('infiltrators')),
    scouts: keys((unit) => unit.prebattleRules.includes('scouts')),
    embarked: keys(({ host }) => host.embarkedIn !== undefined),
  }
}

/**
 * An Attached unit counts once and an embarked unit with its transport; reserves are chosen at the table, so they still
 * count.
 */
export const rosterDrops = <Key extends string | number>(
  units: readonly { key: Key; attachedTo?: Key }[],
  embarked: (key: Key) => boolean,
): number => attachedUnitList(units).filter(({ host }) => !embarked(host.key)).length

/** Read from a card's `noEnemy` swap: models or units with at least `min` of the characteristic. */
type Counted = { entity: 'model' | 'unit'; characteristic: 'wounds' | 'starting-strength'; min: number }
type SecondaryCard = { key: string; name: string; awards: readonly MissionAward[]; whenDrawn: { noEnemy?: Counted } | null }
/** `fixed` is over the whole battle, `tactical` each time the card is scored; null in a mode the card isn't played in. */
export type KillScore = {
  key: string
  name: string
  counts: Counted
  /** Once for each target. */
  targets: string[]
  fixed: number | null
  tactical: number | null
}

/**
 * The pack types an award's VP but not what earns it, so only cards scorable at either turn's end with a `noEnemy` swap and
 * one award paid per kill are scored; any other is `uncalculated` rather than read from its words.
 */
export function killScores(cards: readonly SecondaryCard[], units: readonly UnitDefences[], fixedCap: (card: string) => number | null) {
  const scores: KillScore[] = []
  const uncalculated: { key: string; name: string }[] = []
  for (const { key, name, awards, whenDrawn } of cards) {
    if (!awards.length || !awards.every(({ trigger }) => trigger.timing === 'end-of-turn' && trigger.playerTurn === 'either')) continue
    const counts = whenDrawn?.noEnemy
    const modes = (['fixed', 'tactical'] as const).map((mode) => awards.filter((award) => award.mode === mode))
    const typed = modes.every((played) => played.length < 2 && played.every((award) => award.per === 'each'))
    if (!counts || !typed || awards.some(({ mode }) => mode !== 'fixed' && mode !== 'tactical')) {
      uncalculated.push({ key, name })
      continue
    }
    const targets = targetsOf(units, counts)
    const [[fixed], [tactical]] = modes as [MissionAward[], MissionAward[]]
    scores.push({
      key,
      name,
      counts,
      targets,
      // A fixed card pays again each turn, so an award's own maximum isn't the battle's: the pack's cap on the card is.
      fixed: fixed ? Math.min(fixed.vp * targets.length, fixedCap(key) ?? Infinity) : null,
      tactical: tactical ? awardTotal(tactical, targets.length) : null,
    })
  }
  return { scores, uncalculated }
}

/** An Attached unit's models are counted together for Starting Strength. */
function targetsOf(units: readonly UnitDefences[], { entity, characteristic, min }: Counted): string[] {
  return units.flatMap(({ name, groups }) => {
    const strength = total(groups.map((group) => group.models))
    const counted = characteristic === 'wounds' ? groups.filter((group) => group.wounds >= min) : strength >= min ? groups : []
    if (entity === 'unit') return counted.length ? [name] : []
    return counted.flatMap(({ datasheet, models }) => Array.from({ length: models }, () => datasheet))
  })
}
