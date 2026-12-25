import { countBy, groupBy } from './collections'
import { migratedEditionId, migratedEditionPick } from './editionMigrations'
import { attachedUnitCount } from './attachedUnits'
import { TABLE_SHAPE_LABELS, type TableShape } from './tableShape'
import {
  fitsBattleSize,
  FORMAT_RULE_IDS,
  formatRules,
  GAME_SIZES,
  isKotcLimit,
  ARMY_POINTS_ERROR,
  validArmyPoints,
  pointsLabel,
  withinArmyPoints,
  withinSharedArmyPoints,
  waivedFormatRules,
  type FormatRule,
  type FormatRuleId,
  type Roster,
  type BuiltRoster,
  builtDetachments,
  pointsSpent,
} from './battle'
import { z } from 'zod'
import { matchedPlayName, NON_MATCHED_PLAY_KINDS, nonMatchedPlayKind, type NonMatchedPlayKind } from './name'
import type { RosterPick } from './roster'
import type { BattleSize } from './battleFormat'
import { teamDisposition, teamDispositionChoices } from './teamDisposition'
import { teamWarlord, teamWarlordChoices } from './teamWarlord'
import { formatList } from './text'
import { DAY_MS } from './listFilter'
import { nicknamedUnit } from './unitNotes'

export const SEALED_EVENT_VISIBILITIES = ['public', 'private'] as const
export type SealedEventVisibility = (typeof SEALED_EVENT_VISIBILITIES)[number]

export const SEALED_EVENT_ADMISSIONS = ['automatic', 'approval'] as const
export type SealedEventAdmission = (typeof SEALED_EVENT_ADMISSIONS)[number]

export const SEALED_EVENT_ENTRY_STATUSES = ['pending', 'accepted', 'rejected'] as const
export type SealedEventEntryStatus = (typeof SEALED_EVENT_ENTRY_STATUSES)[number]

export const SEALED_EVENT_DEFAULT_ROSTER_LIMIT = 2_000
/** King of the Colosseum is a duel. */
export const SEALED_EVENT_TEAM_ROSTER_LIMITS = GAME_SIZES.flatMap((size) => (isKotcLimit(size.limit) ? [] : [size.limit]))

/** Entrants are seated into sides rather than playing duels. */
export const isTeamFormat = (format: TableShape | null | undefined) => format === '2v1' || format === '2v2'

export function sealedEventTableShape(format: TableShape | null | undefined): TableShape {
  return format ?? '1v1'
}

const SEALED_EVENT_SIDE_SIZES: Record<TableShape, string> = { '1v1': '1,1', '2v1': '1,2', '2v2': '2,2' }

/**
 * Null unless the players make exactly one battle of the event's shape: with more sides, who meets whom is only settled as
 * battles start.
 */
export function eventTableSides<Player extends { userId: string; teamId: string | null }>(
  format: TableShape | null | undefined,
  players: readonly Player[],
) {
  const sideOf = (player: Player) => player.teamId ?? player.userId
  const sides = [...new Set(players.map(sideOf))].map((side) => players.filter((player) => sideOf(player) === side))
  const sizes = sides.map((side) => side.length).toSorted((a, b) => a - b)
  return sizes.join() === SEALED_EVENT_SIDE_SIZES[sealedEventTableShape(format)] ? sides : null
}

export function alliedSealedEventRosterLimit(rosterLimit: number) {
  return rosterLimit / 2
}

/**
 * Null plays an even share of the battle size; `sharedPoints` lets a pair split its total any way, as every 2v1 does, and
 * only older 2v1 events carry `allyPoints`, which their pair still spends twice over.
 */
export type SealedEventArmyPoints = { soloPoints: number | null; allyPoints: number | null; sharedPoints: boolean }

export function sealedEventSeatPoints(event: { rosterLimit: number | null } & Partial<SealedEventArmyPoints>, solo: boolean) {
  if (event.rosterLimit === null) return null
  return solo ? (event.soloPoints ?? event.rosterLimit) : (event.allyPoints ?? alliedSealedEventRosterLimit(event.rosterLimit))
}

export function sealedEventArmyPointsError(format: TableShape, points: Partial<SealedEventArmyPoints>): string | null {
  const given = [points.soloPoints, points.allyPoints].filter((value) => value !== null && value !== undefined)
  if (format === '1v1' && (given.length || points.sharedPoints)) return 'only a team event sets points per army'
  if (format === '2v2' && points.soloPoints != null) return 'a doubles event has no solo player'
  if (!given.every(validArmyPoints)) return ARMY_POINTS_ERROR
  return null
}

