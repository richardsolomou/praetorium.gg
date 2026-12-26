import { refuse } from './battlePrimitives'
import { correctStratagemTiming } from './stratagemCorrections'
import { BATTLE_ROUNDS } from './battlePhases'
import { missionsOpen } from './battleSeats'
import { isKotcLimit, fitsBattleSize, teamArmyProblems, pointsBudgetsAgree, allowsFactionOnly, isFactionOnlyArmy } from './battleFormat'
import { sideDisposition, sideDispositionChoices, sideWarlord, sideWarlordChoices, sideCaptain } from './battleSides'
import { playedMoment } from './battleMoments'
import type { PlayerId, Secondary, SecondaryMode, Command, Refusal, PlayerState, BattleState } from './battle'
import { type Stratagem, STRATAGEMS_MAX, STRATAGEM_CP_MAX } from './battleStratagems'

/** The mission pack's rule, enforced as a maximum in `validate`, since a player picking them sends each choice as it is made. */
export const FIXED_SECONDARIES = 2
export const SECONDARY_DECK_MAX = 60

export type BattlePrep = {
  stratagems: Stratagem[]
  secondaries: Secondary[]
  secondaryDeck?: Secondary[]
  primary: Secondary | null
  secondaryMode: SecondaryMode
}

/** The other side's cards, and a seat on that side. */
export type DealtPrep = BattlePrep & { playerId: PlayerId }

export function missingRosterRefusal(state: BattleState): Refusal | null {
  if (state.players.every((candidate) => candidate.roster)) return null
  return refuse('missing-roster', state.settings.teamBattle ? 'every army needs a list' : 'both armies need a list')
}

/** Why the armies can't play a battle that deals missions. */
export function armiesRefusal(state: BattleState): Refusal | null {
  const unlisted = missingRosterRefusal(state)
  if (unlisted) return unlisted
  if (state.settings.sizeFromRosters && state.settings.limit === null)
    return refuse('roster-format-mismatch', 'choose matching roster formats for each side')
  // The Force Disposition decides each side's primary, so it must be settled first.
  if (
    state.players.some((candidate) => sideDispositionChoices(state, candidate.side).length > 1 && !sideDisposition(state, candidate.side))
  )
    return refuse('missing-disposition', 'each side must choose the force disposition it plays')
  if (state.players.some((candidate) => sideWarlordChoices(state, candidate.side).length > 1 && !sideWarlord(state, candidate.side)))
    return refuse('missing-warlord', 'each side of allies must choose whose Warlord leads it')
  if (state.players.some((candidate) => candidate.roster?.built && !fitsBattleSize(state.settings, candidate.roster.built)))
    return refuse('roster-size-mismatch', 'every roster must match the battle size')
  if (!state.settings.teamBattle && !state.settings.sizeFromSides && !pointsBudgetsAgree(state))
    return refuse('roster-format-mismatch', 'choose matching points budgets for each side')
  const armyProblem = teamArmyProblems(state)[0]
  if (armyProblem) return refuse(armyProblem.code, armyProblem.message)
  // A sealed event's lists drop their saved IDs, so a sealed list with no units is never a faction-only army.
  if (!state.sealedEventToken && !allowsFactionOnly(state) && state.players.some(isFactionOnlyArmy))
    return refuse(
      'faction-only-army',
      state.settings.teamBattle ? 'every army in a team battle needs a list' : 'choose a saved list for this battle',
    )
  return null
}

type MissionCards = Pick<PlayerState, 'primaryCard' | 'secondaryMode' | 'secondaries' | 'secondaryDeck'>

/** A pack that deals no secondaries records no deck. */
export function sideMissionsIn(cards: MissionCards): boolean {
  if (!cards.primaryCard) return false
  if (cards.secondaryMode === 'tactical') return Boolean(cards.secondaryDeck?.length)
  return !cards.secondaryDeck?.length || cards.secondaries.length === FIXED_SECONDARIES
}

const captains = (state: BattleState) => [...new Set(state.players.map((player) => player.side))].map((side) => sideCaptain(state, side))

