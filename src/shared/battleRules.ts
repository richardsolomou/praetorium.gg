import { currentMissionId, sameMissionId } from '../core/legacyIds'
import { opposingSide, refuse } from '../core/battlePrimitives'
import {
  type BattleState,
  type Command,
  type PlayerId,
  type PlayerState,
  type Secondary,
  type Refusal,
  reduceBattle,
  commandArmy,
  commandRefusal,
  missionsOpen,
  setupOpen,
  sideDisposition,
  sideCaptain,
  scoringTarget,
  pointsRound,
  FIXED_SECONDARIES,
  isKotcLimit,
  rosterlessDuel,
  PRIMARY_GUIDE,
  SECONDARY_GUIDE,
} from '../core/battle'
import { battlefieldMatchupIds } from '../contracts/terrainReference'
import type { MissionAward } from '../core/scoring'
import type { MissionSelectionKind } from '../core/missionSelections'
import type { PrimaryReplacement } from '../contracts/missions'
import { type LoadedRules, type BattleMissionRules, type BattleReadRules, missionFor } from './rules'
import type { DetachmentPack, Mission } from './rulesCards'

/**
 * Every primary a battle can play: the ones force dispositions pair, and the ones a pack gives by Detachment, which a side
 * picks for itself, as Combat Patrol's.
 */
function battlePrimaries(rules: Pick<BattleReadRules, 'primaries'> & Partial<Pick<BattleReadRules, 'detachmentPacks'>>) {
  return [...(rules.primaries ?? []), ...(rules.detachmentPacks ?? []).flatMap((pack) => pack.primaries)]
}

export function withAuthoritativeAwards<
  T extends Pick<Extract<Command, { kind: 'set-prep' }>, 'primary' | 'secondaries' | 'secondaryDeck'>,
>(prep: T, rules: LoadedRules, frozen?: PlayerState): T {
  const primaryByKey = new Map(battlePrimaries(rules).map((card) => [card.key, card]))
  const secondaryByKey = new Map((rules.secondaries ?? []).map((card) => [card.key, card]))
  const existing = frozen
    ? [...(frozen.primaryCard ? [frozen.primaryCard] : []), ...frozen.secondaries, ...(frozen.secondaryDeck ?? [])]
    : null
  const card = (submitted: Secondary, available: Map<string, AvailableCard>) => {
    const authoritative = authoritativeCard(submitted, available)
    return existing
      ? { ...authoritative, selection: existing.find((saved) => sameMissionId(saved.key, submitted.key))?.selection }
      : authoritative
  }
  return {
    ...prep,
    primary: prep.primary ? card(prep.primary, primaryByKey) : null,
    secondaries: prep.secondaries.map((secondary) => card(secondary, secondaryByKey)),
    secondaryDeck: prep.secondaryDeck?.map((secondary) => card(secondary, secondaryByKey)),
  }
}

type AvailableCard = { key: string; name: string; awards: MissionAward[]; selection?: MissionSelectionKind }

function authoritativeCard(submitted: Secondary, available: Map<string, AvailableCard>): Secondary {
  const authoritative = available.get(currentMissionId(submitted.key))
  return authoritative
    ? { key: authoritative.key, name: authoritative.name, awards: authoritative.awards, selection: authoritative.selection }
    : { key: submitted.key, name: submitted.name }
}

export function hydrateAuthoritativeAwards(state: BattleState, rules: BattleReadRules) {
  const primaryByKey = new Map(battlePrimaries(rules).map((card) => [card.key, card]))
  const secondaryByKey = new Map((rules.secondaries ?? []).map((card) => [card.key, card]))
  const hydrate = (card: Secondary, available: Map<string, AvailableCard>) =>
    card.awards === undefined ? { ...authoritativeCard(card, available), selection: card.selection } : card
  for (const player of state.players) {
    if (player.primaryCard) {
      const mission = state.status === 'setup' ? null : resolvedMissionForSide(state, rules, player.side)
      const primary = mission ? primaryByKey.get(mission.id) : null
      player.primaryCard = mission
        ? {
            // A battle that saved the card by its Game Datacards ID keeps it, which its other commands name.
            key: sameMissionId(player.primaryCard.key, mission.id) ? player.primaryCard.key : mission.id,
            name: mission.name,
            awards: player.primaryCard.awards ?? primary?.awards,
            selection: player.primaryCard.selection,
          }
        : hydrate(player.primaryCard, primaryByKey)
    }
    player.secondaries = player.secondaries.map((secondary) => hydrate(secondary, secondaryByKey))
    player.secondaryDeck = player.secondaryDeck?.map((secondary) => hydrate(secondary, secondaryByKey)) ?? null
  }
}

