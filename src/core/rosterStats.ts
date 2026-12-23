import { attachedUnitList } from './attachedUnits'
import { type CombatMember, combatUnitTarget } from './combatUnit'
import { awardTotal, type MissionAward } from './scoring'

/** An invulnerable save against each kind of attack, as a Knight's is only against ranged ones; null where there is none. */
export type InvulnerableSave = { ranged: number | null; melee: number | null }
type DefenceGroup = { models: number; wounds: number; save: number; invulnerable: InvulnerableSave }
/** Models that save alike. */
type SaveGroup = DefenceGroup
export type UnitDefences = { name: string; groups: readonly DefenceGroup[] }

/**
 * A unit's models by how they defend against no opponent's rules, as the simulator fields them, so an Enhancement's or a
 * piece of wargear's wounds and saves count. Null where the simulator can't tell.
 */
function defencesOf(unit: CombatMember): DefenceGroup[] | null {
  const [printed, ranged, melee] = [undefined, 'ranged' as const, 'melee' as const].map(
    (phase) => combatUnitTarget(unit, phase).target?.groups,
  )
  if (!printed || !ranged || !melee || ranged.length !== melee.length) return null
  return ranged.map((group, at) => ({
    models: group.models,
    wounds: group.wounds,
    // A save only one kind of attack changes is the unit's as printed.
    save: group.save === melee[at]!.save ? group.save : (printed[at] ?? group).save,
    invulnerable: { ranged: group.invulnerable ?? null, melee: melee[at]!.invulnerable ?? null },
  }))
}

/** Every unit's defences. One whose datasheet can't be read is named in `unread` rather than left out of the count unsaid. */
export function rosterDefences(units: readonly { name: string; unit: CombatMember | null }[]) {
  const read = units.map(({ name, unit }) => ({ name, groups: unit ? defencesOf(unit) : null }))
  return {
    units: read.flatMap(({ name, groups }): UnitDefences[] => (groups ? [{ name, groups }] : [])),
    unread: read.flatMap(({ name, groups }) => (groups ? [] : [name])),
  }
}

const total = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0)

export const rosterWounds = (units: readonly UnitDefences[]) =>
  total(units.flatMap(({ groups }) => groups.map((group) => group.models * group.wounds)))

/** Models and wounds at each save, the best save first and, within one, the best invulnerable save. */
export function saveSpread(units: readonly UnitDefences[]): SaveGroup[] {
  const spread = new Map<string, SaveGroup>()
  for (const { save, invulnerable, models, wounds } of units.flatMap(({ groups }) => groups)) {
    const key = JSON.stringify([save, invulnerable.ranged, invulnerable.melee])
    const held = spread.get(key) ?? { save, invulnerable, models: 0, wounds: 0 }
    spread.set(key, { ...held, models: held.models + models, wounds: held.wounds + models * wounds })
  }
  const rank = ({ ranged, melee }: InvulnerableSave) => (ranged ?? 7) + (melee ?? 7)
  return [...spread.values()].toSorted((left, right) => left.save - right.save || rank(left.invulnerable) - rank(right.invulnerable))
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
  targets: number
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
      fixed: fixed ? Math.min(fixed.vp * targets, fixedCap(key) ?? Infinity) : null,
      tactical: tactical ? awardTotal(tactical, targets) : null,
    })
  }
  return { scores, uncalculated }
}

/** The list's models with at least that many Wounds, or its units with at least that Starting Strength, an Attached unit's models counted together. */
function targetsOf(units: readonly UnitDefences[], { entity, characteristic, min }: Counted) {
  const strength = (unit: UnitDefences) => total(unit.groups.map((group) => group.models))
  const counted = units.filter((unit) => characteristic === 'wounds' || strength(unit) >= min)
  if (characteristic === 'starting-strength') return entity === 'unit' ? counted.length : total(counted.map(strength))
  const tough = counted.map((unit) => total(unit.groups.filter((group) => group.wounds >= min).map((group) => group.models)))
  return entity === 'model' ? total(tough) : tough.filter(Boolean).length
}
