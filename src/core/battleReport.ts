/**
 * A readable account of the battle, in the words a player would use about it.
 *
 * The log is already a complete record of the game, so this is a rendering of it
 * rather than anything new: nothing is stored to make a report possible. Undone
 * commands are absent, because they did not happen.
 *
 * Kept apart from `battle.ts` because none of it decides anything. Every sentence
 * here is English about a command the domain has already accepted and applied.
 */

import { type AdvanceTime, type AdvanceTimes, advanceTimes } from './battleClock'
import { sidePlayers } from './battlePrimitives'
import {
  type BattleMoment,
  type BattleState,
  type BattleStep,
  type Command,
  NEW_ORDERS,
  commandTarget,
  emptyBattle,
  type LoggedCommand,
  type Phase,
  type PlayerId,
  type PlayerState,
  replay,
  pointsSize,
  transportLabel,
} from './battle'
import { playedSeatNames, playedSeatPlace } from './newBattle'
import { capitalised, formatList } from './text'

/** One thing that happened, in the words a player would use about it. */
export type ReportEntry = {
  seq: number
  at: number
  round: number
  phase: Phase
  by: string
  commandKind: Command['kind']
  text: string
  /** How long the phase this entry ends took, and the turn when it ends that too. */
  elapsed?: AdvanceTime
  /** The end of `text` that names the earlier moment an action recorded late belongs to. */
  missed?: string
  /** The stratagem `text` names, and the army that holds it, so a reader can open the card. */
  stratagem?: { key: string; name: string; playerId: PlayerId }
}

type BattleReportReferences = {
  deployments: readonly { id: string; name: string }[]
}

/**
 * What each line calls each seat, as the battle stood when its command was given: a player by name, and a seat its
 * creator plays by the army it has then (`playedSeatName`), never by the automated account behind it.
 */
type SeatNames = {
  named: Map<PlayerId, string>
  /** What a line by `by` done for a seat its creator plays calls that seat before it has an army: where it sits beside `by`. */
  unarmed: (targetId: PlayerId, by: PlayerId) => string | undefined
}

function seatNames(players: readonly { id: PlayerId; name: string; automated?: boolean }[], state: BattleState): SeatNames {
  const played = playedSeatNames(players, state)
  // Copied, because the fold goes on changing `state` after this moment.
  const seats = state.players.map((player) => ({ id: player.id, side: player.side, army: player.roster?.name }))
  return {
    named: new Map([...players.map((player): [PlayerId, string] => [player.id, player.name]), ...played]),
    unarmed: (targetId, by) => {
      const at = seats.findIndex((seat) => seat.id === targetId)
      const actor = seats.find((seat) => seat.id === by)
      if (!played.has(targetId) || seats[at]?.army || !actor) return undefined
      const place = playedSeatPlace(seats, at, actor.side)
      return `their ${place === 'opponent' ? 'other side' : place}`
    },
  }
}

/** Each seat, `automated` where its creator plays it, which the fold reads as the live battle does. */
type ReportSeats = readonly { id: PlayerId; name: string; automated?: boolean }[]

export function battleReport(
  players: ReportSeats,
  log: readonly LoggedCommand[],
  playerIds: readonly PlayerId[] = players.map((player) => player.id),
  playerSides?: readonly number[],
  references?: BattleReportReferences | null,
  /** What each phase advance closed, where the caller has already walked this log's clock. */
  elapsed: AdvanceTimes = advanceTimes(playerIds, log, playerSides),
): ReportEntry[] {
  const state = emptyBattle(
    playerIds,
    playerSides,
    players.filter((player) => player.automated).map((player) => player.id),
  )
  const report = reportWriter(players, state, elapsed, references)
  for (const step of replay(state, log)) report.write(step)
  return report.entries
}