/** As "1,750 vs 800 + 800", or "2,000 vs 2,000 shared"; a 1v1 splits nothing, so it has no phrasing here. */
export function sealedEventRosterSplit(event: { format: TableShape; rosterLimit: number } & Partial<SealedEventArmyPoints>) {
  const ally = sealedEventSeatPoints(event, false)!
  const pair = sealedEventPairShares(event)
    ? `${(ally * 2).toLocaleString('en')} shared`
    : `${ally.toLocaleString('en')} + ${ally.toLocaleString('en')}`
  if (event.format === '2v1') return `${sealedEventSeatPoints(event, true)!.toLocaleString('en')} vs ${pair}`
  if (event.format === '2v2') return `${pair} vs ${pair}`
  return null
}

/** Null until a team event seats the entrant; a team event's lists may be built at its size or smaller, whatever their seat. */
export function requiredSealedEventRosterLimit(
  format: TableShape | null,
  eventLimit: number | null,
  entryAssignment: number | null,
  teamId: string | null = null,
) {
  if (format === '1v1') return eventLimit
  if (format === '2v1') return entryAssignment
  if (format === '2v2') return teamId === null || eventLimit === null ? null : alliedSealedEventRosterLimit(eventLimit)
  return null
}

/** Null at a duel or before they have a seat. */
export function sealedEventEntryPoints(
  event: { format: TableShape | null; rosterLimit: number | null } & Partial<SealedEventArmyPoints>,
  entry: { requiredLimit: number | null; teamId: string | null },
) {
  if (event.format === '2v1')
    return entry.requiredLimit === null ? null : sealedEventSeatPoints(event, entry.requiredLimit === event.rosterLimit)
  if (event.format === '2v2') return entry.teamId === null ? null : sealedEventSeatPoints(event, false)
  return null
}

type SeatedList = { limit: number; waivedRules?: readonly string[]; units: readonly { points: number }[] }

/**
 * An ally who shares points passes `pair` with their partner's sealed list, or null before it, and spends what is left of
 * twice the seat's points.
 */
export function sealedEventSeatRefusal(
  built: SeatedList,
  eventLimit: number,
  points: number,
  pair?: { partner: SeatedList | null },
): 'wrong-limit' | 'over-points' | null {
  if (!fitsBattleSize({ limit: eventLimit, teamBattle: true }, built)) return 'wrong-limit'
  const within = pair ? withinSharedArmyPoints(pair.partner ? [built, pair.partner] : [built], points * 2) : withinArmyPoints(built, points)
  return within ? null : 'over-points'
}

/** Always at a 2v1, and at doubles when the organizer says. */
export const sealedEventPairShares = (event: { format: TableShape | null; sharedPoints?: boolean }) =>
  event.format === '2v1' || (event.format === '2v2' && Boolean(event.sharedPoints))

export function sealedEventSharesPoints(
  event: { format: TableShape | null; rosterLimit: number | null; sharedPoints?: boolean },
  entry: { requiredLimit: number | null },
) {
  if (!sealedEventPairShares(event)) return false
  return event.format === '2v2' || (entry.requiredLimit !== null && entry.requiredLimit !== event.rosterLimit)
}

export const SEALED_EVENT_NAME_MAX_LENGTH = 100
export const SEALED_EVENT_DESCRIPTION_MAX_LENGTH = 2_000
export const SEALED_EVENT_MEMBER_MAX = 128
export const SEALED_EVENT_MEMBER_MIN = 2

export type SealedEventEntryView = SealedEventRevealEntry & {
  /** Withdrew or was dropped from Swiss rounds after the reveal. */
  dropped: boolean
  checkedIn: boolean
  name: string
  image: string | null
  colour: string | null
  joinedAt: number
  rosterName: string | null
  sealedLimit: number | null
}

const SEALED_EVENT_SHAPE_PLACES: Record<TableShape, number> = { '1v1': 2, '2v1': 3, '2v2': 4 }