/**
 * The mission a side plays: its matchup's, whose deployments and caps it keeps, with the primary the battle's twist gives
 * it in place of its own. A shared primary the table has not settled yet leaves the matchup's, and the battle cannot start.
 * On a pack whose primaries go by Detachment, the one the side picked, as its mission cards record it.
 */
export function resolvedMissionForSide(state: BattleState, rules: BattleMissionRules, side: number): Mission | null {
  return missionUnder(state.settings, state, rules, side)
}

/**
 * The settings a battle's missions are set up under. One scored by hand until they are in plays none yet, so every reader of
 * the battle sees none, while the cards that complete it answer to the ones its matchup will deal.
 */
const setupSettings = (state: BattleState) => (missionsOpen(state) ? { ...state.settings, manual: false } : state.settings)

function missionUnder(settings: BattleState['settings'], state: BattleState, rules: BattleMissionRules, side: number): Mission | null {
  const patrol = detachmentPackOf(settings, rules)
  if (patrol) return detachmentMission(patrol, sideCaptain(state, side)?.primaryCard?.key)
  const opponent = opposingSide(state, side)
  const matchup = (own: number, opposing: number | undefined) =>
    matchupMission(rules, settings, {
      own: sideDisposition(state, own),
      opposing: opposing === undefined ? null : sideDisposition(state, opposing),
    })
  const mission = matchup(side, opponent)
  const replacement = primaryReplacement({ settings }, rules)
  if (!mission || !replacement) return mission
  const primary =
    replacement.with === 'opponents' ? (opponent === undefined ? null : matchup(opponent, side)) : sharedPrimary(state, rules, replacement)
  return primary ? { ...mission, id: primary.id, name: primary.name } : mission
}

/**
 * The pack a guided battle plays whose primaries go by Detachment, as Combat Patrol's. No list can buy one of its
 * Detachments, so each side picks its primary, which its `set-prep` records as any side's primary card.
 */
export function detachmentPackOf(
  settings: { manual?: boolean; missionPackId: string | null },
  rules: Partial<Pick<BattleMissionRules, 'detachmentPacks'>>,
): DetachmentPack | undefined {
  if (settings.manual || !settings.missionPackId) return undefined
  return rules.detachmentPacks?.find((pack) => pack.id === settings.missionPackId)
}

/**
 * The mission of a primary a side picked from a pack that gives them by Detachment: the pack's caps and deployments, and
 * no secondaries, since the pack deals none. A key the pack doesn't print is no mission, so such a battle can't start.
 */
export function detachmentMission(pack: DetachmentPack, key: string | null | undefined): Mission | null {
  const primary = key ? pack.primaries.find((candidate) => sameMissionId(candidate.key, key)) : undefined
  if (!primary) return null
  return {
    id: primary.key,
    name: primary.name,
    roundCap: pack.roundCap ?? null,
    gameCap: pack.gameCap ?? null,
    secondaryRoundCap: null,
    secondaryGameCap: null,
    fixedSecondaryCap: null,
    source: pack.name,
    packId: pack.id,
    deploymentIds: pack.deploymentIds ?? [],
    byDetachment: true,
  }
}

/**
 * The ceilings shown beside a side's totals where its own mission states none: the caps of the pack the battle is played
 * under, which every mission of the pack carries. A battle under no pack, as a manually tracked one, or a cap the pack
 * leaves unstated, falls back to the conventional guide.
 */
