import type { BattleStatus } from './battleLimits'
import type { CatalogueEdition } from './catalogueEdition'
import { isGuestSeat } from './newBattle'
import { routeSlug } from './slug'
import { compareText } from './text'
import { DAY_MS } from './listFilter'
import { z } from 'zod'
import { ordinal, rate, rating, type Rating } from 'openskill'

export type StandingFaction = {
  slug: string
  displayName: string
  icon: string | null
  edition?: Pick<CatalogueEdition, 'id' | 'name' | 'status'> | null
}

export type StandingBattle = {
  status: BattleStatus
  playerIds: readonly string[]
  players: readonly string[]
  playerDetails?: readonly { id: string; name: string; image?: string | null; colour?: string | null }[]
  sides: readonly number[]
  scores: readonly number[]
  /** Null for a seat whose army was not built from a catalogue. */
  factions: readonly (StandingFaction | null)[]
  result: { concededBy: string | null; reason?: string } | null
  lastActivity: number
  settings?: { manual?: boolean }
}

export type Standing = {
  id: string
  name: string
  image: string | null
  colour?: string | null
  battles: number
  won: number
  lost: number
  drawn: number
  /** OpenSkill's conservative estimate on a scale where a newcomer starts at 1000, which orders the table. */
  rating: number
  points: number
  lastPlayed: number
  /** The army they have played most, on the overall leaderboard. */
  plays?: StandingFaction
}

/** After one of their counted battles. */
export type RatingPoint = { at: number; rating: number }

/** Most played first. */
type StandingsTables<B extends StandingBattle = StandingBattle> = {
  overall: Standing[]
  factions: { faction: StandingFaction; rows: Standing[] }[]
  changes: Map<B, number[]>
  history: Map<string, RatingPoint[]>
}

export type BattleOutcome = 'won' | 'lost' | 'drawn'

/** Concession takes precedence over score, and allies share their side’s result. */
export function battleOutcome(battle: Pick<StandingBattle, 'playerIds' | 'sides' | 'scores' | 'result'>, side: number): BattleOutcome {
  const conceded = battle.result?.concededBy
  const concededSide = conceded ? battle.sides[battle.playerIds.indexOf(conceded)] : undefined
  const totals = [...new Set(battle.sides)].map((index) => ({ index, total: sideScore(battle, index) }))
  return sideOutcome(totals, side, concededSide)
}

/** Null when they have no seat in it. */
export function playerOutcome(
  battle: Pick<StandingBattle, 'playerIds' | 'sides' | 'scores' | 'result'>,
  userId: string | null | undefined,
) {
  const seat = userId ? battle.playerIds.indexOf(userId) : -1
  return seat === -1 ? null : battleOutcome(battle, battle.sides[seat]!)
}

export function sideOutcome(sides: readonly { index: number; total: number }[], side: number, concededSide?: number): BattleOutcome {
  if (concededSide !== undefined) return concededSide === side ? 'lost' : 'won'
  const ours = sides.find((candidate) => candidate.index === side)?.total ?? 0
  const theirs = Math.max(...sides.filter((other) => other.index !== side).map((other) => other.total), Number.NEGATIVE_INFINITY)
  if (theirs === Number.NEGATIVE_INFINITY) return 'drawn'
  if (ours > theirs) return 'won'
  return ours < theirs ? 'lost' : 'drawn'
}

export function sideScore(battle: Pick<StandingBattle, 'sides' | 'scores'>, side: number) {
  return battle.sides.reduce((total, seat, index) => (seat === side ? total + (battle.scores[index] ?? 0) : total), 0)
}

/** 0 when no side opposes. */
export function opponentScore(battle: StandingBattle, side: number) {
  return Math.max(0, ...[...new Set(battle.sides)].filter((other) => other !== side).map((other) => sideScore(battle, other)))
}

/**
 * Leaves out practice, guest and manually tracked battles entirely, the account holders' side included: the host plays a
 * guest's side unverified, so anyone could rate themselves against made-up opponents.
 */
export function counted<B extends StandingBattle>(battles: readonly B[], exclude: readonly string[]) {
  const excluded = new Set(exclude)
  return battles.filter(
    (battle) =>
      battle.status === 'finished' &&
      battle.result?.reason !== 'reported' &&
      !battle.settings?.manual &&
      !battle.playerIds.some((id) => excluded.has(id) || isGuestSeat(id)),
  )
}