/** Never below its accepted entrants, and even for doubles, whose teams are pairs. */
export function sealedEventMinimumPlaces(format: TableShape | null, accepted = 0) {
  const shape = sealedEventTableShape(format)
  const needed = Math.max(SEALED_EVENT_SHAPE_PLACES[shape], accepted)
  return shape === '2v2' ? Math.ceil(needed / 2) * 2 : needed
}

/** No limit seats any shape. */
export function sealedEventPlacesSeat(format: TableShape | null, playerLimit: number | null, accepted = 0) {
  if (playerLimit === null) return true
  return playerLimit >= sealedEventMinimumPlaces(format, accepted) && (sealedEventTableShape(format) !== '2v2' || playerLimit % 2 === 0)
}

/** As the join command decides it. */
export function sealedEventRegistrationFull(
  sealedEvent: { admission: SealedEventAdmission; playerLimit: number | null },
  acceptedCount: number,
  occupiedCount: number,
  memberLimit: number = SEALED_EVENT_MEMBER_MAX,
) {
  return sealedEvent.admission === 'approval' && sealedEvent.playerLimit !== null
    ? acceptedCount >= sealedEvent.playerLimit || occupiedCount >= memberLimit
    : occupiedCount >= (sealedEvent.playerLimit ?? memberLimit)
}

/** `requiredLimit` is the organizer's 2v1 assignment. */
export type SealedEventRevealEntry = {
  userId: string
  status: SealedEventEntryStatus
  submitted: boolean
  requiredLimit: number | null
  teamId: string | null
  /** Both lists are sealed but the pair has not settled the one Force Disposition it plays. */
  dispositionOwed: boolean
  /** Both lists are sealed but the pair has not settled whose Warlord leads it. */
  warlordOwed: boolean
  squadId?: string | null
}

/**
 * The reveal command refuses unless every check is done, and the organizer reads the same list; the command still inspects
 * the sealed rosters, so a done list can meet a Warlord refusal.
 */
export type SealedEventRevealCheck =
  | { step: 'places'; done: boolean; accepted: number }
  | { step: 'requests'; done: boolean; waiting: string[] }
  /** `short` marks a size or pairing check that only more players can satisfy, whatever the organizer assigns. */
  | { step: 'sizes'; done: boolean; waiting: string[]; solo: number; allied: number; short: boolean }
  | { step: 'teams'; done: boolean; waiting: string[]; short: boolean }
  /** Players join a full team themselves. */
  | { step: 'squads'; done: boolean; waiting: string[]; short: boolean; size: number }
  | { step: 'lists'; done: boolean; waiting: string[] }
  | { step: 'dispositions'; done: boolean; waiting: string[] }
  | { step: 'warlords'; done: boolean; waiting: string[] }

export function sealedEventRevealChecklist(
  event: { format: TableShape | null; rosterLimit: number | null; sealBy?: number | null; teams?: { size: number } | null },
  entries: readonly SealedEventRevealEntry[],
  now: number,
): SealedEventRevealCheck[] {
  const accepted = sealedEventEligibleEntries(event, entries, now)
  const checks: SealedEventRevealCheck[] = [{ step: 'places', done: accepted.length > 0, accepted: accepted.length }]
  if (event.format === '2v2') {
    const pending = entries.filter((entry) => entry.status === 'pending').map((entry) => entry.userId)
    checks.push({ step: 'requests', done: pending.length === 0, waiting: pending })
    const teamSizes = countBy(
      accepted.flatMap((entry) => (entry.teamId ? [entry.teamId] : [])),
      (teamId) => teamId,
    )
    const unpaired = accepted.filter((entry) => !entry.teamId || teamSizes.get(entry.teamId) !== 2).map((entry) => entry.userId)
    const short = accepted.length < 4 || accepted.length % 2 === 1
    checks.push({ step: 'teams', done: !short && unpaired.length === 0, waiting: unpaired, short })
  }
  if (event.format === '2v1') {
    const alliedLimit = alliedSealedEventRosterLimit(event.rosterLimit ?? 0)
    const solo = accepted.filter((entry) => entry.requiredLimit !== null && entry.requiredLimit === event.rosterLimit).length
    const allies = accepted.filter((entry) => entry.requiredLimit === alliedLimit)
    const unsized = accepted.filter((entry) => entry.requiredLimit === null).map((entry) => entry.userId)
    // One solo player and two allies are the fewest a 2v1 seats.
    const short = accepted.length < 3
    checks.push({
      step: 'sizes',
      done: unsized.length === 0 && solo > 0 && allies.length >= 2,
      waiting: unsized,
      solo,
      allied: allies.length,
      short,
    })
    const unpaired = allies.filter((entry) => !entry.teamId || allies.filter((ally) => ally.teamId === entry.teamId).length !== 2)
    checks.push({ step: 'teams', done: unpaired.length === 0, waiting: unpaired.map((entry) => entry.userId), short })
  }
  if (event.teams) {
    const { size } = event.teams
    const squadSizes = countBy(
      accepted.flatMap((entry) => (entry.squadId ? [entry.squadId] : [])),
      (squadId) => squadId,
    )
    const loose = accepted.filter((entry) => !entry.squadId || squadSizes.get(entry.squadId) !== size).map((entry) => entry.userId)
    // Two full teams are the fewest that can meet.
    const short = accepted.length < size * 2
    checks.push({ step: 'squads', done: !short && loose.length === 0, waiting: loose, short, size })
  }
  const unsealed = accepted.filter((entry) => !entry.submitted).map((entry) => entry.userId)
  checks.push({ step: 'lists', done: unsealed.length === 0, waiting: unsealed })
  if (isTeamFormat(event.format)) {
    const owing = accepted.filter((entry) => entry.dispositionOwed).map((entry) => entry.userId)
    checks.push({ step: 'dispositions', done: owing.length === 0, waiting: owing })
    const leaderless = accepted.filter((entry) => entry.warlordOwed).map((entry) => entry.userId)
    checks.push({ step: 'warlords', done: leaderless.length === 0, waiting: leaderless })
  }
  return checks
}

