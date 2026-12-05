/**
 * Roster grades: what a roster can do on the table, scored 0–100 and graded A–D, never a prediction of who wins.
 *
 * Like Lighthouse, each measure scores the percentile it reaches among real examples, tournament lists of the
 * same battle size (see `rosterGradeCalibration`). Every score is centred on the list's own faction, since the
 * simulator's blind spots, such as stratagems and conditional rules, fall unevenly across factions.
 */
import { isKotcLimit } from './battle'
import type { CombatPhase } from './combat'
import type { CombatRuleRecord } from './combatRules'
import { countLabel } from './text'
import { CALIBRATED, EXPECTED_TOOLS, PEERS, type CalibratedSize, type Peers } from './rosterGradeCalibration'
import type { MoveSource } from './unitReach'

export type Grade = 'A' | 'B' | 'C' | 'D'
export type ReferenceTargetKey = 'horde' | 'elite' | 'vehicle' | 'heavyVehicle' | 'monster'

/** Fixed archetypes every list is measured against, named as the reference data names them. */
export const REFERENCE_TARGETS: readonly {
  key: ReferenceTargetKey
  label: string
  target: string
  /** The target counted, as in "2.4 Rhinos". */
  many: string
  /**
   * How many of the target a unit is measured against at once, so it can be credited with more than one; the
   * horde stays one squad, since Blast adds attacks for every five models in the target.
   */
  copies: number
  faction: string
  unit: string
  models?: number
}[] = [
  {
    key: 'horde',
    label: 'Clear hordes',
    target: '20 Termagants',
    many: 'squads of 20 Termagants',
    copies: 1,
    faction: 'tyranids',
    unit: 'Termagants',
    models: 20,
  },
  {
    key: 'elite',
    label: 'Kill elite infantry',
    target: 'a Chaos Terminator Squad',
    many: 'Chaos Terminator Squads',
    copies: 3,
    faction: 'chaos-space-marines',
    unit: 'Chaos Terminator Squad',
    models: 5,
  },
  { key: 'vehicle', label: 'Kill vehicles', target: 'a Rhino', many: 'Rhinos', copies: 3, faction: 'space-marines', unit: 'Rhino' },
  {
    key: 'heavyVehicle',
    label: 'Kill heavy armour',
    target: 'a Leman Russ Battle Tank',
    many: 'Leman Russ Battle Tanks',
    copies: 3,
    faction: 'astra-militarum',
    unit: 'Leman Russ Battle Tank',
  },
  {
    key: 'monster',
    label: 'Kill monsters',
    target: 'a Carnifex',
    many: 'Carnifexes',
    copies: 3,
    faction: 'tyranids',
    unit: 'Carnifexes',
    models: 1,
  },
]

/** Nothing above Toughness 9 is allowed at King of the Colosseum, so heavy armour is never faced there. */
export const gradedTargets = (limit: number) => REFERENCE_TARGETS.filter((target) => target.key !== 'heavyVehicle' || !isKotcLimit(limit))

/**
 * The units every list has to survive two turns of, named as the reference data names them: two shoot each turn, and one
 * shoots, charges and fights (`turn`).
 */
export const REFERENCE_ATTACKERS: readonly {
  key: string
  label: string
  faction: string
  unit: string
  models: number
  turn: readonly CombatPhase[]
}[] = [
  { key: 'intercessors', label: '10 Intercessors', faction: 'space-marines', unit: 'Intercessor Squad', models: 10, turn: ['ranged'] },
  {
    key: 'eradicators',
    label: '3 Eradicators with melta rifles',
    faction: 'space-marines',
    unit: 'Eradicator Squad with Melta Rifles',
    models: 3,
    turn: ['ranged'],
  },
  {
    key: 'berzerkers',
    label: '10 Khorne Berzerkers',
    faction: 'world-eaters',
    unit: 'Khorne Berzerkers',
    models: 10,
    turn: ['ranged', 'melee'],
  },
]

/** The OC of a five-model squad, which a unit needs to match to contest an objective it holds. */
export const SQUAD_OC = 10
/** Cheap enough to spend on screening, an action or a home objective without leaving a hole: 5% of the battle size. */
export const screenPoints = (limit: number) => Math.floor(limit * 0.05)

const holds = (unit: GradedUnit) => unit.objectiveControl !== null && unit.objectiveControl >= SQUAD_OC
const isCheap = (unit: GradedUnit, limit: number) => unit.points > 0 && unit.points <= screenPoints(limit)
/** Whether the unit alone takes half the target's wounds in a turn, which is what names it against the target. */
export const takesHalf = (unit: Pick<GradedUnit, 'removes'>, key: ReferenceTargetKey) => (unit.removes[key] ?? 0) >= 0.5
const HOLD_LABEL = 'Hold objectives'
const SCREENS_LABEL = 'Screens and actions'

export type MetricKey = 'presence' | 'hold' | 'screens' | 'generation' | 'reach' | 'deployment' | ReferenceTargetKey | 'survive' | 'spread'