export function scoreGuides(
  settings: { manual?: boolean; missionPackId: string | null },
  rules: Partial<Pick<BattleMissionRules, 'missions' | 'detachmentPacks'>> | null | undefined,
): { primary: number; secondary: number } {
  const packId = settings.manual ? null : settings.missionPackId
  const patrol = packId ? rules?.detachmentPacks?.find((pack) => pack.id === packId) : undefined
  const mission = packId && !patrol ? [...(rules?.missions?.values() ?? [])].find((entry) => entry.packId === packId) : undefined
  const caps = patrol
    ? { primary: patrol.gameCap, secondary: patrol.secondaryGameCap }
    : { primary: mission?.gameCap, secondary: mission?.secondaryGameCap }
  return { primary: caps.primary ?? PRIMARY_GUIDE, secondary: caps.secondary ?? SECONDARY_GUIDE }
}

/** What the battle's twist puts in place of the primaries, if it is one that does. */
export function primaryReplacement(state: Pick<BattleState, 'settings'>, rules: Pick<BattleMissionRules, 'missionTwists'>) {
  if (state.settings.manual || !state.settings.twistId || !state.settings.twistPrimaries) return null
  return (
    rules.missionTwists?.get(state.settings.missionPackId ?? '')?.find((twist) => sameMissionId(twist.id, state.settings.twistId))
      ?.replacesPrimary ?? null
  )
}

function sharedPrimary(state: BattleState, rules: BattleMissionRules, replacement: Extract<PrimaryReplacement, { with: 'shared' }>) {
  const id = replacement.candidates.find((candidate) => sameMissionId(candidate, state.settings.twistPrimaryId))
  const card = id === undefined ? undefined : rules.primaries?.find((primary) => sameMissionId(primary.key, id))
  return card ? { id: card.key, name: card.name } : null
}

/** The mission a side plays for its matchup, or none for a battle tracked by hand. */
export function matchupMission(
  rules: BattleMissionRules,
  settings: { manual?: boolean; missionPackId: string | null },
  matchup: { own: string | null; opposing: string | null },
) {
  return settings.manual ? null : missionFor(rules, matchup.own, matchup.opposing, settings.missionPackId)
}

/**
 * Why the rules won't begin this battle: its cards, then its battlefield. One begun to be scored by hand (`missions: 'later'`)
 * plays neither yet, and one that deals its missions at once may leave its battlefield unrecorded.
 */
export function setupReferenceError(
  state: ReturnType<typeof reduceBattle>,
  rules: LoadedRules,
  missions?: 'dealt' | 'later',
): Refusal | null {
  if (state.settings.manual || missions === 'later') return null
  const cards = missionCardsRefusal(state, rules)
  if (cards) return cards
  // A practice battle whose every army is a faction alone has no units to deploy, so it may skip the battlefield; one it
  // chose is checked as any other.
  if (!state.deploymentId && !state.settings.terrainLayoutId && (missions === 'dealt' || rosterlessDuel(state))) return null
  return battlefieldRefusal(state, rules, missions !== 'dealt')
}

/** Why the cards recorded can't be the missions the battle deals. */
function missionCardsRefusal(state: BattleState, rules: BattleReadRules): Refusal | null {
  const { sides, dispositions, missions, patrol } = table(state, rules)
  return patrol
    ? patrolCardsError(state, patrol, missions, isKotcLimit(state.settings.limit))
    : missionCardsError(state, rules, sides, missions, dispositions)
}

/** What a battle's cards and battlefield are checked against: its sides, their Force Dispositions and the missions those make. */
function table(state: BattleState, rules: BattleReadRules) {
  // A matchup is between the two sides, so it is read off each side's captain. Taking
  // the first two seats instead held while side 0 was always one player, and put a 2v1
  // whose pair opened the battle into a matchup between its own allies.
  const sides = [...new Set(state.players.map((player) => player.side))].toSorted((left, right) => left - right)
  const dispositions = sides.map((side) => sideDisposition(state, side))
  const missions = [0, 1].map((at) => (sides[at] === undefined ? null : missionUnder(setupSettings(state), state, rules, sides[at])))
  return { sides, dispositions, missions, patrol: detachmentPackOf(setupSettings(state), rules) }
}