/**
 * Before the reveal it is the first check still holding the event up, so the page names the step the reveal command would
 * refuse on.
 */
export type SealedEventStage =
  | 'empty'
  | 'approving'
  | 'recruiting'
  | 'sizing'
  | 'pairing'
  | 'forming'
  | 'sealing'
  | 'choosing'
  | 'ready'
  | 'playing'
  | 'results'

const STAGE_FOR_CHECK = {
  places: 'empty',
  requests: 'approving',
  sizes: 'sizing',
  teams: 'pairing',
  squads: 'forming',
  lists: 'sealing',
  dispositions: 'choosing',
  warlords: 'choosing',
} as const satisfies Record<SealedEventRevealCheck['step'], SealedEventStage>

export function sealedEventStage(
  event: {
    format: TableShape | null
    rosterLimit: number | null
    revealedAt: number | null
    sealBy?: number | null
    teams?: { size: number } | null
  },
  entries: readonly SealedEventRevealEntry[],
  played: boolean,
  now: number,
): SealedEventStage {
  if (event.revealedAt) return played ? 'results' : 'playing'
  // The reveal would turn waiting requests down, so answering them comes first even when nothing else holds it up.
  if (entries.some((entry) => entry.status === 'pending')) return 'approving'
  const held = sealedEventRevealChecklist(event, entries, now).find((check) => !check.done)
  if (!held) return 'ready'
  if ((held.step === 'sizes' || held.step === 'teams' || held.step === 'squads') && held.short) return 'recruiting'
  return STAGE_FOR_CHECK[held.step]
}

/** Not counting its owner. */
export const SEALED_EVENT_ADMIN_MAX = 16

export function isSealedEventOrganizer(sealedEvent: { ownerId: string }, adminIds: readonly string[], userId: string | null) {
  return userId !== null && (userId === sealedEvent.ownerId || adminIds.includes(userId))
}

export function sealedEventSealingClosed(event: { sealBy?: number | null }, now: number) {
  return event.sealBy != null && now > event.sealBy
}

/** Once the roster deadline passes, those without a sealed list drop out. */
function sealedEventEligibleEntries<T extends { status: SealedEventEntryStatus; submitted: boolean }>(
  event: { sealBy?: number | null },
  entries: readonly T[],
  now: number,
) {
  const closed = sealedEventSealingClosed(event, now)
  return entries.filter((entry) => entry.status === 'accepted' && (!closed || entry.submitted))
}

/** Nobody hears about one deadline more than once a day. */
export const SEALED_EVENT_REMINDER_COOLDOWN_MS = 24 * 60 * 60 * 1000