/** Four groups, each scored from its measures, the way Lighthouse rolls audits into categories. */
export const CATEGORIES: readonly { key: string; label: string; metrics: readonly MetricKey[] }[] = [
  { key: 'control', label: 'Board control', metrics: ['presence', 'hold', 'screens', 'generation'] },
  { key: 'mobility', label: 'Charge & deployment', metrics: ['reach', 'deployment'] },
  { key: 'damage', label: 'Damage', metrics: ['horde', 'elite', 'vehicle', 'heavyVehicle', 'monster'] },
  { key: 'durability', label: 'Durability', metrics: ['survive', 'spread'] },
]

export const calibratedSize = (limit: number): CalibratedSize =>
  isKotcLimit(limit)
    ? 600
    : ([1000, 2000, 3000] as const).reduce((nearest, size) => (Math.abs(size - limit) < Math.abs(nearest - limit) ? size : nearest))

export type GradedUnit = {
  name: string
  points: number
  /** Every model in the unit, attachments included. */
  models: number
  /** Whether the unit has the Transport keyword, so carrying other units is its job. */
  transport?: boolean
  move: number
  objectiveControl: number | null
  /** Whether every model in the unit, attachments included, has Deep Strike or Infiltrators. */
  deepStrike: boolean
  infiltrators: boolean
  /** The Scouts move every model in the unit has, or 0. */
  scouts: number
  chargeBonus: number
  /** Per target: the share of its wounds the unit alone takes in a turn, up to 1, or null when the simulator cannot say. */
  removes: Partial<Record<ReferenceTargetKey, number | null>>
  /** Per target: the share of `removes` its shooting alone takes; fighting adds the rest. Missing or null, all of it counts as shooting. */
  shooting?: Partial<Record<ReferenceTargetKey, number | null>>
  /** The distance the unit always Advances, in place of the roll. */
  fixedAdvance?: number
  /** Whether a standing rule lets the unit charge in a turn it Advanced. */
  advanceAndCharge?: boolean
  /** Per attached unit: what the rest of the unit removes, and the share of its wounds two turns take, with it left out. */
  without?: { name: string; removes: Partial<Record<ReferenceTargetKey, number | null>>; sustainedLoss?: number | null }[]
  /**
   * The share of the unit's wounds two turns of each reference attacker take, on average over the attackers, with the
   * unit's recovery resolving between the turns; null when it cannot be calculated.
   */
  sustainedLoss: number | null
  /** The same share with no recovery between the turns, where the unit has recovery to apply. */
  unrecoveredLoss?: number | null
  /** The recovery rules applied between the turns, by name. */
  recovery?: string[]
  /** A nearby unit whose aura adds to the unit's recovery, as it is measured: its rule, and the unit's share lost without it. */
  supportedBy?: { name: string; rule: string; sustainedLoss: number }[]
  /** The units this unit's aura adds to the recovery of, by name. */
  supports?: string[]
  unitGeneration?: UnitGeneration[]
  movementTools?: string[]
  /** The rules the measures apply, the ones they leave off and why, and the ones the simulator cannot model. */
  rules?: CombatRuleRecord
  /** Where `move` comes from: the slowest model, its printed Move and the rules that change it. */
  moveFrom?: MoveSource
  /** Each roster entry in the unit, with the wargear it is graded with. */
  entries?: GradedEntry[]
  /** Free wargear the unit leaves off that would change its characteristics, with each change. */
  wargearLeftOut?: WargearLeftOut[]
}

/**
 * A roster entry as graded: its 1-based position in the list, its wargear and, where the pick chose nothing, that it
 * was graded with its datasheet's default loadout.
 */
export type GradedEntry = { entry: number; name: string; wargear: string[]; defaultLoadout?: true }
/** Wargear left off, with each characteristic it would change, as "M 12\" → 8\"". */
export type WargearLeftOut = { wargear: string; changes: string[] }

/** Facts about creating a new unit, never an estimate of how many will be created or survive. */
export type UnitGeneration = { unit: string; trigger: 'shooting' | 'kill'; shared: boolean }

export type GradeRow = {
  key: MetricKey
  label: string
  /** 0 to 100: how far the measure sits from its peers' median on every army's spread, on the curve `scaled` draws. */
  score: number | null
  grade: Grade | null
  detail: string
  units?: string[]
  notCalculated?: string[]
  /** The roster entries of the units in `notCalculated`, so two same-named units with different loadouts stay apart. */
  notCalculatedEntries?: number[]
}

export type GradeCategory = { key: string; label: string; score: number | null; grade: Grade | null; rows: GradeRow[] }