/** Writes the report of the battle `state` folds, told of each command as it folds. Its last entry can still grow. */
export function reportWriter(
  players: ReportSeats,
  state: BattleState,
  elapsed: AdvanceTimes,
  references?: BattleReportReferences | null,
): { entries: ReportEntry[]; write: (step: BattleStep) => void } {
  const deployments = new Map(references?.deployments.map((deployment) => [deployment.id, deployment.name]))
  const entries: ReportEntry[] = []
  let returned: { entry: ReportEntry; targetId: PlayerId; by: PlayerId } | null = null
  let current = seatNames(players, state)

  const write = ({ entry, before, army }: BattleStep) => {
    // A line names each seat as it stood when the command was given, so the list a command brings names nobody before it.
    const names = current
    current = seatNames(players, state)
    const described = describe(entry.command, state, before, entry.by, army, names, deployments)
    if (!described) return
    const missed = 'missed' in entry.command && entry.command.missed ? missedLabel(entry.command.missed, names.named) : undefined
    const text = missed ? `${described}${missed}` : described
    const targetId = commandTarget(entry.command, entry.by)
    const stratagem = usedStratagem(entry.command, army)
    if (
      returned &&
      returned.entry.seq + 1 === entry.seq &&
      returned.targetId === targetId &&
      returned.by === entry.by &&
      (entry.command.kind === 'draw-secondary' || entry.command.kind === 'draw-secondaries')
    ) {
      returned.entry.text += ` and ${drawDescription(entry.command, army)}`
      returned = null
      return
    }
    const reportEntry: ReportEntry = {
      seq: entry.seq,
      at: entry.at,
      round: before.round || state.round,
      phase: before.phase,
      by: entry.by,
      commandKind: entry.command.kind,
      text,
      ...(elapsed.has(entry.seq) ? { elapsed: elapsed.get(entry.seq) } : {}),
      ...(missed ? { missed } : {}),
      ...(stratagem ? { stratagem: { ...stratagem, playerId: targetId } } : {}),
    }
    entries.push(reportEntry)
    returned =
      entry.command.kind === 'set-secondary-status' && entry.command.status === 'returned'
        ? { entry: reportEntry, targetId, by: entry.by }
        : null
  }

  return { entries, write }
}

function usedStratagem(command: Command, player: PlayerState | undefined) {
  // The mission rule names no card of the pool, so its use is tagged as the rule itself.
  if (command.kind === 'use-new-orders' && command.stratagemKey === undefined) return { key: NEW_ORDERS.key, name: NEW_ORDERS.name }
  const key = command.kind === 'use-stratagem' ? command.key : command.kind === 'use-new-orders' ? command.stratagemKey : null
  const name = player?.stratagems.find((candidate) => candidate.key === key)?.name
  return key && name ? { key, name } : null
}