/** Only while the lists are hidden and sealing is open. */
export function sealedEventReminderRecipients(
  event: { revealedAt: number | null; sealBy?: number | null },
  entries: readonly { userId: string; status: SealedEventEntryStatus; submitted: boolean }[],
  now: number,
) {
  if (event.revealedAt !== null || sealedEventSealingClosed(event, now)) return []
  return entries.filter((entry) => entry.status === 'accepted' && !entry.submitted).map((entry) => entry.userId)
}

export function mayRemindSealedEvent(remindedAt: number | null, now: number) {
  return remindedAt === null || now - remindedAt >= SEALED_EVENT_REMINDER_COOLDOWN_MS
}

/**
 * A tournament's reveal also closes entry, so its organizer alone may; in a hidden-list game anyone playing may too, so a
 * group need not wait for one person.
 */
export function mayRevealSealedEvent(isOwner: boolean, entry: { status: SealedEventEntryStatus } | null, tournament: boolean) {
  return isOwner || (!tournament && entry?.status === 'accepted')
}

export function visibleSealedEventEntries<T extends SealedEventEntryView>(
  entries: readonly T[],
  organizer: boolean,
  viewerId: string | null,
) {
  return entries.filter((entry) => entry.status === 'accepted' || organizer || entry.userId === viewerId)
}

/** The Force Disposition is chosen at sealing, so a different card is no difference. */
export function matchesSealedRoster(
  saved: {
    name: string
    catalogueId: string
    detachmentIds: readonly string[]
    limit: number
    picks: readonly RosterPick[]
    waivedRules: readonly FormatRuleId[]
    remindersEnabled?: boolean
  },
  sealed: Roster,
) {
  const built = sealed.built
  return (
    !!built?.picks &&
    (!saved.name || saved.name === sealed.name) &&
    // A list sealed on a rules version that later folded into another is still the list saved now.
    saved.catalogueId === migratedEditionId(built.catalogueId) &&
    saved.limit === built.limit &&
    JSON.stringify(saved.detachmentIds) === JSON.stringify(built.detachmentIds ?? []) &&
    JSON.stringify(saved.picks) === JSON.stringify(built.picks.map((pick) => migratedEditionPick(pick, built.catalogueId))) &&
    JSON.stringify(saved.waivedRules) === JSON.stringify(built.waivedRules ?? []) &&
    (saved.remindersEnabled ?? true) === (sealed.remindersEnabled ?? true)
  )
}

/** Such a list seals the one Force Disposition it plays; a team event's pair chooses theirs together from both lists. */
export function sealedEventPlaysAlone(
  event: { format: TableShape | null; rosterLimit: number | null },
  entry: { requiredLimit: number | null },
) {
  if (event.format === '2v2') return false
  if (event.format === '2v1') return entry.requiredLimit !== null && entry.requiredLimit === event.rosterLimit
  return true
}

export type SealedEventAllyEntry = Pick<SealedEventRevealEntry, 'userId' | 'status' | 'teamId'>

/** Only the allies of a doubles team or 2v1 pair: an ally nobody is paired with yet may still be given the solo seat. */
export function readsAlliedSealedEventRoster(format: TableShape | null, reader: SealedEventAllyEntry | null, sealed: SealedEventAllyEntry) {
  if (!reader || reader.userId === sealed.userId) return false
  if (reader.status !== 'accepted' || sealed.status !== 'accepted') return false
  return (format === '2v2' || format === '2v1') && reader.teamId !== null && reader.teamId === sealed.teamId
}

/** Their own sealed roster and any ally's. */
export function readsSealedRoster(format: TableShape | null, reader: SealedEventAllyEntry | null, sealed: SealedEventAllyEntry) {
  return reader?.userId === sealed.userId || readsAlliedSealedEventRoster(format, reader, sealed)
}

/** Each choice is null while the pair still owes it. */
type SealedEventTeam = {
  id: string
  userIds: string[]
  choices: string[]
  disposition: string | null
  owed: boolean
  warlordChoices: string[]
  warlord: string | null
  warlordOwed: boolean
}

/**
 * A pair chooses only once both lists are sealed, before reveal shows them the other side; a pick the sealed lists no
 * longer offer counts for nothing, so replacing a list cannot leave a card neither brings.
 */