/** A unit with the jobs the grades credit it with, named as their rows are. */
/** What an attached unit adds to its unit's damage: per target, the share of one target's wounds taken with it and without it. */
export type AttachedShare = {
  name: string
  targets: { target: string; with: number; without: number }[]
  /** The share of the unit's wounds two turns take with the attached unit and without it, where both were measured: lower survives better. */
  sustained?: { lostWith: number; lostWithout: number }
  /** Deprecated: `sustained` under the name clients read before it, with the same value. */
  volley?: { lostWith: number; lostWithout: number }
}
export type GradedUnitJobs = {
  name: string
  points: number
  models: number
  jobs: string[]
  attached?: AttachedShare[]
  /** Per target: the share of its wounds the unit alone takes in a turn, to two places, or null when it cannot be calculated. */
  shares?: Partial<Record<ReferenceTargetKey, number | null>>
  /** The share of the unit's wounds two turns take, to two places: with its recovery, without it, and the recovery applied. */
  sustained?: { lost: number; withoutRecovery?: number; recovery?: string[] }
  /** Each nearby unit whose aura the unit is measured with: the share of its wounds two turns take with the aura and without it. */
  supportedBy?: { name: string; rule: string; lostWith: number; lostWithout: number }[]
  /** Per 100 points: each target's share removed, and a durability index (`per100Points`). */
  per100Points?: { removes: Partial<Record<ReferenceTargetKey, number>>; durability: number | null }
  rules?: CombatRuleRecord
  entries?: GradedEntry[]
  wargearLeftOut?: WargearLeftOut[]
}

/**
 * `missing` names each reference target nothing in the list can take half of on its own, as in "a Rhino", and
 * `units` gives every unit the jobs it is credited with. `comparedWith` names the tournament lists its scores are centred
 * on, such as "Necrons" or, for a chapter with too few of its own, "Adeptus Astartes", or is null when it is placed
 * among every faction's; `calibration` says whether those were real lists of this size. `tournament` sets the
 * list beside its faction's winning lists, or is null without enough of them.
 */
export type RosterGrades = {
  /** The headline measures coverage of the jobs below, never strength. */
  kind: 'coverage'
  /** How the scores combine: each category's share of the overall, each measure's share of its category, and the clamp. */
  weights: GradeWeights
  score: number | null
  grade: Grade | null
  categories: GradeCategory[]
  missing: string[]
  units: GradedUnitJobs[]
  comparedWith: string | null
  calibration: { lists: 'tournament' | 'drawn'; since: string; until: string }
  tournament: TournamentComparison | null
  /** The roster entries no graded unit covers, as a pick the simulator could not field. */
  notGraded?: { entry: number; name: string }[]
  /** The disposition the list was built for; which missions it suits is not scored. */
  disposition?: { name: string; missionFit: 'not scored' }
}

export type GradeWeights = {
  categories: Record<string, number>
  measures: Partial<Record<MetricKey, number>>
  overall: string
}

/** Which winning lists staples come from: those fielding a roster's exact detachments, those sharing one, or the faction's. */
export type StapleCohort = 'detachments' | 'detachment' | 'faction'

/** A faction's winning lists need this many before the share of them fielding a unit means much. */
export const MIN_WINNING_LISTS = 10
/** A staple is a datasheet at least this share of the faction's winning lists field. */
export const STAPLE_SHARE = 0.3

/**
 * How a list's datasheets compare with what its faction's winning lists field: `stapleShare` is the share of its
 * points in staples, `leftOut` the staples it does without and `unproven` its datasheets no winning list fields.
 */
export type TournamentComparison = {
  lists: number
  cohort: StapleCohort
  stapleShare: number
  staples: { name: string; lists: number }[]
  leftOut: string[]
  unproven: string[]
}

/** The comparison for picks priced by datasheet, from how many of `lists` winning lists field each datasheet id. */
export function tournamentComparison(
  picks: readonly { entryId: string; name: string; points: number }[],
  winning: { lists: number; units: Readonly<Record<string, number>>; cohort: StapleCohort },
  nameOf: (entryId: string) => string,
): TournamentComparison | null {
  if (winning.lists < MIN_WINNING_LISTS) return null
  const staples = Object.entries(winning.units)
    .filter(([, count]) => count / winning.lists >= STAPLE_SHARE)
    .map(([entryId, lists]) => ({ entryId, name: nameOf(entryId), lists }))
    .toSorted((left, right) => right.lists - left.lists || left.name.localeCompare(right.name))
  const fielded = new Set(picks.map((pick) => pick.entryId))
  const isStaple = new Set(staples.map((staple) => staple.entryId))
  const total = picks.reduce((sum, pick) => sum + pick.points, 0)
  return {
    lists: winning.lists,
    cohort: winning.cohort,
    stapleShare: total ? picks.filter((pick) => isStaple.has(pick.entryId)).reduce((sum, pick) => sum + pick.points, 0) / total : 0,
    staples: staples.map(({ name, lists }) => ({ name, lists })),
    leftOut: staples.filter((staple) => !fielded.has(staple.entryId)).map((staple) => staple.name),
    unproven: [...new Set(picks.filter((pick) => !winning.units[pick.entryId]).map((pick) => pick.name))],
  }
}

/**
 * A score from a percentile among tournament lists: a typical one scores 70, the top tenth 90 or more and the
 * bottom tenth under 40, so a list a player would take to an event reads as good rather than as a coin flip.
 */
export const scaled = (percentile: number) =>
  piecewise(percentile, [
    [0, 0],
    [10, 40],
    [50, 70],
    [90, 90],
    [100, 100],
  ])

/** A starts at the 80th percentile `scaled` reads, B at about the 43rd and C at the 10th, with D below. */
export const gradeOf = (score: number | null): Grade | null =>
  score === null ? null : score >= 85 ? 'A' : score >= 65 ? 'B' : score >= 40 ? 'C' : 'D'