function describe(
  command: Command,
  after: BattleState,
  before: { round: number; phase: Phase; active: PlayerId | null; byHand: boolean },
  by: PlayerId,
  player: PlayerState | undefined,
  { named, unarmed }: SeatNames,
  deployments: ReadonlyMap<string, string>,
): string | null {
  const who = named.get(by) ?? 'Someone'
  // Setting the table can be done for someone else, so a line names the army it changed.
  const targetId = commandTarget(command, by)
  const targetName = unarmed(targetId, by) ?? named.get(targetId) ?? 'another player'
  const whose = targetId === by ? 'their' : `${targetName}’s`
  const forTarget = targetId === by ? '' : ` for ${targetName}`

  switch (command.kind) {
    case 'configure-battle':
      if (before.byHand)
        return `${who} ${command.missionPackId ? `changes the missions${command.twistId ? ', with a mission twist' : ''}` : 'plays without a mission pack'}`
      // The twist is named by its pack's own id, which this file has no way to read
      // back into a name — `src/core` holds no game data. The log records that one is
      // in play; the battle facts name it from the pack.
      return `${who} ${command.limit === null ? 'sets up a battle sized by its rosters' : `sets a ${pointsSize(command.limit)} battle`}${command.twistId ? ' with a mission twist' : ''}${command.manual ? ', tracked manually' : ''}`
    case 'reset-setup':
      return `${who} resets battle setup`
    case 'set-setup-step':
      return `${who} moves battle setup to step ${command.step + 1}`
    case 'set-setup-checked':
      return `${who} marks setup step ${command.step + 1} ${command.checked ? 'done' : 'not done'}`
    case 'set-attacker':
      return `${who} names ${named.get(command.attackerId) ?? 'someone'} as the attacker`
    case 'set-first-turn':
      return `${who} records that ${named.get(command.firstPlayerId) ?? 'someone'} takes the first turn`
    case 'set-side-disposition':
      return `${who} sets their side to play ${command.disposition.replaceAll('-', ' ')}`
    case 'set-side-warlord':
      return `${who} names ${named.get(command.playerId) ?? 'someone'}’s Warlord to lead their side`
    case 'attach-roster': {
      const detachment = command.roster.built?.detachment
      return `${who} brought ${command.roster.name}${detachment && !command.roster.name.includes(detachment) ? ` (${detachment})` : ''}${forTarget}`
    }
    case 'detach-roster':
      // The list is gone from the fold by the time this is written, so the line names
      // whose seat was emptied rather than what used to be in it.
      return `${who} took ${whose} army off the table`
    case 'lock-sealed-event-rosters':
      return 'The rosters are sealed for this battle'
    case 'set-battle-group':
      return command.groupId ? 'The battle counts for a group' : 'The battle no longer counts for a group'
    case 'appoint-referee':
      return 'A group organizer referees this battle'
    case 'set-prep': {
      if (command.deals) return `${who} deals the missions; the battle scores its cards and adds CP from here`
      const parts = [
        command.primary ? `${command.primary.name} as the primary` : null,
        player?.secondaries.length ? `${player.secondaries.map((secondary) => secondary.name).join(' and ')} as secondaries` : null,
        command.stratagems.length ? `${command.stratagems.length} stratagems` : null,
      ].filter(Boolean)
      return parts.length ? `${who} took ${parts.join(', ')}${forTarget}` : `${who} prepares the mission cards${forTarget}`
    }
    case 'set-deployment':
      return command.patternId
        ? `The battlefield is ${deployments.get(command.patternId) ?? titled(command.patternId)}`
        : `${who} clears the battlefield`
    case 'report-result':
      return 'The score was reported'
    case 'set-battlefield':
    case 'fix-battlefield':
      return `The battlefield is ${deployments.get(command.patternId) ?? titled(command.patternId)}`
    case 'fix-clock':
      return command.minutes ? `Each side has ${command.minutes} minutes on the chess clock` : 'The chess clock has no limit'
    case 'deploy-unit': {
      const unit = player?.units.find((candidate) => candidate.key === command.unitKey)?.name ?? 'a unit'
      if (targetId === by) return command.deployed ? `${who} put ${unit} on the table` : `${who} held ${unit} in reserve`
      return command.deployed ? `${who} puts ${whose} ${unit} on the table` : `${who} holds ${whose} ${unit} in reserve`
    }
    case 'split-unit': {
      const unit = player?.roster?.built?.units.find((candidate) => candidate.key === command.unitKey)
      const name = unit?.name ?? 'a unit'
      if (!command.split) return `${who} puts ${whose} ${name} back together`
      const first = command.split.models.reduce((total, count) => total + count, 0)
      const transport = transportLabel(player?.units ?? [], command.split.transportKey) ?? 'a transport'
      return `${who} splits ${whose} ${name}: ${first} start in ${transport}, ${(unit?.models ?? first) - first} in the other half`
    }
    case 'pick-unit-grant': {
      const unit = player?.units.find((candidate) => candidate.key === command.unitKey)?.name ?? 'a unit'
      return command.picked
        ? `${who} picks ${whose} ${unit} for ${command.rule}`
        : `${who} takes back ${command.rule} from ${whose} ${unit}`
    }
    case 'set-unit-formation': {
      const unit = player?.units.find((candidate) => candidate.key === command.unitKey)?.name ?? 'a unit'
      if (command.formation === 'embarked') {
        const transport = transportLabel(player?.units ?? [], command.transportKey ?? '') ?? 'a transport'
        return `${who} embarks ${whose} ${unit} in ${transport}`
      }
      if (command.formation === 'battlefield') return `${who} sets up ${whose} ${unit} on the battlefield`
      return `${who} places ${whose} ${unit} in ${titled(command.formation)}`
    }
    case 'use-army-choice': {
      const unit =
        command.unitKey === undefined ? null : (player?.units.find((candidate) => candidate.key === command.unitKey)?.name ?? 'a unit')
      const usedBy = unit ? `${whose} ${unit}` : `${whose} army`
      const kept = command.alongside ?? []
      const how = command.rolled === undefined ? '' : command.rolled ? ' (rolled)' : ' (chosen)'
      if (command.corrects?.completes)
        return `${who} completes round ${command.corrects.round}’s ${command.corrects.option} from ${command.rule} for ${usedBy}`
      if (command.corrects) {
        const { round, option } = command.corrects
        const pick = `round ${round}’s ${option} from ${command.rule} for ${usedBy}`
        if (command.option === null) return `${who} takes back ${pick}`
        if (command.option !== option) return `${who} corrects ${pick} to ${command.option}${how}`
        // The same option moves the use to the moment `missed` names, or corrects only whether it was rolled.
        if (command.missed) return `${who} moves ${pick}${how}`
        if (command.rolled === undefined) return `${who} clears whether ${pick} was rolled`
        return `${who} marks ${pick} as ${command.rolled ? 'rolled' : 'chosen'}`
      }
      if (command.option !== null)
        return `${who} uses ${command.option}${how} from ${command.rule} for ${usedBy}${kept.length ? `, beside ${formatList(kept)}` : ''}`
      return kept.length
        ? `${who} keeps only ${formatList(kept)} from ${command.rule} this round for ${usedBy}`
        : `${who} takes back this round’s ${command.rule} for ${usedBy}`
    }
    case 'set-painted':
      return command.painted ? `${who} marks ${whose} army battle ready` : `${who} removes the battle ready bonus from ${whose} army`
    case 'begin-battle': {
      const first = named.get(command.firstPlayerId) ?? 'someone'
      if (after.settings.manual)
        return `The battle begins, ${first} taking the first turn${after.settings.missionsLater ? ', scored by hand until its missions are in' : ''}`
      if (!after.attackerId) return `The battle begins, ${first} taking the first turn; both sides gain 1 CP`
      return `The battle begins, ${named.get(after.attackerId) ?? 'someone'} attacking and ${first} taking the first turn; both sides gain 1 CP`
    }
    case 'advance': {
      if (after.status === 'finished' || after.completionPending) {
        return targetId === by ? 'The last round ends' : `${who} ends the last round${forTarget}`
      }
      const next = named.get(after.activePlayerId ?? '') ?? 'the other player'
      const grant = after.settings.manual ? '' : '; both sides gain 1 CP'
      if (after.round !== before.round) {
        return targetId === by
          ? `Round ${after.round} begins${grant}`
          : `${who} ends the turn${forTarget}; round ${after.round} begins${after.settings.manual ? '' : ' and both sides gain 1 CP'}`
      }
      if (after.activePlayerId !== before.active) {
        return targetId === by ? `The turn passes to ${next}${grant}` : `${who} passes ${whose} turn to ${next}${grant}`
      }
      return `${who} ends the ${before.phase} phase${forTarget}`
    }
    case 'adjust-cp': {
      // A gain claimed from an ability that gains CP at a fixed moment (`dueAbilityCpGains`), or from a rule a roll, an event
      // or a choice decides (`claim`), names it. A gain exempt from the round's additional-CP limit says so, before any
      // late-recording note.
      const credited = command.ability ?? command.claim
      const from = command.delta > 0 && credited ? ` from ${credited}` : command.exempt ? ' (exempt)' : ''
      if (targetId === by)
        return command.delta > 0 ? `${who} gains ${command.delta} CP${from}` : `${who} spends ${Math.abs(command.delta)} CP`
      return command.delta > 0
        ? `${who} adds ${command.delta} CP${forTarget}${from}`
        : `${who} spends ${Math.abs(command.delta)} CP${forTarget}`
    }
    case 'resolve-tactical-hand': {
      const keys = command.keys ?? []
      if (!keys.length) return null
      const names = keys.map((key) => player?.secondaries.find((candidate) => candidate.key === key)?.name ?? 'a secondary')
      return `${who} discards ${names.join(' and ')}${command.gainCp ? ' and gains 1 CP' : ''}${forTarget}`
    }
    case 'use-stratagem': {
      const stratagem = player?.stratagems.find((candidate) => candidate.key === command.key)
      return stratagem
        ? `${who} uses ${targetId === by ? '' : `${whose} `}${stratagem.name} for ${command.cp ?? stratagem.cp} CP`
        : `${who} uses a stratagem${forTarget}`
    }
    case 'use-new-orders': {
      const discarded = player?.secondaries.find((secondary) => secondary.key === command.secondaryKey)?.name ?? 'a secondary'
      const drawn = player?.secondaries.find((secondary) => secondary.key === command.secondary.key)?.name ?? 'a secondary'
      const stratagem = player?.stratagems.find((candidate) => candidate.key === command.stratagemKey)
      return `${who} uses ${targetId === by ? '' : `${whose} `}${stratagem?.name ?? 'New Orders'} for ${command.cp ?? stratagem?.cp ?? 1} CP, discarding ${discarded} and drawing ${drawn}`
    }
    case 'score':
      return command.delta > 0
        ? `${who} scores ${command.delta} ${command.category}${forTarget}`
        : `${who} removes ${Math.abs(command.delta)} ${command.category}${forTarget}`
    case 'score-settlement': {
      const scores = command.scores.map((score) => {
        if (score.category === 'primary') return `${score.delta} primary VP`
        const secondary = player?.secondaries.find((candidate) => candidate.key === score.key)
        return `${score.delta} VP on ${secondary?.name ?? 'a secondary'}`
      })
      return `${who} settles ${scores.join(', ')}${forTarget}`
    }
    case 'correct-player': {
      const target = named.get(command.playerId) ?? 'a player'
      return `${who} corrects ${target}’s ${command.resource} by ${command.delta > 0 ? '+' : ''}${command.delta}`
    }
    case 'settle-opponent-turn':
      return `${who} confirms the previous turn has no scores to settle`
    case 'acknowledge-draw':
      return `${who} reviews the drawn missions${forTarget}`
    case 'acknowledge-scoring':
      return `${who} reviews mission scoring${forTarget}`
    case 'request-advance':
      return `${who} requests the next phase${forTarget}`
    case 'cancel-advance':
      return `${who} cancels the phase advance${forTarget}`
    case 'score-secondary': {
      const secondary = player?.secondaries.find((candidate) => candidate.key === command.key)
      return `${who} scores ${command.delta} on ${secondary?.name ?? 'a secondary'}${forTarget}`
    }
    case 'set-secondary-status': {
      const secondary = player?.secondaries.find((candidate) => candidate.key === command.key)
      const name = secondary?.name ?? 'a secondary'
      // Putting a card back is not giving up on it: it goes back in the deck to be drawn again, not to the bin.
      if (command.status === 'returned') return `${who} puts ${name} back in the deck${forTarget}`
      return `${who} marks ${name} ${command.status}${forTarget}`
    }
    case 'draw-secondary':
    case 'draw-secondaries':
      return `${who} ${drawDescription(command, player)}${forTarget}`
    case 'select-secret':
      return `${who} draws ${command.secondary.name}${forTarget}`
    case 'reveal-secret':
      return null
    // Running casualty counts, not events: the roster shows what is left.
    case 'set-unit':
    case 'wound-unit':
    case 'damage-unit':
      return null
    case 'select-mission': {
      const card =
        player?.primaryCard?.key === command.cardKey
          ? player.primaryCard
          : player?.secondaries.find((candidate) => candidate.key === command.cardKey)
      return `${who} records choices for ${card?.name ?? 'a mission'}`
    }
    case 'pause-clock':
      return `${who} pauses the timer`
    case 'resume-clock':
      return `${who} resumes the timer`
    case 'switch-clock': {
      const holders = sidePlayers(after, command.side)
      if (holders.some((candidate) => candidate.id === by)) return `${who} takes the clock`
      return `${who} hands the clock to ${holders.map((candidate) => named.get(candidate.id) ?? 'another player').join(' and ')}`
    }
    case 'end-battle': {
      if (command.reason !== 'conceded') return `${who} calls the battle early`
      const concedingPlayer = command.concededBy ? (named.get(command.concededBy) ?? 'another player') : who
      return !command.concededBy || command.concededBy === by ? `${who} concedes` : `${who} records that ${concedingPlayer} concedes`
    }
    case 'reopen-battle':
      // Only an event's organizer reopens a battle without a seat in it.
      return `${named.has(by) ? who : 'The organizer'} reopens the battle`
    case 'add-note':
      return `${who} notes: ${command.text.trim()}`
    case 'undo':
      return null
    default: {
      const exhaustive: never = command
      return exhaustive
    }
  }
}

function missedLabel(moment: BattleMoment, named: Map<PlayerId, string>): string {
  return `, recorded late for round ${moment.round}, ${named.get(moment.turn) ?? 'another player'}’s ${moment.phase} phase`
}

function drawDescription(
  command: Extract<Command, { kind: 'draw-secondary' | 'draw-secondaries' }>,
  player: PlayerState | undefined,
): string {
  const drawn = command.kind === 'draw-secondary' ? [command.secondary] : command.secondaries
  const names = drawn.map((card) => player?.secondaries.find((secondary) => secondary.key === card.key)?.name ?? 'a secondary')
  return `${command.kind === 'draw-secondaries' && command.selected ? 'selects' : 'draws'} ${names.join(' and ')}`
}

/** A slug the data never gave a printed name, put into the case a sentence needs. */
const titled = (slug: string) => slug.split('-').map(capitalised).join(' ')