export function sealedEventTeams(
  entries: readonly { userId: string; status: SealedEventEntryStatus; teamId: string | null; roster: Roster | null }[],
  picks: ReadonlyMap<string, string>,
  warlordPicks: ReadonlyMap<string, string> = new Map(),
): SealedEventTeam[] {
  const members = groupBy(
    entries.filter((entry) => entry.status === 'accepted' && entry.teamId),
    (entry) => entry.teamId!,
  )
  return [...members].map(([id, team]) => {
    const sealed = team.length === 2 && team.every((entry) => entry.roster)
    const rosters = team.map((entry) => entry.roster)
    const choices = sealed ? teamDispositionChoices(rosters, true) : []
    const disposition = sealed ? teamDisposition(rosters, picks.get(id) ?? null, true) : null
    const armies = team.map((entry) => ({ id: entry.userId, roster: entry.roster }))
    const warlordChoices = sealed ? teamWarlordChoices(armies) : []
    const warlord = sealed ? teamWarlord(armies, warlordPicks.get(id) ?? null) : null
    return {
      id,
      userIds: team.map((entry) => entry.userId),
      choices,
      disposition,
      owed: choices.length > 1 && disposition === null,
      warlordChoices,
      warlord,
      warlordOwed: warlordChoices.length > 1 && warlord === null,
    }
  })
}

const sealedWarlords = (snapshots: readonly Roster[]) =>
  snapshots.flatMap((snapshot) => snapshot.built?.units.filter((unit) => unit.warlord) ?? [])
const warlordEligible = (unit: BuiltRoster['units'][number], legacy = false) =>
  unit.warlordEligible ?? (legacy || unit.group === 'character' || unit.group === 'epic-hero')

export function sealedEventWarlords(snapshots: readonly Roster[], legacy = false) {
  const selected = sealedWarlords(snapshots)
  return { count: selected.length, eligible: selected.every((unit) => warlordEligible(unit, legacy)) }
}

/** Allies each bring their own Warlord and choose whose leads, so a doubles list is held to the same rule as any other. */
export function sealedEventWarlordValid(roster: Roster, legacy = false) {
  const selected = sealedEventWarlords([roster], legacy)
  return selected.eligible && selected.count === 1
}

/**
 * An event created before organizers chose this records none (null) and keeps sealing whatever a list switches off; a new
 * one starts from strict matched play.
 */
const LIST_CONTENT_ALLOWANCES = [...NON_MATCHED_PLAY_KINDS, 'custom-units'] as const
const SEALED_EVENT_ALLOWANCES = [...FORMAT_RULE_IDS, ...LIST_CONTENT_ALLOWANCES] as const
export type SealedEventAllowance = (typeof SEALED_EVENT_ALLOWANCES)[number]
export type SealedEventAllowanceOption = Omit<FormatRule, 'id'> & { id: SealedEventAllowance }
export const sealedEventAllowancesSchema = z.array(z.enum(SEALED_EVENT_ALLOWANCES)).max(SEALED_EVENT_ALLOWANCES.length)

/**
 * One that no longer parses reads as strict matched play, never as allowing everything; an allowance only a later version
 * knows is dropped alone, so an older server keeps the event's other house rules.
 */
export function parseSealedEventAllowances(stored: string): SealedEventAllowance[] {
  try {
    const allowances: unknown = JSON.parse(stored)
    const known = Array.isArray(allowances) ? allowances.filter((id) => SEALED_EVENT_ALLOWANCES.some((option) => option === id)) : []
    return sealedEventAllowancesSchema.catch([]).parse(known)
  } catch {
    return []
  }
}

const WARLORD_RULES: ReadonlySet<string> = new Set<SealedEventAllowance>(['warlord', 'kotc-warlord'])
const NEVER_ASSUMED: ReadonlySet<string> = new Set([...WARLORD_RULES, 'list-rules', 'custom-units'])
const NON_MATCHED_PLAY_LABELS: Record<NonMatchedPlayKind, string> = { legends: 'Legends', crucible: 'Crucible' }
const LIST_CONTENT: ReadonlySet<string> = new Set(LIST_CONTENT_ALLOWANCES)
const LIST_CONTENT_OPTIONS = [
  ...NON_MATCHED_PLAY_KINDS.map((id) => ({ id, label: NON_MATCHED_PLAY_LABELS[id], hint: 'Datasheets matched play leaves out' })),
  { id: 'custom-units' as const, label: 'Custom units', hint: 'Units given their own points, stats or abilities' },
]

/** True for what lets lists bring something, as Legends and custom units, rather than switches a restriction off. */
export const isNonMatchedPlayAllowance = (id: SealedEventAllowance) => LIST_CONTENT.has(id)