/** A straight line through each `[value, score]` point, held flat past the ends. */
function piecewise(value: number, points: readonly (readonly [number, number])[]) {
  const at = Math.min(Math.max(value, points[0]![0]), points.at(-1)![0])
  const after = Math.max(
    1,
    points.findIndex(([x]) => x >= at),
  )
  const [x0, y0] = points[after - 1]!
  const [x1, y1] = points[after]!
  return y0 + ((at - x0) / (x1 - x0)) * (y1 - y0)
}

/** The percentile a value reaches among the tournament lists; a value many lists share takes the middle of their run. */
export function percentileOf(value: number, quantiles: readonly number[]) {
  const step = 100 / (quantiles.length - 1)
  const first = quantiles.findIndex((quantile) => quantile >= value)
  if (first === -1) return 100
  if (quantiles[first] === value) {
    const last = quantiles.findLastIndex((quantile) => quantile === value)
    return ((first + last) / 2) * step
  }
  if (first === 0) return 0
  const below = quantiles[first - 1]!
  return (first - 1 + (value - below) / (quantiles[first]! - below)) * step
}

/**
 * Every measure counts the same within its category, and every category the same overall. Within one faction,
 * no measure separated lists that placed in the top four from the rest of their events by as much as a fifth
 * of a standard deviation. In about 940 games between two measured tournament lists, controlling for faction and
 * player rating, only unit count and even spread went with winning, by about 5 points of win rate per standard
 * deviation, and the player's rating mattered three times as much: too little to weight one job above another.
 */
const mean = (scores: readonly (number | null)[]) => {
  const scored = scores.filter((score) => score !== null)
  return scored.length ? scored.reduce((total, score) => total + score, 0) / scored.length : null
}

const twoDice = (needed: number) => {
  if (needed <= 2) return 1
  let ways = 0
  for (let first = 1; first <= 6; first++) for (let second = 1; second <= 6; second++) if (first + second >= needed) ways++
  return ways / 36
}

/** Gap between the deployment zones a unit must close: the Colosseum's 36″ board leaves 20″, the core deployments 24″. */
export const deploymentGap = (limit: number) => (isKotcLimit(limit) ? 20 : 24)

/** Each Advance the unit can make, equally likely: its fixed distance, or each face of the D6 it rolls. */
const advances = (unit: Pick<GradedUnit, 'fixedAdvance'>) => (unit.fixedAdvance ? [unit.fixedAdvance] : [1, 2, 3, 4, 5, 6])
const meanOver = (values: readonly number[], chance: (value: number) => number) =>
  values.reduce((total, value) => total + chance(value), 0) / values.length

/**
 * The chance a unit can charge an enemy standing at the edge of its own deployment zone in battle round one or two.
 *
 * It moves its full Move each round and Advances in round one before a charge in round two, by its roll or the
 * distance a standing rule fixes; a standing rule letting it charge after Advancing adds an Advance to the turn it
 * charges. Scouts and Infiltrators shorten the gap before the first turn, and Deep Strike sets it up 9″ away in round
 * two. Stratagems, once-per-battle rules, terrain and the opponent's own moves are ignored.
 */
export function reachChance(
  unit: Pick<GradedUnit, 'move' | 'deepStrike' | 'infiltrators' | 'scouts' | 'chargeBonus' | 'fixedAdvance' | 'advanceAndCharge'>,
  gap: number,
) {
  const start = Math.min(gap - unit.scouts, unit.infiltrators ? 9 : gap) - unit.chargeBonus
  // What two dice must roll after `moved`, with an Advance in the charging turn where the unit may charge after one.
  const charge = (moved: number) =>
    unit.advanceAndCharge ? meanOver(advances(unit), (advance) => twoDice(start - moved - advance)) : twoDice(start - moved)
  const firstRound = charge(unit.move)
  const secondRound = meanOver(advances(unit), (advance) => charge(2 * unit.move + advance))
  const walking = Math.max(firstRound, secondRound)
  return unit.deepStrike ? Math.max(walking, twoDice(9 - unit.chargeBonus)) : walking
}

const deploysEarly = (unit: GradedUnit) => unit.deepStrike || unit.infiltrators || unit.scouts > 0
const percent = (value: number) => `${Math.round(value * 100)}%`
/** The units' points-weighted average of a value, so a cheap unit sways it no more than its cost. */
const byPoints = (units: readonly GradedUnit[], value: (unit: GradedUnit) => number) => {
  const total = units.reduce((sum, unit) => sum + unit.points, 0)
  return total ? units.reduce((sum, unit) => sum + unit.points * value(unit), 0) / total : 0
}

const display = (percentile: number | null) => (percentile === null ? null : Math.round(scaled(percentile)))