/** A newcomer's conservative estimate is zero; this shows it as 1000, and one win between newcomers as about +50. */
const DISPLAY = { alpha: 20, target: 1000 }

/**
 * Twice OpenSkill's default performance spread: dice decide more of a battle than
 * the default assumes, so one result moves a rating less.
 */
const BETA = 25 / 3

// Functions rather than constants, so a bundle that only reads outcomes from this module can leave OpenSkill out.
const newcomerSigma = () => rating().sigma

/**
 * Reaches a newcomer's uncertainty after two years away; only the listed rating drifts, as much of the history is imported
 * and its gaps are not time away.
 */
const idleVariancePerDay = () => newcomerSigma() ** 2 / 730

/** Never less certain than a newcomer's. */
function idle(skill: Rating, idleMs: number): Rating {
  const fresh = newcomerSigma()
  if (idleMs <= 0 || skill.sigma >= fresh) return skill
  return { mu: skill.mu, sigma: Math.min(Math.sqrt(skill.sigma ** 2 + (idleVariancePerDay() * idleMs) / DAY_MS), fresh) }
}

const mean = (values: readonly number[]) => values.reduce((total, value) => total + value, 0) / values.length

/** A faction table's key is its army's slug instead. */
export const OVERALL = ''

/** A slug every rules version of the army shares. */
export const armyOf = (faction: StandingFaction) => routeSlug(faction.displayName)

export type Rated = { skill: Rating; row: Standing }

/**
 * A side is rated as one player of its allies' average skill, since OpenSkill's teams add members up and would rate two
 * allies as twice a lone opponent; a faction rating moves against everybody's overall rating, or its few games would
 * measure against nothing.
 */
export function rateBattle(battle: StandingBattle, held: (table: string, seat: number) => Rated): number[] {
  const sides = [...new Set(battle.sides)]
  const teams = sides.map((side) => battle.sides.flatMap((seated, seat) => (seated === side ? [seat] : [])))
  const rank = sides.map((side) => (battleOutcome(battle, side) === 'lost' ? 1 : 0))
  const rated = (skills: readonly Rating[]) => {
    const average = teams.map((team) => ({
      mu: mean(team.map((seat) => skills[seat]!.mu)),
      sigma: Math.sqrt(mean(team.map((seat) => skills[seat]!.sigma ** 2))),
    }))
    const result = rate(
      average.map((side) => [side]),
      { rank, beta: BETA },
    )
    return skills.map((skill, seat) => {
      const side = sides.indexOf(battle.sides[seat]!)
      const after = result[side]![0]!
      return { mu: skill.mu + after.mu - average[side]!.mu, sigma: (skill.sigma * after.sigma) / average[side]!.sigma }
    })
  }
  const players = battle.playerIds.map((_, seat) => held(OVERALL, seat))
  const before = players.map((player) => player.skill)
  battle.playerIds.forEach((_, seat) => {
    const brought = battle.factions[seat]
    if (!brought) return
    const fielded = held(armyOf(brought), seat)
    fielded.skill = rated(before.with(seat, fielded.skill))[seat]!
    record(fielded.row, battle, seat)
  })
  const after = rated(before)
  players.forEach((player, seat) => {
    player.skill = after[seat]!
    record(player.row, battle, seat)
  })
  return after.map((skill, seat) => shownRating(skill) - shownRating(before[seat]!))
}

const inOrder = <B extends StandingBattle>(battles: readonly B[], exclude: readonly string[]) =>
  counted(battles, exclude).toSorted((one, other) => one.lastActivity - other.lastActivity)

/** The overall table before `ranked` drifts it, for a caller that keeps it between reads. */
export function overallRatings(battles: readonly StandingBattle[], exclude: readonly string[]): Rated[] {
  const overall = new Map<string, Rated>()
  // Without factions no army's own table is rated, which is most of the work.
  for (const battle of inOrder(battles, exclude)) rateBattle({ ...battle, factions: [] }, (_, seat) => entry(overall, battle, seat))
  return [...overall.values()]
}