/** Why a battlefield doesn't fit the battle: unknown, or not one its missions and matchup print, where those are known. */
function battlefieldRefusal(state: ReturnType<typeof reduceBattle>, rules: LoadedRules, layoutNeeded: boolean): Refusal | null {
  const {
    dispositions: [one, two],
    missions,
  } = table(state, rules)
  const kotc = isKotcLimit(state.settings.limit)
  const deploymentId = state.deploymentId
  if (!deploymentId) return refuse('missing-deployment', 'choose a deployment')
  if (!rules.deployments.some((deployment) => sameMissionId(deployment.id, deploymentId)))
    return refuse('unknown-deployment', 'that deployment is not available')
  if (
    !kotc &&
    missions.some((mission) => mission?.deploymentIds.length && !mission.deploymentIds.some((id) => sameMissionId(id, deploymentId)))
  )
    return refuse('deployment-mismatch', 'that deployment does not match the mission')
  if (!state.settings.terrainLayoutId) return kotc && layoutNeeded ? refuse('missing-terrain', 'choose a battlefield') : null
  const terrain = rules.terrainLayouts.find((layout) => sameMissionId(layout.id, state.settings.terrainLayoutId))
  if (!terrain) return refuse('unknown-terrain', 'that terrain layout is not available')
  const matchups = new Set(battlefieldMatchupIds({ kotc, missionPackId: state.settings.missionPackId }, one && two ? [one, two] : []))
  if (matchups.size && !matchups.has(terrain.matchupId)) return refuse('terrain-mismatch', 'that terrain layout does not match the armies')
  if (terrain.deploymentId && !sameMissionId(terrain.deploymentId, state.deploymentId))
    return refuse('terrain-mismatch', 'that terrain layout does not match the deployment')
  if (!terrain.geometry) return refuse('terrain-geometry-missing', 'exact terrain data is not available yet')
  return null
}

/** Why a known matchup has no missions: the pack doesn't print it, or its twist's shared primary is still to be agreed. */
function matchupError(
  state: BattleState,
  rules: BattleMissionRules,
  missions: (Mission | null)[],
  [one, two]: (string | null | undefined)[],
): Refusal | null {
  if (!one || !two) return null
  if (state.settings.missionPackId && missions.some((mission) => !mission))
    return refuse('matchup-not-in-pack', 'the selected mission pack does not contain this matchup')
  const replacement = primaryReplacement({ settings: setupSettings(state) }, rules)
  return replacement?.with === 'shared' && !sharedPrimary(state, rules, replacement)
    ? refuse('twist-primary-unchosen', 'agree on or roll for the primary the twist gives both players')
    : null
}

/** Why a battle's mission cards can't start it: each side's primary for its matchup, its twist's, and its secondaries. */
function missionCardsError(
  state: BattleState,
  rules: BattleReadRules,
  sides: number[],
  missions: (Mission | null)[],
  dispositions: (string | null | undefined)[],
): Refusal | null {
  const unmatched = matchupError(state, rules, missions, dispositions)
  if (unmatched) return unmatched
  const prepared = missions.every((mission, index) => {
    if (!mission) return true
    const captain = sideCaptain(state, sides[index]!)
    return cardsPrepared(captain, captain.primaryCard, mission, rules)
  })
  if (!prepared) return refuse('mission-cards-unprepared', 'every side must prepare its mission cards')
  return null
}

type PreparedSecondaries = {
  secondaryMode: PlayerState['secondaryMode']
  secondaries: readonly Pick<Secondary, 'key'>[]
  secondaryDeck?: { key: string }[] | null
}