/** The values each measure compares, every one higher for a list that does the job better. */
function gradeMeasures(units: readonly GradedUnit[], limit: number) {
  const gap = deploymentGap(limit)
  const measured = units.filter((unit) => unit.sustainedLoss !== null)
  const total = units.reduce((sum, unit) => sum + unit.points, 0)
  const [first = 0, second = 0] = units.map((unit) => unit.points).toSorted((left, right) => right - left)
  return {
    presence: units.length,
    hold: units.some((unit) => unit.objectiveControl !== null) ? units.filter(holds).length : null,
    screens: units.filter((unit) => isCheap(unit, limit)).length,
    reach: byPoints(units, (unit) => reachChance(unit, gap)),
    deployment: byPoints(units, (unit) => (deploysEarly(unit) ? 1 : 0)),
    ...(Object.fromEntries(
      gradedTargets(limit).map((target) => [
        target.key,
        // The Colosseum allows one Toughness 9 unit a side, so a third unit that could remove one has nothing to do.
        colosseumCapped(limit, target.key)
          ? Math.min(
              2,
              units.reduce((sum, unit) => sum + reachableShare(unit, target.key, gap, 1), 0),
            )
          : units.reduce((sum, unit) => sum + reachableShare(unit, target.key, gap), 0),
      ]),
    ) as Partial<Record<ReferenceTargetKey, number>>),
    survive: measured.length ? 1 - byPoints(measured, (unit) => unit.sustainedLoss!) : null,
    spread: total ? 1 - (first + second) / total : null,
  } satisfies Partial<Record<MetricKey, number | null>>
}

const colosseumCapped = (limit: number, key: ReferenceTargetKey) => isKotcLimit(limit) && (key === 'vehicle' || key === 'monster')

/**
 * The share of a target a unit takes in a turn: its shooting in full, and what its fighting adds by its chance to charge
 * by round two, as a slow melee unit reaches few targets in time. With `cap`, both count up to that many targets first.
 * A unit whose shooting could not be measured counts in full, as before fighting was weighted.
 */
function reachableShare(unit: GradedUnit, key: ReferenceTargetKey, gap: number, cap = Number.POSITIVE_INFINITY) {
  const best = Math.min(cap, unit.removes[key] ?? 0)
  const shooting = Math.min(cap, unit.shooting?.[key] ?? best)
  return shooting + (best - shooting) * reachChance(unit, gap)
}

/**
 * The values a list is placed by, null where it has none: every measure for a list with no units, and a damage
 * total of nothing beside units the simulator cannot calculate, since those could only add to it.
 */
export function scoredMeasures(units: readonly GradedUnit[], limit: number): Partial<Record<MetricKey, number | null>> {
  if (!units.length) return {}
  const measures: Partial<Record<MetricKey, number | null>> = gradeMeasures(units, limit)
  for (const target of gradedTargets(limit))
    if (!units.some((unit) => (unit.removes[target.key] ?? 0) > 0) && units.some((unit) => unit.removes[target.key] === null))
      measures[target.key] = null
  return measures
}

const median = (quantiles: readonly number[]) => quantiles[(quantiles.length - 1) / 2]!

/**
 * One army's lists often share most of their units, so its own spread can be narrow enough that a few percent of
 * damage or durability would swing a score from typical to the bottom tenth; reading the distance from its median on
 * `wide`, every army's quantiles, keeps a small gap small.
 */
const placeAmong = (value: number, own: readonly number[], wide?: readonly number[]) =>
  wide ? percentileOf(value - median(own) + median(wide), wide) : percentileOf(value, own)

type PlacementPeers = Pick<Peers, 'measures'> & Partial<Pick<Peers, 'categories' | 'overall'>>

/**
 * Where a list places among its peers: each measure's percentile, each category's average of those and its
 * percentile, the average category percentile and, with overall quantiles, that average's percentile. The
 * calibration places tournament lists the same way, so a peer group without category or overall quantiles yet
 * leaves those null. With `everyone`, every army's quantiles, each step is centred on the peers' median instead.
 */
export function placement(units: readonly GradedUnit[], limit: number, peers: PlacementPeers, everyone?: PlacementPeers) {
  const measures: Partial<Record<MetricKey, number | null>> = {}
  for (const [key, value] of Object.entries(scoredMeasures(units, limit)) as [MetricKey, number | null][]) {
    const own = peers.measures[key]
    // Most armies' Colosseum lists reach the two-target cap, so every army's median sits on it and any list above
    // its own army's median would read as the very top.
    const wide = colosseumCapped(limit, key as ReferenceTargetKey) ? undefined : everyone?.measures[key]
    measures[key] = own && value !== null ? placeAmong(value, own, wide) : null
  }
  const categories = CATEGORIES.map((category) => {
    const average = mean(category.metrics.map((key) => measures[key] ?? null))
    const own = peers.categories?.[category.key]
    return {
      key: category.key,
      average,
      percentile: average === null || !own ? null : placeAmong(average, own, everyone?.categories?.[category.key]),
    }
  })
  const overall = mean(categories.map(({ percentile }) => percentile))
  return {
    measures,
    categories,
    overall,
    overallPercentile: overall === null || !peers.overall ? null : placeAmong(overall, peers.overall, everyone?.overall),
  }
}

/**
 * The catalogue's own tournament lists, then its parent's, as "Imperium - Adeptus Astartes" for a chapter, and
 * every faction's last; a top-level name such as "Imperium" spans too many armies to compare with.
 */
function peerGroup(size: CalibratedSize, catalogueName: string) {
  const parts = catalogueName.split(' - ')
  for (let length = parts.length; length > 1; length--) {
    const peers = PEERS[size][parts.slice(0, length).join(' - ')]
    if (peers) return { peers, label: parts[length - 1]! }
  }
  return { peers: PEERS[size]['']!, label: null }
}