export function missionsIn(state: BattleState): boolean {
  return state.settings.missionPackId !== null && state.players.every((player) => player.roster) && captains(state).every(sideMissionsIn)
}

export function dealsRefusal(state: BattleState, player: PlayerState, command: Extract<Command, { kind: 'set-prep' }>, deals: DealtPrep) {
  if (state.status === 'setup') return refuse('battle-not-started', 'a battle not yet begun deals its missions as it begins')
  if (!missionsOpen(state)) return refuse('cards-settled', 'this battle already deals its missions')
  const other = state.players.find((candidate) => candidate.id === deals.playerId)
  if (!other) return refuse('unknown-player', 'that player is not in this battle')
  if (other.side === player.side) return refuse('invalid-sides', 'missions are dealt to both sides together')
  if (state.settings.missionPackId === null)
    return refuse('mission-cards-unprepared', 'choose a mission pack before its missions are dealt')
  const armies = armiesRefusal(state)
  if (armies) return armies
  for (const prep of [command, deals]) {
    const refusal = prepRefusal(state, prep)
    if (refusal) return refusal
    if (!sideMissionsIn({ ...prep, primaryCard: prep.primary, secondaryDeck: prep.secondaryDeck ?? null }))
      return refuse('mission-cards-unprepared', 'every side must prepare its mission cards')
  }
  return null
}

export function prepRefusal(state: BattleState, prep: BattlePrep): Refusal | null {
  if (isKotcLimit(state.settings.limit) && prep.secondaryMode !== 'tactical')
    return refuse('not-tactical', 'King of the Colosseum requires tactical secondaries')
  return validatePrep(prep)
}

/** From the moment being played on: the points so far stay on no card, and CP comes with the next Command phase. */
export function dealMissions(state: BattleState, { playerId, ...prep }: DealtPrep) {
  const other = state.players.find((player) => player.id === playerId)
  if (other) applyPrep(sideCaptain(state, other.side), prep)
  const { manual: _manual, missionsLater: _later, ...settings } = state.settings
  state.settings = settings
  const now = playedMoment(state)
  if (now) state.dealtFrom = now
  for (const player of state.players) {
    player.handScored = {
      primary: player.primary - player.corrections.primary,
      secondary: player.secondary - player.corrections.secondary,
    }
    player.bonusCpByRound = Array(BATTLE_ROUNDS).fill(0)
  }
}

export function applyPrep(player: PlayerState, prep: BattlePrep | null | undefined) {
  const chosen = prep ?? { stratagems: [], secondaries: [], primary: null, secondaryMode: 'tactical' as const }
  const deck = chosen.secondaryDeck?.map((secondary) => ({ ...secondary, name: secondary.name.trim() })) ?? null
  const unnamedSecondary =
    player.secondary - Object.values(player.scored).reduce((total, points) => total + points, 0) - player.corrections.secondary
  const unnamedByRound = Array.from(
    { length: BATTLE_ROUNDS },
    (_, round) =>
      (player.secondaryByRound[round] ?? 0) -
      Object.values(player.scoredByRound).reduce((total, scores) => total + (scores[round] ?? 0), 0) -
      (player.correctionByRound.secondary[round] ?? 0),
  )
  player.stratagems = chosen.stratagems.map((stratagem) => correctStratagemTiming({ ...stratagem, name: stratagem.name.trim() }))
  player.secondaries = chosen.secondaries.map((secondary) => ({
    ...(deck?.find((candidate) => candidate.key === secondary.key) ?? secondary),
    name: (deck?.find((candidate) => candidate.key === secondary.key)?.name ?? secondary.name).trim(),
  }))
  player.primaryCard = chosen.primary ? { ...chosen.primary, name: chosen.primary.name.trim() } : null
  player.secondaryMode = chosen.secondaryMode
  player.secondaryDeck = deck
  player.secondaryStatus = Object.fromEntries(player.secondaries.map((secondary) => [secondary.key, 'active']))
  const kept = Object.fromEntries(
    Object.entries(player.scored).filter(([key]) => player.secondaries.some((secondary) => secondary.key === key)),
  )
  player.scored = kept
  player.secondary = Object.values(kept).reduce((total, points) => total + points, player.corrections.secondary + unnamedSecondary)
  player.scoredByRound = Object.fromEntries(
    Object.entries(player.scoredByRound).filter(([key]) => player.secondaries.some((secondary) => secondary.key === key)),
  )
  player.secondaryByRound = Array.from(
    { length: BATTLE_ROUNDS },
    (_, round) =>
      Object.values(player.scoredByRound).reduce((total, scores) => total + (scores[round] ?? 0), 0) +
      (player.correctionByRound.secondary[round] ?? 0) +
      (unnamedByRound[round] ?? 0),
  )
}