/** Whether a side's cards are its mission's primary with the whole deck, and both fixed cards where it plays those. */
function cardsPrepared(
  cards: PreparedSecondaries,
  primary: Pick<Secondary, 'key'> | null,
  mission: Mission,
  rules: Pick<BattleReadRules, 'primaries' | 'secondaries'>,
): boolean {
  const expectedSecondaries = new Set((rules.secondaries ?? []).map((card) => card.key))
  if (!(rules.primaries ?? []).some((card) => card.key === mission.id) || expectedSecondaries.size === 0) return true
  if (!sameMissionId(primary?.key, mission.id) || !completeDeck(cards.secondaryDeck, expectedSecondaries)) return false
  if (cards.secondaryMode !== 'fixed') return true
  const fixedSecondaries = new Set(
    (rules.secondaries ?? []).filter((card) => card.awards.some((award) => award.mode === 'fixed')).map((card) => card.key),
  )
  return (
    cards.secondaries.length === FIXED_SECONDARIES &&
    new Set(cards.secondaries.map((card) => card.key)).size === FIXED_SECONDARIES &&
    cards.secondaries.every((card) => fixedSecondaries.has(currentMissionId(card.key)))
  )
}

/**
 * Why the rules won't deal the missions of a battle scored by hand, whatever cards its sides choose: its pack doesn't print the
 * matchup or play its format, or the twist's shared primary is still to be agreed.
 */
function openMissionsRefusal(state: BattleState, rules: BattleReadRules): Refusal | null {
  const { dispositions, missions, patrol } = table(state, rules)
  if (patrol) return patrolCardsError(state, patrol, [], isKotcLimit(state.settings.limit))
  const unmatched = matchupError(state, rules, missions, dispositions)
  if (unmatched) return unmatched
  return missions.every(Boolean) ? null : refuse('matchup-not-in-pack', 'a side’s primary follows from both armies’ Force Dispositions')
}

/** Why the cards a `set-prep` with `deals` carries are not the missions the matchup deals both sides now. */
function dealtCardsRefusal(
  state: BattleState,
  by: PlayerId,
  command: Extract<Command, { kind: 'set-prep' }>,
  deals: NonNullable<Extract<Command, { kind: 'set-prep' }>['deals']>,
  rules: LoadedRules,
): Refusal | null {
  // The core says why a battle that is not scored by hand, or misses an army, deals nothing.
  if (!missionsOpen(state) || state.players.some((player) => !player.roster)) return null
  const unmatched = openMissionsRefusal(state, rules)
  if (unmatched) return unmatched
  const sides = [
    { cards: command, side: commandArmy(state, by, command)?.side },
    { cards: { ...deals, kind: 'set-prep' as const }, side: state.players.find((player) => player.id === deals.playerId)?.side },
  ]
  for (const { cards, side } of sides) {
    if (side === undefined) return null
    const refusal = setupPrepError(state, cards, rules)
    if (refusal) return refusal
    if (detachmentPackOf(setupSettings(state), rules)) continue
    const mission = missionUnder(setupSettings(state), state, rules, side)
    if (mission && !cardsPrepared(cards, cards.primary, mission, rules))
      return refuse('mission-cards-mismatch', 'those mission cards do not match this battle')
  }
  return null
}

/**
 * Why a battle on a pack whose primaries go by Detachment, as Combat Patrol, can't start: the pack pits one army against
 * one, deals no secondaries, so no King of the Colosseum game plays it, and every side plays the primary it picked from it.
 */
function patrolCardsError(
  state: ReturnType<typeof reduceBattle>,
  pack: DetachmentPack,
  missions: (Mission | null)[],
  kotc: boolean,
): Refusal | null {
  if (state.settings.teamBattle || state.players.length !== 2) return refuse('pack-format', `${pack.name} is played one army against one`)
  if (kotc) return refuse('pack-format', `King of the Colosseum is not played with ${pack.name}`)
  if (missions.some((mission) => !mission)) return refuse('mission-cards-unprepared', `each side must pick its ${pack.name} primary`)
  return null
}

/**
 * Why a side can't record a secondary hand while the table sets up a pack that deals none, as Combat Patrol. The battle page
 * writes such a side's pick with no deck, from the pack's primaries; one that still sends a deck, or another pack's primary,
 * runs an older build, and its write would erase the pick.
 */