/**
 * In reading order, described at the event's battle size; allies choose whose Warlord leads, so a team event always needs
 * one.
 */
export function sealedEventAllowanceOptions(
  format: TableShape,
  rosterLimit: number,
  /** A restriction's description reads its allowance from these. */
  sizes?: readonly BattleSize[],
): SealedEventAllowanceOption[] {
  return [
    ...formatRules(rosterLimit, undefined, sizes).filter((rule) => format === '1v1' || !WARLORD_RULES.has(rule.id)),
    ...LIST_CONTENT_OPTIONS,
  ]
}

/** So a rule never records an allowance nobody can see. */
export function offeredSealedEventAllowances(
  format: TableShape,
  rosterLimit: number,
  allowances: readonly string[],
): SealedEventAllowance[] {
  return sealedEventAllowanceOptions(format, rosterLimit).flatMap((option) => (allowances.includes(option.id) ? [option.id] : []))
}

/**
 * For an older event: every waiver but the Warlord a sealed event always asked for, and never broken list rules or custom
 * units.
 */
export function effectiveSealedEventAllowances(
  format: TableShape,
  rosterLimit: number,
  allowances: readonly SealedEventAllowance[] | null,
) {
  return (
    allowances ?? sealedEventAllowanceOptions(format, rosterLimit).flatMap((option) => (NEVER_ASSUMED.has(option.id) ? [] : [option.id]))
  )
}

export const waivedWarlordRules = (roster: Roster) => (roster.built?.waivedRules ?? []).filter((rule) => WARLORD_RULES.has(rule))

export const sealedEventWarlordWaived = (roster: Roster, allowances: readonly string[] | null) =>
  allowances !== null && waivedWarlordRules(roster).some((rule) => allowances.includes(rule))

/**
 * Custom units and lists playing without the list rules need the organizer's allowance even at an event with none recorded,
 * which otherwise refuses nothing here.
 */
export function sealedEventAllowanceRefusal(roster: Roster, allowances: readonly string[] | null): string | null {
  const built = roster.built
  const custom = built?.units.find((unit) => unit.custom)
  if (custom && !allowances?.includes('custom-units'))
    return `This event doesn’t allow custom units, such as ${nicknamedUnit(custom.name, custom.nickname)}. Remove their customisation, then seal again.`
  if (!built) return null
  const waived = waivedFormatRules(built.limit, built.waivedRules).filter((rule) =>
    allowances ? !allowances.includes(rule.id) : rule.id === 'list-rules',
  )
  if (waived.length)
    return `This event keeps ${formatList(waived.map((rule) => rule.label))} on. Switch ${waived.length === 1 ? 'it' : 'them'} back on in the picker’s Format restrictions, then seal again.`
  if (allowances === null) return null
  for (const unit of built.units) {
    // What pricing read it as when the list was frozen, record first; a list frozen before is read by its name's suffix.
    const kind = unit.nonMatchedPlay !== undefined ? unit.nonMatchedPlay : nonMatchedPlayKind(unit.name)
    if (kind && !allowances.includes(kind))
      return `This event doesn’t allow ${NON_MATCHED_PLAY_LABELS[kind]} datasheets, such as ${matchedPlayName(unit.name)}. Remove them, then seal again.`
  }
  return null
}

/** Only call it after a refusal. */
export function sealedEventWarlordRefusal(roster: Roster) {
  const selected = sealedWarlords([roster])
  const ineligible = selected.find((unit) => !warlordEligible(unit))
  if (ineligible) return `${ineligible.name} can’t be your Warlord — only a Character or Epic Hero can`
  if (selected.length > 1) return `Choose one Warlord: ${formatList(selected.map((unit) => unit.name))} are marked`
  return 'Choose a Warlord: this list has none'
}

export type SealedEventArmy = {
  name: string
  catalogueId: string | null
  /** Names are kept as sealed, so a card names them without today's catalogue. */
  detachments: { id: string; name: string }[]
  disposition: string | null
  pointsBudget: number | null
  waivedRules: FormatRuleId[]
  points: number | null
  limit: number | null
  unitCount: number
}