/** The grades for a roster's units, each a unit and everything attached to it, from the name of its army's catalogue. */
export function rosterGrades(
  units: readonly GradedUnit[],
  limit: number,
  catalogueName: string,
  {
    tournament = null,
    entries = [],
    disposition = null,
  }: {
    tournament?: TournamentComparison | null
    /** Every roster entry, so the grade can name those no unit covers. */
    entries?: readonly { entry: number; name: string }[]
    /** The name of the list's disposition. */
    disposition?: string | null
  } = {},
): RosterGrades {
  const size = calibratedSize(limit)
  const { peers, label: peerLabel } = peerGroup(size, catalogueName)
  const measures = gradeMeasures(units, limit)
  const everyone = PEERS[size]['']!
  const placed = placement(units, limit, peers, everyone)
  const score = (key: MetricKey) => placed.measures[key] ?? null
  const row = (key: MetricKey, label: string, percentile: number | null, detail: string, extra: Partial<GradeRow> = {}): GradeRow => {
    const shown = display(percentile)
    return { key, label, score: shown, grade: gradeOf(shown), detail, ...extra }
  }
  const named = (chosen: readonly GradedUnit[]) => chosen.map((unit) => unit.name)
  // A row's unmeasured units by name, with their roster entries, since two same-named units can carry different loadouts.
  const unmeasured = (chosen: readonly GradedUnit[]): Partial<GradeRow> => {
    if (!chosen.length) return {}
    const atEntries = chosen.flatMap((unit) => unit.entries?.map(({ entry }) => entry) ?? [])
    return { notCalculated: named(chosen), ...(atEntries.length ? { notCalculatedEntries: atEntries } : {}) }
  }
  const holders = units.filter(holds)
  const unknownControl = units.filter((unit) => unit.objectiveControl === null)
  const cheap = units.filter((unit) => isCheap(unit, limit))
  const early = units.filter(deploysEarly)
  const generation = units.flatMap((unit) =>
    (unit.unitGeneration ?? []).map((spawn) => {
      const condition = spawn.trigger === 'kill' ? 'requires a qualifying kill' : 'uses shooting'
      const sharedLimit = spawn.shared ? '; once per turn across your army' : ''
      return `${unit.name} → ${spawn.unit} (${condition}${sharedLimit})`
    }),
  )
  const gap = deploymentGap(limit)
  const rows: GradeRow[] = [
    // Placed against its own army's lists: an elite army fields few units and a horde many, and neither is a target.
    // It counts the units graded, which `notGraded` says can be fewer than the list's entries.
    row('presence', 'Board presence', score('presence'), `${countLabel(units.length, 'unit')} graded`),
    row(
      'hold',
      HOLD_LABEL,
      score('hold'),
      measures.hold === null
        ? "No unit's objective control could be counted"
        : `${countLabel(holders.length, 'unit')} with OC ${SQUAD_OC} or more, enough to contest a five-model squad`,
      { units: named(holders), ...unmeasured(unknownControl) },
    ),
    row(
      'screens',
      SCREENS_LABEL,
      score('screens'),
      `${countLabel(cheap.length, 'unit')} at ${screenPoints(limit)} points or less, 5% of the battle size, cheap enough to screen or do actions`,
      { units: named(cheap) },
    ),
    ...(generation.length
      ? [
          row(
            'generation',
            'Unit generation',
            null,
            'Extra units may screen space. Their future number, objective control, actions and damage are not scored.',
            { units: generation },
          ),
        ]
      : []),
    row(
      'reach',
      'Charge reach',
      score('reach'),
      `${percent(measures.reach)} of your points can charge across the ${gap}″ gap by round two, on average, Advancing in round one. Each unit's Move, a fixed Advance and a standing Advance and charge count; other moves are listed, not scored, and stratagems and once-per-battle rules are off. Terrain, transports and later repositioning are not measured.`,
      { units: units.map((unit) => `${unit.name}: ${percent(reachChance(unit, gap))} by round two; ${movesOf(unit)}`) },
    ),
    row(
      'deployment',
      'Deployment options',
      score('deployment'),
      `${percent(measures.deployment)} of your points can deep strike, infiltrate or scout`,
      { units: named(early) },
    ),
  ]
  const missing: string[] = []
  for (const target of gradedTargets(limit)) {
    const removed = units.reduce((sum, unit) => sum + reachableShare(unit, target.key, gap), 0)
    // At the Colosseum the score counts at most one target a unit and two in all, which the row says beside the total.
    const counted = measures[target.key] ?? 0
    const capped = colosseumCapped(limit, target.key) && counted.toFixed(1) !== removed.toFixed(1)
    const alone = units.filter((unit) => takesHalf(unit, target.key))
    const notCalculated = units.filter((unit) => unit.removes[target.key] === null)
    rows.push(
      row(
        target.key,
        target.label,
        score(target.key),
        `Your units together remove ${removed.toFixed(1)} ${target.many} a turn, counting what they take in a fight by their chance to charge by round two${capped ? `; ${counted.toFixed(1)} count, at most one a unit and two in all` : ''}${alone.length ? '. These take half of one alone:' : ''}`,
        { units: named(alone), ...unmeasured(notCalculated) },
      ),
    )
    if (!alone.length && !notCalculated.length && EXPECTED_TOOLS[size].includes(target.key)) missing.push(target.target)
  }
  const unknown = units.filter((unit) => unit.sustainedLoss === null)
  // Each unit whose recovery gives back wounds between the turns, with what it loses with it and without it.
  const recovering = units.flatMap((unit) =>
    unit.recovery?.length && unit.sustainedLoss !== null && typeof unit.unrecoveredLoss === 'number'
      ? [
          `${unit.name}: ${percent(unit.sustainedLoss)} lost, ${percent(unit.unrecoveredLoss)} without recovery (${unit.recovery.join(', ')})`,
        ]
      : [],
  )
  rows.push(
    row(
      'survive',
      'Survive two turns',
      score('survive'),
      measures.survive === null
        ? 'No unit could be measured against two turns of attacks'
        : `Two turns of attacks from ${formatAttackers()} take ${percent(1 - measures.survive)} of a unit's wounds, on average by points, with each unit's recovery between the turns${recovering.length ? '. Recovery gives back:' : ''}`,
      { ...(recovering.length ? { units: recovering } : {}), ...unmeasured(unknown) },
    ),
    row('spread', 'Even spread', score('spread'), `Your two costliest units are ${percent(1 - (measures.spread ?? 1))} of the points`),
  )
  const categories = CATEGORIES.map((category, index) => {
    const members = rows.filter((candidate) => category.metrics.includes(candidate.key))
    const shown = display(placed.categories[index]!.percentile)
    return { key: category.key, label: category.label, score: shown, grade: gradeOf(shown), rows: members }
  })
  const overall = placed.overallPercentile
  const shown = categories.flatMap((category) => (category.score === null ? [] : [category.score]))
  // Lists that place usually stand out somewhere, so one middling at everything ranks low among them; it still
  // never reads as worse than its weakest category or better than its strongest.
  const total = overall === null ? null : Math.min(Math.max(display(overall)!, Math.min(...shown)), Math.max(...shown))
  return {
    kind: 'coverage',
    weights: weightsOf(categories),
    score: total,
    grade: gradeOf(total),
    categories,
    missing,
    units: units.map((unit) => ({
      name: unit.name,
      points: unit.points,
      models: unit.models,
      jobs: jobsOf(unit, limit),
      shares: sharesOf(unit),
      ...(per100Points(unit) ? { per100Points: per100Points(unit) } : {}),
      ...(sustainedOf(unit) ? { sustained: sustainedOf(unit) } : {}),
      ...(unit.without?.length ? { attached: attachedShares(unit, limit) } : {}),
      ...(unit.supportedBy?.length && unit.sustainedLoss !== null
        ? {
            supportedBy: unit.supportedBy.map(({ name, rule, sustainedLoss }) => ({
              name,
              rule,
              lostWith: share(unit.sustainedLoss!),
              lostWithout: share(sustainedLoss),
            })),
          }
        : {}),
      ...(unit.rules ? { rules: unit.rules } : {}),
      ...(unit.entries ? { entries: unit.entries } : {}),
      ...(unit.wargearLeftOut?.length ? { wargearLeftOut: unit.wargearLeftOut } : {}),
    })),
    comparedWith: peerLabel,
    calibration: { lists: size === 2000 ? 'tournament' : 'drawn', since: CALIBRATED.since, until: CALIBRATED.until },
    tournament,
    ...notGradedIn(units, entries),
    ...(disposition ? { disposition: { name: disposition, missionFit: 'not scored' as const } } : {}),
  }
}