function setupPrepError(
  state: ReturnType<typeof reduceBattle>,
  command: Extract<Command, { kind: 'set-prep' }>,
  rules: Partial<Pick<BattleMissionRules, 'detachmentPacks'>>,
): Refusal | null {
  const pack = detachmentPackOf(setupSettings(state), rules)
  if (!pack) return null
  if (command.secondaryDeck?.length || command.secondaries.length) return refuse('pack-format', `${pack.name} deals no secondaries`)
  if (command.primary && !pack.primaries.some((card) => sameMissionId(card.key, command.primary?.key)))
    return refuse('pack-format', `${command.primary.name} is not a ${pack.name} primary`)
  return null
}

function completeDeck(cards: { key: string }[] | null | undefined, expected: Set<string>): boolean {
  return cards?.length === expected.size && cards.every((card) => expected.has(currentMissionId(card.key)))
}

function repairPrepReferenceError(
  state: ReturnType<typeof reduceBattle>,
  by: PlayerId,
  command: Extract<Command, { kind: 'set-prep' }>,
  rules: LoadedRules,
): Refusal | null {
  const player = commandArmy(state, by, command)
  if (!player) return null
  const mission = resolvedMissionForSide(state, rules, player.side)
  const expectedSecondaries = new Set((rules.secondaries ?? []).map((card) => card.key))
  const primaryExists = (rules.primaries ?? []).some((card) => card.key === mission?.id)
  if (
    !mission ||
    !primaryExists ||
    !sameMissionId(command.primary?.key, mission.id) ||
    !expectedSecondaries.size ||
    !completeDeck(command.secondaryDeck, expectedSecondaries)
  ) {
    return refuse('mission-cards-mismatch', 'those mission cards do not match this battle')
  }
  return null
}

/**
 * The matched-play ceilings, refused rather than only shown as guidance.
 *
 * Only a score that raises the total is checked: a correction reducing one, or one
 * made without a resolvable mission, is never guessed at and always allowed through.
 */
export function scoringCapError(
  state: ReturnType<typeof reduceBattle>,
  by: PlayerId,
  command: Extract<Command, { kind: 'score' } | { kind: 'score-secondary' } | { kind: 'score-settlement' }>,
  rules: BattleMissionRules,
): Refusal | null {
  const target = scoringTarget(state, by, command)
  if (!target || state.settings.manual) return null
  if (command.kind === 'score-settlement' && command.scores.some((score) => score.category === 'primary' && score.final)) {
    const invalid = commandRefusal(state, by, command)
    if (invalid) return invalid
  }
  const deltas =
    command.kind === 'score-settlement'
      ? {
          primary: command.scores.filter((score) => score.category === 'primary').reduce((sum, score) => sum + score.delta, 0),
          secondary: command.scores.filter((score) => score.category === 'secondary').reduce((sum, score) => sum + score.delta, 0),
        }
      : {
          primary: command.kind === 'score' && command.category === 'primary' ? command.delta : 0,
          secondary:
            command.kind === 'score' && command.category === 'secondary'
              ? command.delta
              : command.kind === 'score-secondary'
                ? command.delta
                : 0,
        }
  const mission = resolvedMissionForSide(state, rules, target.side)
  if (!mission) return null
  // The round the points land in, which for a settlement of a turn already ended is
  // the round that turn was in rather than the one now being played.
  const round = command.kind === 'score-settlement' ? pointsRound(state, command) : state.round
  const named = round === state.round ? 'this round’s' : `battle round ${round}’s`
  // A fixed card carries a ceiling of its own for the whole battle, which the per-round
  // and per-battle secondary caps do not cover: a card paying per model destroyed would
  // otherwise bank as much as the battle's whole allowance on its own.
  const cardCap = mission.fixedSecondaryCap
  if (target.secondaryMode === 'fixed' && cardCap) {
    const byCard =
      command.kind === 'score-settlement'
        ? command.scores.flatMap((score) => (score.category === 'secondary' && score.delta > 0 ? [[score.key, score.delta] as const] : []))
        : command.kind === 'score-secondary' && command.delta > 0
          ? [[command.key, command.delta] as const]
          : []
    for (const [key, delta] of byCard) {
      if ((target.scored[key] ?? 0) + delta > cardCap)
        return refuse('score-cap-card', `that would score past the ${cardCap} VP cap for one fixed secondary mission`)
    }
  }
  for (const category of ['primary', 'secondary'] as const) {
    const delta = deltas[category]
    if (delta <= 0) continue
    const roundCap = category === 'primary' ? mission.roundCap : mission.secondaryRoundCap
    const gameCap = category === 'primary' ? mission.gameCap : mission.secondaryGameCap
    const roundSoFar =
      ((category === 'primary' ? target.primaryByRound : target.secondaryByRound)[round - 1] ?? 0) -
      (category === 'primary' && round === state.round ? target.finalPrimary : 0)
    const finalDelta =
      command.kind === 'score-settlement' && category === 'primary'
        ? command.scores.reduce((sum, score) => sum + (score.category === 'primary' ? (score.final?.delta ?? 0) : 0), 0)
        : 0
    const gameSoFar = category === 'primary' ? target.primary : target.secondary
    const label = category === 'primary' ? 'primary mission' : 'secondary missions'
    if (roundCap !== null && roundSoFar + delta - finalDelta > roundCap)
      return refuse('score-cap-round', `that would score past ${named} ${roundCap} VP cap for ${label}`)
    if (gameCap !== null && gameSoFar + delta > gameCap)
      return refuse('score-cap-battle', `that would score past the battle’s ${gameCap} VP cap for ${label}`)
  }
  return null
}