export function sealedEventArmy(roster: Roster): SealedEventArmy {
  const built = roster.built
  if (!built)
    return {
      name: roster.name,
      catalogueId: null,
      detachments: [],
      disposition: null,
      pointsBudget: null,
      waivedRules: [],
      points: null,
      limit: null,
      unitCount: 0,
    }
  return {
    name: roster.name,
    catalogueId: built.catalogueId,
    detachments: sealedDetachments(built),
    disposition: built.disposition,
    pointsBudget: built.pointsBudget ?? null,
    waivedRules: built.waivedRules ?? [],
    points: pointsSpent(built),
    limit: built.limit,
    unitCount: attachedUnitCount(built.units),
  }
}

function sealedDetachments(built: BuiltRoster) {
  const names = builtDetachments(built).map((detachment) => detachment.name)
  return (built.detachmentIds ?? []).map((id, index) => ({ id, name: names[index] ?? id }))
}

/** As "Duel · 2,000 points", or "Duel · 750 points at Incursion" for its own total; null for an event that fixed neither. */
export function sealedEventFormat(
  event: { format: TableShape | null; rosterLimit: number | null; pointsBudget?: number | null } & Partial<SealedEventArmyPoints>,
) {
  if (!event.format || !event.rosterLimit) return null
  const size = GAME_SIZES.find((candidate) => candidate.limit === event.rosterLimit)
  const split = sealedEventRosterSplit({ ...event, format: event.format, rosterLimit: event.rosterLimit })
  const points = event.pointsBudget
    ? `${pointsLabel(event.pointsBudget)}${size ? ` at ${size.name}` : ''}`
    : split
      ? `${size?.name ?? pointsLabel(event.rosterLimit)} · ${split}`
      : pointsLabel(event.rosterLimit)
  return `${TABLE_SHAPE_LABELS[event.format].name} · ${points}`
}

/**
 * Nobody names a group's hidden-list game, so it reads as what is being played, after its group wherever the group is not
 * already in view.
 */
export function sealedEventTitle(
  event: {
    tournament: { name: string } | null
    group: { name: string } | null
    format: TableShape | null
    rosterLimit: number | null
    pointsBudget?: number | null
  } & Partial<SealedEventArmyPoints>,
  { withGroup = true } = {},
) {
  if (event.tournament) return event.tournament.name
  const game = sealedEventFormat(event) ?? 'Hidden-list game'
  return withGroup && event.group ? `${event.group.name}: ${game}` : game
}

type DatedEvent = { playsAt: number | null; createdAt: number }

/**
 * Those still ahead soonest first, then undated ones newest first, then past ones latest first; a tournament stays ahead
 * for a day after it starts, since it has no timezone.
 */
export function byTournamentDate(now: number) {
  const stage = ({ playsAt }: DatedEvent) => (playsAt === null ? 1 : now < playsAt + DAY_MS ? 0 : 2)
  return (one: DatedEvent, other: DatedEvent) => {
    const order = stage(one) - stage(other)
    if (order || one.playsAt === null || other.playsAt === null) return order || other.createdAt - one.createdAt
    return stage(one) === 0 ? one.playsAt - other.playsAt : other.playsAt - one.playsAt
  }
}

/** 0 before the first. */
export const latestRound = (pairings: readonly { round: number }[]) => Math.max(0, ...pairings.map((pairing) => pairing.round))

type SwissRounds = { pairings: readonly { round: number }[]; teams?: object | null; squadMatches?: readonly { round: number }[] }

/** A team tournament pairs its teams first and their players' tables later, so its teams' rounds count. */
export const swissRound = (sealedEvent: SwissRounds) =>
  latestRound(sealedEvent.teams ? (sealedEvent.squadMatches ?? []) : sealedEvent.pairings)

/** The latest round unless `round` names another. */
export function ownTable<T extends { round: number; aId: string; bId: string | null; battleToken: string | null }>(
  sealedEvent: Omit<SwissRounds, 'pairings'> & { pairings: readonly T[] },
  userId: string | null,
  round = swissRound(sealedEvent),
) {
  return sealedEvent.pairings.find((pairing) => pairing.round === round && (pairing.aId === userId || pairing.bId === userId))
}

export function tournamentNoShowIds(
  entries: readonly { userId: string; status: string; submitted: boolean; checkedIn: boolean; dropped: boolean }[],
) {
  return entries
    .filter(({ status, submitted, checkedIn, dropped }) => status === 'accepted' && submitted && !checkedIn && !dropped)
    .map(({ userId }) => userId)
    .sort()
}