/** Each scored category counts the same overall, and each scored measure the same within its category; unscored ones count 0. */
function weightsOf(categories: readonly GradeCategory[]): GradeWeights {
  const scored = categories.filter((category) => category.score !== null)
  return {
    categories: Object.fromEntries(categories.map((category) => [category.key, category.score === null ? 0 : share(1 / scored.length)])),
    measures: Object.fromEntries(
      categories.flatMap((category) => {
        const rows = category.rows.filter((row) => row.score !== null)
        return category.rows.map((row) => [row.key, row.score === null ? 0 : share(1 / rows.length)])
      }),
    ),
    overall:
      'Weights apply to percentiles before they become the scores shown, and are rounded: the overall is the average category percentile, placed among tournament lists and kept between the weakest and strongest category.',
  }
}

/** The entries of `priced` that no unit's entries cover, when the units say which entries they grade. */
function notGradedIn(units: readonly GradedUnit[], priced: readonly { entry: number; name: string }[]) {
  const graded = new Set(units.flatMap((unit) => (unit.entries ?? []).map(({ entry }) => entry)))
  const notGraded = priced.filter(({ entry }) => !graded.has(entry)).map(({ entry, name }) => ({ entry, name }))
  return notGraded.length ? { notGraded } : {}
}

/** Where a unit's Move comes from, when a rule changes the slowest model's printed Move. */
const moveSource = ({ moveFrom }: GradedUnit) =>
  moveFrom?.modifiers.length ? ` (${moveFrom.model} ${moveFrom.base}″, changed by ${moveFrom.modifiers.join(', ')})` : ''