/** `now` sets how far each listed rating has drifted. */
export function standings<B extends StandingBattle>(
  battles: readonly B[],
  { exclude = [], now = 0 }: { exclude?: readonly string[]; now?: number } = {},
): StandingsTables<B> {
  const overall = new Map<string, Rated>()
  const changes = new Map<B, number[]>()
  const history = new Map<string, RatingPoint[]>()
  const factions = new Map<string, { faction: StandingFaction; seats: number; entries: Map<string, Rated> }>()
  for (const battle of inOrder(battles, exclude)) {
    const change = rateBattle(battle, (table, seat) => {
      if (table === OVERALL) return entry(overall, battle, seat)
      const brought = battle.factions[seat]!
      const army = factions.get(table) ?? {
        faction: { slug: table, displayName: brought.displayName, icon: brought.icon },
        seats: 0,
        entries: new Map<string, Rated>(),
      }
      factions.set(table, army)
      army.seats += 1
      return entry(army.entries, battle, seat)
    })
    changes.set(battle, change)
    battle.playerIds.forEach((id) => {
      const points = history.get(id) ?? []
      points.push({ at: battle.lastActivity, rating: shownRating(overall.get(id)!.skill) })
      history.set(id, points)
    })
  }
  return {
    overall: ranked(overall.values(), now),
    factions: [...factions.values()]
      .sort((one, other) => other.seats - one.seats || one.faction.displayName.localeCompare(other.faction.displayName))
      .map(({ faction, entries }) => ({ faction, rows: ranked(entries.values(), now) }))
      .filter((table) => table.rows.length),
    changes,
    history,
  }
}

function entry(entries: Map<string, Rated>, battle: StandingBattle, seat: number): Rated {
  const id = battle.playerIds[seat]!
  const known = entries.get(id)
  if (known) return known
  const details = battle.playerDetails?.[seat]
  const created = newcomer(id, battle.players[seat] ?? 'Unknown player', details?.image ?? null, details?.colour ?? null)
  entries.set(id, created)
  return created
}

export function newcomer(id: string, name = '', image: string | null = null, colour: string | null = null): Rated {
  return { row: { id, name, image, colour, battles: 0, won: 0, lost: 0, drawn: 0, rating: 0, points: 0, lastPlayed: 0 }, skill: rating() }
}

function record(row: Standing, battle: StandingBattle, seat: number) {
  const side = battle.sides[seat]!
  row.battles += 1
  row[battleOutcome(battle, side)] += 1
  row.points += sideScore(battle, side)
  row.lastPlayed = Math.max(row.lastPlayed, battle.lastActivity)
}

export const shownRating = (skill: Rating) => Math.round(ordinal(skill, DISPLAY))

/** Lower the longer they have not played. */
export const currentRating = (skill: Rating, lastPlayed: number, now: number) => shownRating(idle(skill, now - lastPlayed))

/** Rounded before sorting, so the printed rating is the one the order was taken from. */
export function ranked(entries: Iterable<Rated>, now: number): Standing[] {
  return [...entries].map(({ row, skill }) => ({ ...row, rating: currentRating(skill, row.lastPlayed, now) })).sort(compareStandings)
}

export function compareStandings(one: Standing, other: Standing): number {
  return (
    other.rating - one.rating ||
    other.won - one.won ||
    winRate(other) - winRate(one) ||
    averagePoints(other) - averagePoints(one) ||
    one.name.localeCompare(other.name) ||
    compareText(one.id, other.id)
  )
}

/** A draw counts half rather than as a loss. */
export function winRate(counts: { won: number; drawn: number; battles: number }): number {
  return counts.battles ? (counts.won + counts.drawn / 2) / counts.battles : 0
}

/** Compares players who have played different amounts, where a total cannot. */
export function averagePoints(counts: { points: number; battles: number }): number {
  return counts.battles ? counts.points / counts.battles : 0
}

export const standingsViewQuery = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('player'), userId: z.string(), activeSince: z.number().int().nonnegative() }),
  z.object({ kind: z.literal('changes'), tokens: z.array(z.string()).max(500) }),
  z.object({ kind: z.literal('achievements'), userId: z.string() }),
])

export type StandingsViewQuery = z.infer<typeof standingsViewQuery>
