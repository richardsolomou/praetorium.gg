import { type AttachedUnit, attachedUnitList, type Deployable } from './attachedUnits'
import { countBy, groupBy, uniqueBy } from './collections'
import { defaultSnapshot, type FieldedCombatant, unitTotal } from './combatantSnapshot'
import type { CombatantSnapshot } from './combatMatchup'
import { combatUnitTarget } from './combatUnit'
import { datasheetProfilesByKind } from './datasheetStructure'
import { awardTotal, type MissionAward } from './scoring'

/** One unit of a list by name, at full strength; null where its datasheet, or one attached to it, can't be read. */
export type MeasuredUnit = { name: string; snapshot: CombatantSnapshot | null }

/** A list's units as a combatant read answers them, a unit attached to another counted in the one it joined. */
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

/** What a list is compared by, each a total over its units. */
export const ROSTER_FIGURES = ['units', 'models', 'wounds', 'objectiveControl'] as const
export type RosterFigure = (typeof ROSTER_FIGURES)[number]

const TOTALS: Record<RosterFigure, (unit: CombatantSnapshot) => number | null> = {
  units: () => 1,
  models: (unit) => total([unit, ...(unit.companions ?? [])].map(({ models }) => models)),
  wounds: (unit) => unitTotal(unit, 'wounds'),
  objectiveControl: (unit) => unitTotal(unit, 'objective-control'),
}

/**
 * Each figure's total, for a player's roster and a tournament list alike, with the units it had to leave out: `uncounted`
 * names those whose datasheet doesn't say, so a total short of them is never read as whole.
 */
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

/** Names with their copies counted, as "Boyz ×3, Trukk", in the order each first comes. */
export const countedNames = (names: readonly string[]) =>
  [...countBy(names, (name) => name)].map(([name, count]) => (count > 1 ? `${name} ×${count}` : name)).join(', ')

/** An invulnerable save against each kind of attack, as a Knight's is only against ranged ones; null where there is none. */
export type InvulnerableSave = { ranged: number | null; melee: number | null }
/** `datasheet` is the one its models are fielded from, which in an attached unit can be a leader's. */
type DefenceGroup = { datasheet: string; models: number; toughness: number; wounds: number; save: number; invulnerable: InvulnerableSave }
export type UnitDefences = { name: string; groups: readonly DefenceGroup[] }

/**
 * A unit's models by how they defend against no opponent's rules, as the simulator fields them, so an Enhancement's or a
 * piece of wargear's wounds and saves count. Null where the simulator can't tell.
 */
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

/** Every unit's defences. One whose defences can't be read is named in `unread` rather than left out unsaid. */
export function rosterDefences(units: readonly MeasuredUnit[]) {
  const read = units.map(({ name, snapshot }) => ({ name, groups: snapshot && defencesOf(snapshot) }))
  return {
    units: read.flatMap(({ name, groups }): UnitDefences[] => (groups ? [{ name, groups }] : [])),
    unread: read.flatMap(({ name, groups }) => (groups ? [] : [name])),
  }
}

const total = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0)

/**
 * The models that defend alike and the datasheets they are of, once for each unit that has them, the toughest first and,
 * within a Toughness, the best save.
 */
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
 * The units by how far they move, fastest first. A unit moves together, so one with models of several Moves, or with
 * others attached to it, goes by the slowest. `move` is as its datasheet prints it, a dash included, and those that
 * print no distance come last.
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

/** How units may start or move before the battle, as `deploymentRules` reads it of each. */
export const DEPLOYMENTS = ['deep-strike', 'infiltrators', 'scouts', 'embarked'] as const

/**
 * The units with each way of deploying, by the key of the unit the others joined. An ability is the unit's only where
 * everything in it has it (`attachedUnitList`), and a transport carrying only Scouts units has their Scouts move.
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
 * How many times the list is set down as the armies deploy: an Attached unit once, and a unit that starts in a transport
 * with the transport. Units held in reserves are chosen at the table, so they still count here.
 */
export const rosterDrops = <Key extends string | number>(
  units: readonly { key: Key; attachedTo?: Key }[],
  embarked: (key: Key) => boolean,
): number => attachedUnitList(units).filter(({ host }) => !embarked(host.key)).length

/** The enemies a card may be swapped for want of: models or units with at least `min` of the characteristic. */
type Counted = { entity: 'model' | 'unit'; characteristic: 'wounds' | 'starting-strength'; min: number }
type SecondaryCard = { key: string; name: string; awards: readonly MissionAward[]; whenDrawn: { noEnemy?: Counted } | null }
/** What a list gives up to one card: `fixed` over the whole battle, `tactical` each time the card is scored. Null in a mode the card isn't played in. */
export type KillScore = {
  key: string
  name: string
  counts: Counted
  /** The datasheet each target model is of, or the name of each target unit, once for each. */
  targets: string[]
  fixed: number | null
  tactical: number | null
}

/**
 * What the list can give up to the secondaries scored for destroying its units.
 *
 * The mission pack types an award's VP but not what earns it, so this reads only what is typed. A card that can score at
 * the end of either player's turn is one scored for destroying units, as positions and actions score in a turn of their
 * own. One that may be swapped while no enemy model or unit has a characteristic at a value (`noEnemy`) scores for those,
 * where its mode has one award paid for each. Any other is `uncalculated` rather than read from its name or its words.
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

/**
 * The list's models with at least that many Wounds, or its units with at least that Starting Strength, an Attached unit's
 * models counted together.
 */
function targetsOf(units: readonly UnitDefences[], { entity, characteristic, min }: Counted): string[] {
  return units.flatMap(({ name, groups }) => {
    const strength = total(groups.map((group) => group.models))
    const counted = characteristic === 'wounds' ? groups.filter((group) => group.wounds >= min) : strength >= min ? groups : []
    if (entity === 'unit') return counted.length ? [name] : []
    return counted.flatMap(({ datasheet, models }) => Array.from({ length: models }, () => datasheet))
  })
}