/** A unit's Move and where it comes from, its fixed Advance and the movement its rules allow. */
const movesOf = (unit: GradedUnit) =>
  [
    `${unit.move}″ normal move${moveSource(unit)}`,
    ...(unit.fixedAdvance ? [`${unit.fixedAdvance}″ Advance`] : []),
    ...(unit.movementTools ?? []),
  ].join('; ')

/** A unit taking this share of a target in a turn helps another unit finish it, short of the half that names it alone. */
const HELP_SHARE = 0.2
/** A unit more likely than not to make its charge by round two is credited with charging. */
const CHARGE_CHANCE = 0.5

/**
 * The jobs a unit is credited with: holding, screening, carrying units for a transport, each target it takes half of
 * alone and each it helps with, the ways it deploys early, and charging by round two.
 */
function jobsOf(unit: GradedUnit, limit: number) {
  const helps = (key: ReferenceTargetKey) => !takesHalf(unit, key) && (unit.removes[key] ?? 0) >= HELP_SHARE
  return [
    ...(holds(unit) ? [HOLD_LABEL] : []),
    ...(isCheap(unit, limit) ? [SCREENS_LABEL] : []),
    ...(unit.transport ? ['Carry units'] : []),
    ...gradedTargets(limit)
      .filter((target) => takesHalf(unit, target.key))
      .map((target) => target.label),
    ...gradedTargets(limit)
      .filter((target) => helps(target.key))
      .map((target) => `Helps with ${target.target}`),
    ...(unit.supports ?? []).map((served) => `Adds to the recovery of ${served}`),
    ...(unit.deepStrike ? ['Deep strike'] : []),
    ...(unit.infiltrators ? ['Infiltrate'] : []),
    ...(unit.scouts ? [`Scout ${unit.scouts}″`] : []),
    // Reach, not a charge: a fast gun platform or transport reaches the gap as surely as a melee unit.
    ...(reachChance(unit, deploymentGap(limit)) > CHARGE_CHANCE ? ['Can reach a charge by round two'] : []),
  ]
}

/** Each measured target's share, to two places. */
const sharesOf = (unit: GradedUnit) =>
  Object.fromEntries(Object.entries(unit.removes).map(([key, value]) => [key, value === null ? null : share(value)])) as Partial<
    Record<ReferenceTargetKey, number | null>
  >

/** The share of a unit's wounds two turns take, to two places, with its recovery and without it, where it has some. */
function sustainedOf(unit: GradedUnit): GradedUnitJobs['sustained'] {
  if (unit.sustainedLoss === null) return undefined
  return {
    lost: share(unit.sustainedLoss),
    ...(typeof unit.unrecoveredLoss === 'number' ? { withoutRecovery: share(unit.unrecoveredLoss) } : {}),
    ...(unit.recovery?.length ? { recovery: unit.recovery } : {}),
  }
}

/**
 * What a unit's points buy, per 100 points: each target's share it removes, and a durability index, the reciprocal of
 * the share of its wounds two turns of the reference attackers take. An index, not an expected count of turns to remove it.
 */
function per100Points(unit: GradedUnit) {
  if (!unit.points) return undefined
  const per = (value: number) => share((value * 100) / unit.points)
  const removes = Object.fromEntries(
    Object.entries(unit.removes).flatMap(([key, value]) => (value === null || value === undefined ? [] : [[key, per(value)]])),
  ) as Partial<Record<ReferenceTargetKey, number>>
  return { removes, durability: unit.sustainedLoss ? per(1 / unit.sustainedLoss) : null }
}

const share = (value: number) => Math.round(value * 100) / 100

/** Each attached unit's part in its unit's damage, for the targets where leaving it out changes what the unit takes. */
function attachedShares(unit: GradedUnit, limit: number): AttachedShare[] {
  // Each unit is measured left out without nearby auras, so the share with it leaves them out too.
  const lostWith = unit.supportedBy?.[0]?.sustainedLoss ?? unit.sustainedLoss
  return (unit.without ?? []).map(({ name, removes, sustainedLoss }) => {
    const shares =
      lostWith !== null && sustainedLoss !== null && sustainedLoss !== undefined
        ? { lostWith: share(lostWith), lostWithout: share(sustainedLoss) }
        : null
    return {
      name,
      // `volley` repeats `sustained` for clients that read the older name, so the field they read stays.
      ...(shares ? { sustained: shares, volley: shares } : {}),
      targets: gradedTargets(limit).flatMap((target) => {
        const together = unit.removes[target.key]
        const alone = removes[target.key]
        if (together === null || together === undefined || alone === null || alone === undefined) return []
        return share(together) === share(alone) ? [] : [{ target: target.target, with: share(together), without: share(alone) }]
      }),
    }
  })
}

/** The reference attackers as the durability row names them, saying which charges. */
const formatAttackers = () => {
  const named = REFERENCE_ATTACKERS.map((attacker) => (attacker.turn.includes('melee') ? `${attacker.label} charging` : attacker.label))
  return `${named.slice(0, -1).join(', ')} or ${named.at(-1)}`
}