export function repairPrep(player: PlayerState, prep: BattlePrep) {
  const deck = prep.secondaryDeck?.map((secondary) => ({ ...secondary, name: secondary.name.trim() })) ?? null
  player.secondaryDeck = deck
  if (!player.primaryCard && prep.primary) player.primaryCard = { ...prep.primary, name: prep.primary.name.trim() }
  if (player.secondaryMode === 'fixed' && deck) {
    player.secondaries = player.secondaries.map((secondary) => {
      const restored = deck.find((candidate) => candidate.key === secondary.key)
      return restored ? { ...secondary, ...restored } : secondary
    })
  }
}

export function canRepairPlayingPrep(player: PlayerState, prep: BattlePrep) {
  const sameKeys = (left: readonly { key: string }[], right: readonly { key: string }[]) =>
    left.length === right.length && left.every((entry, index) => entry.key === right[index]?.key)
  if (player.secondaryDeck?.length || !prep.secondaryDeck?.length) return false
  if (player.secondaryMode !== prep.secondaryMode || !sameKeys(prep.stratagems, player.stratagems)) return false
  if (player.primaryCard && prep.primary?.key !== player.primaryCard.key) return false
  if (player.secondaryMode === 'tactical') return player.secondaries.length === 0 && prep.secondaries.length === 0
  return sameKeys(prep.secondaries, player.secondaries)
}

export function validatePrep(prep: BattlePrep): Refusal | null {
  if (prep.stratagems.length > STRATAGEMS_MAX) return refuse('invalid-prep', `that is more than ${STRATAGEMS_MAX} stratagems`)
  if (prep.stratagems.some((stratagem) => !stratagem.name.trim())) return refuse('invalid-prep', 'name every stratagem')
  if (prep.stratagems.some((stratagem) => stratagem.cp < 0 || stratagem.cp > STRATAGEM_CP_MAX)) {
    return refuse('invalid-prep', `a stratagem costs between 0 and ${STRATAGEM_CP_MAX} command points`)
  }
  if (prep.secondaries.length > FIXED_SECONDARIES) return refuse('invalid-prep', `that is more than ${FIXED_SECONDARIES} secondaries`)
  if (prep.secondaries.some((secondary) => !secondary.name.trim())) return refuse('invalid-prep', 'name every secondary')
  if (new Set(prep.secondaries.map((secondary) => secondary.key)).size !== prep.secondaries.length) {
    return refuse('invalid-prep', 'the selected secondaries contain duplicates')
  }
  if ((prep.secondaryDeck?.length ?? 0) > SECONDARY_DECK_MAX) return refuse('invalid-prep', 'that secondary deck is too large')
  if (prep.secondaryDeck?.some((secondary) => !secondary.name.trim())) return refuse('invalid-prep', 'name every secondary in the deck')
  if (prep.secondaryDeck && new Set(prep.secondaryDeck.map((secondary) => secondary.key)).size !== prep.secondaryDeck.length) {
    return refuse('invalid-prep', 'the secondary deck contains duplicates')
  }
  if (prep.secondaryMode === 'tactical' && !prep.secondaryDeck?.length) return refuse('invalid-prep', 'choose a tactical secondary deck')
  if (
    prep.secondaryDeck &&
    prep.secondaries.some((secondary) => !prep.secondaryDeck?.some((candidate) => candidate.key === secondary.key))
  ) {
    return refuse('invalid-prep', 'a selected secondary is not in the deck')
  }
  if (prep.primary && !prep.primary.name.trim()) return refuse('invalid-prep', 'name the primary mission')
  return null
}