/** What the loaded rules refuse of a command against the state it would land on, or null: the service and a device both ask it. */
export function battleRulesRefusal(state: BattleState, by: PlayerId, command: Command, rules: LoadedRules): Refusal | null {
  switch (command.kind) {
    case 'begin-battle':
      return setupReferenceError(state, rules, command.missions)
    case 'set-prep':
      if (command.deals) return dealtCardsRefusal(state, by, command, command.deals, rules)
      return state.status === 'playing' && !missionsOpen(state)
        ? repairPrepReferenceError(state, by, command, rules)
        : setupPrepError(state, command, rules)
    case 'set-deployment':
    case 'set-battlefield': {
      // Setup checks its battlefield as it begins; one recorded in play has no later moment to be checked at.
      if (state.status !== 'playing' || command.patternId === null) return null
      const terrainLayoutId = command.kind === 'set-battlefield' ? command.terrainLayoutId : null
      return battlefieldRefusal(
        { ...state, deploymentId: command.patternId, settings: { ...state.settings, terrainLayoutId } },
        rules,
        command.kind === 'set-battlefield',
      )
    }
    case 'score':
    case 'score-secondary':
    case 'score-settlement':
      return scoringCapError(state, by, command, rules)
    default:
      return null
  }
}

/** What only the rules can tell `battleView`: the pack's ceilings, and for a setup still open its missions and why they can't be dealt. */
export function battleViewRules(state: BattleState, rules: BattleReadRules | null | undefined) {
  return {
    guides: scoreGuides(state.settings, rules),
    dealRefusal: !rules
      ? null
      : missionsOpen(state)
        ? openMissionsRefusal(state, rules)
        : state.status === 'setup'
          ? missionCardsRefusal(state, rules)
          : null,
    missions: rules && setupOpen(state) ? [0, 1].map((side) => missionUnder(setupSettings(state), state, rules, side)) : [],
  }
}

/** The command with its cards as the rules print them. Cards already settled in play keep the choices they were dealt with. */
export function withRulesCards(state: BattleState, by: PlayerId, command: Command, rules: LoadedRules): Command {
  const frozen = () => (state.status === 'playing' && !missionsOpen(state) ? commandArmy(state, by, command) : undefined)
  if (command.kind === 'set-prep') {
    const cards = withAuthoritativeAwards(command, rules, frozen())
    return command.deals ? { ...cards, deals: withAuthoritativeAwards(command.deals, rules) } : cards
  }
  if (command.kind === 'attach-roster' && command.prep) return { ...command, prep: withAuthoritativeAwards(command.prep, rules, frozen()) }
  return command
}
