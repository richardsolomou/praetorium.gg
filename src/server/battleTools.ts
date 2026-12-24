import { z } from 'zod'
import {
  asSecondary,
  builtDetachments,
  FIXED_SECONDARIES,
  isKotcLimit,
  missionsOpen,
  MAX_EXEMPT_CP,
  rosterlessDuel,
  scoringDue,
  secondaryDrawTarget,
  sideCaptain,
  sideOwes,
  undrawnSecondaries,
  validate,
  type BattleState,
  type Command,
} from '../core/battle'
import type { BattleView } from '../core/battleView'
import { scoringDueFromTheirTurn } from '../core/battleSecondaries'
import { commandSchema, idSchema, rosterLimitSchema, ruleIdSchema } from '../core/commands'
import { currentBattleDetachmentIds } from '../core/retiredCatalogueIds'
import { sideStratagems } from '../core/sideStratagems'
import { battlefieldMatchupIds } from '../contracts/terrainReference'
import { createBattleSchema, submitSchema, tokenSchema } from '../contracts/schemas'
import { selectedBattleDetachmentData } from '../shared/battleDetachmentData'
import { frozenDetachmentRules } from '../shared/frozenArmyRules'
import { detachmentPackOf, setupReferenceError } from '../shared/battleRules'
import { gameReferencesFor } from '../shared/gameReferences'
import type { LoadedRules } from '../shared/rules'
import { resultOf, WRITE } from './accountToolResult'
import { type AgentTools, READ_ONLY_TOOL, signedInPlayer } from './agentTools'
import { app } from './app'
import { shareBattleLink, startDraftBattle } from './mutationTelemetry'
import { battleInvitePath } from '../core/notifications'
import { submitBattleCommand } from './battleSubmission'
import { withReminderSummaries } from './servedVsData'
import { productActions } from './productActions'

/** The domain's own shape for a command kind, so the agent schema keeps every storage limit `commandSchema` holds. */
function commandShape(kind: Command['kind']) {
  const options = (commandSchema as unknown as z.ZodDiscriminatedUnion<z.ZodObject[]>).options
  const shape = options.find((option) => (option.shape.kind as z.ZodLiteral).value === kind)
  if (!shape) throw new Error(`No command shape for ${kind}`)
  return shape
}

const PLAYER = 'The seat this is for, a players[].id from get_my_battle; omit for your own seat.'

/** A command kind as agents read it: the domain's fields with what each one means. */
function command(kind: Command['kind'], description: string, fields: Record<string, string> = {}, shape = commandShape(kind)) {
  const described = Object.fromEntries(
    Object.entries(fields).map(([field, text]) => [field, (shape.shape[field] as z.ZodType).describe(text)]),
  )
  return shape.extend(described).describe(description)
}

const PLAYER_FIELD = { playerId: PLAYER }
const MODEL_LINE =
  'The index in the unit’s modelLines of the kind of model, such as its sergeant; required when the unit has modelLines and refused otherwise.'

const configureBattle = z
  .object({
    kind: z.literal('configure-battle'),
    limit: rosterLimitSchema
      .nullable()
      .optional()
      .describe(
        'Battle size in points: 1000, 2000 or 3000, or 600 for King of the Colosseum; null takes it from the rosters, where each side plays to its lists added together and the bigger side sets the size.',
      ),
    missionPackId: idSchema.nullable().optional().describe('A mission pack id from list_reference; null for none.'),
    twistId: ruleIdSchema.nullable().optional().describe('A twist id the chosen pack prints; null for none.'),
    twistPrimaryId: ruleIdSchema
      .nullable()
      .optional()
      .describe(
        'For a twist whose replacesPrimary is shared: the candidate primary id the players agreed on or rolled for. Changing the twist clears it.',
      ),
    manual: z
      .boolean()
      .optional()
      .describe(
        'true tracks the battle by hand for good, without mission cards, stratagems or CP automation. Not needed to start early: begin-battle with missions later is scored by hand only until the missions are in.',
      ),
  })
  .describe(
    'Format step: changes only the battle settings given and keeps the rest. In a battle under way and scored by hand until its missions are in, only the mission pack and twist can change.',
  )

const setSecondaries = z
  .object({
    kind: z.literal('set-secondaries'),
    mode: z.enum(['tactical', 'fixed']).describe('tactical draws cards during the battle; fixed keeps two chosen cards all game.'),
    fixed: z
      .array(ruleIdSchema)
      .max(FIXED_SECONDARIES)
      .optional()
      .describe('With fixed, the two secondary card keys, from next.secondaryOptions where fixed is true.'),
    playerId: z.string().min(1).max(64).optional().describe('Any seat on the side to prepare; omit for your own side.'),
  })
  .describe(
    "Secondaries step: records the side's mission cards (its primary, the secondary deck and its stratagems) with the chosen secondary mode. Every side needs this before a battle begins with its missions dealt. In a battle under way and scored by hand it records only the mode, for deal-missions to deal.",
  )

const dealMissions = z
  .object({ kind: z.literal('deal-missions') })
  .describe(
    'A battle under way and scored by hand, once next.setup.mayDeal is true: deals both sides their mission cards. From here the battle scores cards, adds CP each Command phase and offers stratagems; points so far stay. Only send it when the players ask to; undo takes it back.',
  )

const drawSecondaries = z
  .object({
    kind: z.literal('draw-secondaries'),
    keys: z
      .array(ruleIdSchema)
      .min(1)
      .max(2)
      .optional()
      .describe('The exact tactical cards drawn at the table, by key; omit to have Praetorium deal them at random.'),
    playerId: z.string().min(1).max(64).optional().describe(PLAYER),
  })
  .describe("Command phase, tactical sides: draws the turn's owed cards together. Acknowledge them with acknowledge-draw.")

const attachSavedRoster = z
  .object({
    kind: z.literal('attach-saved-roster'),
    rosterId: z.string().min(1).max(64).describe('A roster id from list_my_rosters, built for this battle size.'),
    playerId: z.string().min(1).max(64).optional().describe(PLAYER),
  })
  .describe('Armies step: fields a saved roster on a seat, frozen as it is now. A place you play yourself fields one of your rosters.')

const useNewOrders = z
  .object({
    kind: z.literal('use-new-orders'),
    secondaryKey: ruleIdSchema.describe('The active tactical secondary to replace, by key from get_my_battle.'),
    playerId: idSchema.optional().describe(PLAYER),
  })
  .describe(
    "Tactical sides, once per battle at the end of the side's own Command phase: New Orders spends 1 CP to discard an active tactical secondary and draw a random replacement in one action. next.newOrders lists the sides that can use it now.",
  )

/**
 * The commands an agent records, each with what it means. Narrower than the site's
 * contract: rosters are fielded by id, and the mission cards and random draws the
 * page assembles from references are built here from the battle's own rules.
 */
export const agentCommandSchema = z.discriminatedUnion('kind', [
  configureBattle,
  attachSavedRoster,
  command('detach-roster', 'Armies step: removes the army from a seat during setup.', PLAYER_FIELD),
  command('set-painted', 'Armies step: battle ready (painted) armies score +10 VP at the start.', {
    painted: 'Whether the army is battle ready.',
    ...PLAYER_FIELD,
  }),
  command('set-side-warlord', 'Armies step, allied sides only: whose Warlord leads the side.', {
    side: 'The side index, 0 or 1, from players[].side.',
    playerId: 'The ally whose Warlord leads, from players[].warlordChoices.',
  }),
  command('set-side-disposition', 'Mission step: the Force Disposition a side plays, when its lists offer several.', {
    side: 'The side index, 0 or 1.',
    disposition: 'A Force Disposition id from players[].dispositionChoices.',
  }),
  command('set-battlefield', 'Battlefield step: the deployment and terrain layout.', {
    patternId: 'A deployment id from next.battlefields.',
    terrainLayoutId: 'Its terrain layout id from next.battlefields.',
  }),
  command('set-attacker', 'Defender step: after the roll-off, the attacker; the other side defends and deploys first.', {
    attackerId: 'The attacking side’s player id.',
  }),
  setSecondaries,
  dealMissions,
  command(
    'set-unit-formation',
    'Reserves step: where a unit starts; units left alone start on the battlefield. In play, battlefield records a reserve arriving or a unit disembarking.',
    {
      unitKey: 'A unit key from players[].units[].key.',
      formation: 'battlefield, strategic-reserves, deep-strike, or embarked.',
      transportKey: 'With embarked, the transport’s unit key.',
      ...PLAYER_FIELD,
    },
  ),
  command(
    'pick-unit-grant',
    'Reserves step: picks a unit for a rule that gives the units the player picks as the battle begins a deployment ability, as Thunderhawk Insertion’s Deep Strike, up to the rule’s count; picked: false takes it back. A unit with the pick in players[].units[].grantPicks can be picked; its formation options then include the ability.',
    {
      unitKey: 'A unit key from players[].units[].key.',
      rule: 'The rule’s name from that unit’s grantPicks.',
      picked: 'true to pick the unit, false to take the pick back.',
      ...PLAYER_FIELD,
    },
  ),
  command('set-first-turn', 'First turn step: who won the roll-off to go first.', { firstPlayerId: 'That side’s player id.' }),
  command('begin-battle', 'Starts the first Command phase once next.begin.refusal is null. Send next.begin.send as it is.', {
    firstPlayerId: 'Who takes the first turn, as set-first-turn recorded it.',
    attackerId: 'The attacker, as set-attacker recorded it; leave it out when nobody chose one.',
    missions:
      'dealt once both armies and missions are in; later starts without them, scored by hand with score and adjust-cp until deal-missions. A battlefield and attacker are optional either way.',
  }),
  command(
    'settle-opponent-turn',
    "Closes next.settlement: what the named side's cards scored at the end of its opponent's turn. Record any points first with score-settlement and that round, then send this.",
  ),
  drawSecondaries,
  command('acknowledge-draw', 'Command phase: the tactical side has read its newly drawn cards.', PLAYER_FIELD),
  command(
    'adjust-cp',
    'Command points outside the automatic Command phase gain, such as the one extra CP a round.',
    {
      delta: 'Whole CP to add (positive) or remove (negative).',
      ability:
        'With a gain of 1, one of players[].dueCpGains[].ability, or of players[].eventCpGains[].ability once its event happened, which the report credits it to.',
      claim:
        'With a gain of 1 and no ability, one of players[].claimCpGains[].ability once its roll, event or choice gave the CP, which the report credits it to.',
      exempt: `true for a gain of 1 to ${MAX_EXEMPT_CP} the rules exempt from the 1 extra CP a battle round, which leaves that allowance (players[].canGainCp) unspent; guided battles only, never with ability or claim.`,
      ...PLAYER_FIELD,
    },
    // Strict, so a misspelled `exempt` or `playerId` is refused rather than dropped, which would turn an exempt gain into one
    // that spends the round's +1 CP, or credit the sender's own seat.
    commandShape('adjust-cp').strict(),
  ),
  command('use-stratagem', 'Spends CP on a stratagem in its phase; next.stratagems lists those usable now.', {
    key: 'The stratagem key from players[].stratagems[].key.',
    cp: 'What it cost this time, when the board changed its listed cost.',
    ...PLAYER_FIELD,
  }),
  useNewOrders,
  command('request-advance', 'Asks to end the phase when cards score now (next.scoringDue): opens scoring.', PLAYER_FIELD),
  command('score-settlement', 'Records what cards scored at this moment, which also completes the scoring review.', {
    scores:
      'One entry per card that scored: {category: "primary", delta} or {category: "secondary", key, delta, status: "achieved" when the card is completed}.',
    round: "With a pending settlement, its round: the previous turn's points belong to it.",
    ...PLAYER_FIELD,
  }),
  command('acknowledge-scoring', 'Completes the scoring review when nothing scored.', PLAYER_FIELD),
  command('cancel-advance', 'Withdraws request-advance.', PLAYER_FIELD),
  command('advance', 'Ends the current phase; from the end phase, passes the turn.', PLAYER_FIELD),
  command('resolve-tactical-hand', 'End of turn, tactical sides: discards active cards, optionally for 1 CP.', {
    keys: 'Secondary keys to discard.',
    gainCp: 'Take 1 CP for the discard (once a round).',
    ...PLAYER_FIELD,
  }),
  command('set-secondary-status', 'Changes a secondary card’s status: achieved, discarded, returned or active.', {
    key: 'The secondary key.',
    status: 'The new status.',
    ...PLAYER_FIELD,
  }),
  command('score', 'A side’s primary or secondary VP with no card to name, mostly for manual battles.', {
    category: 'primary or secondary.',
    delta: 'Whole VP to add or remove.',
    ...PLAYER_FIELD,
  }),
  command('score-secondary', 'Adds or removes VP on one named secondary outside a scoring moment.', {
    key: 'The secondary key.',
    delta: 'Whole VP to add or remove.',
    ...PLAYER_FIELD,
  }),
  command('correct-player', 'Corrects a total that was recorded wrong, without undoing later commands.', {
    playerId: 'The seat to correct.',
    resource: 'cp, primary or secondary.',
    delta: 'Whole points to add or remove.',
  }),
  command('wound-unit', 'Removes (negative) or restores (positive) whole models from a unit.', {
    unitKey: 'A unit key from players[].units[].key.',
    delta: 'Models to restore (positive) or remove (negative).',
    line: MODEL_LINE,
    ...PLAYER_FIELD,
  }),
  command(
    'damage-unit',
    'Records wounds lost or healed across a unit whose models share one wounds characteristic, or on one of its modelLines.',
    {
      unitKey: 'A unit key from players[].units[].key.',
      delta: 'Wounds healed (positive) or lost (negative).',
      line: MODEL_LINE,
      ...PLAYER_FIELD,
    },
  ),
  command('set-unit', 'Marks a unit destroyed, or brings it back.', {
    unitKey: 'A unit key from players[].units[].key.',
    destroyed: 'Whether the unit is destroyed.',
    ...PLAYER_FIELD,
  }),
  command('add-note', 'Adds a note, such as a rules call, to the battle log. Anyone who can watch the battle reads it.', {
    text: 'The note.',
  }),
  command('pause-clock', 'Pauses the shared battle clock.'),
  command('resume-clock', 'Resumes the shared battle clock.'),
  command('switch-clock', 'Hands the chess clock to a side, such as for a reaction in the other side’s turn, until the phase ends.', {
    side: 'The side index, 0 or 1, from players[].side.',
  }),
  command(
    'end-battle',
    'Ends the battle early by concession, or a practice battle where it stands; a full battle ends itself after the last turn.',
    {
      reason: 'conceded, or finished-early for a practice battle.',
      concededBy: 'The conceding player id; omit it when finishing early.',
    },
  ),
  command('reopen-battle', 'Reopens a finished battle to correct it.'),
  command('undo', 'Takes back the latest standing command. Use it instead of recording the opposite.', {
    target: 'The seq to take back: undoable from get_my_battle.',
  }),
])

/** The kinds this file builds; every other kind is the domain's own shape and passes through `commandSchema`. */
type Assembled = z.output<
  | typeof configureBattle
  | typeof attachSavedRoster
  | typeof setSecondaries
  | typeof dealMissions
  | typeof drawSecondaries
  | typeof useNewOrders
>
type Submitted = z.infer<typeof submitSchema>['command']

/** Every army on the seat's side, with the stratagems its detachments bring, and the core cards the snapshot holds. */
export async function sidePool(view: BattleView, side: number) {
  const armies = await Promise.all(
    view.players
      .filter((player) => player.side === side && player.roster?.built)
      .map(async ({ roster }) => {
        const built = roster!.built!
        const detachments = builtDetachments(built).map((detachment) => detachment.name)
        if (roster!.frozenRules) return { detachments, rules: frozenDetachmentRules(roster!.frozenRules) }
        // Under current IDs as the browser's request reads them, so a saved retired book or Detachment ID plays the same pool.
        const { catalogueId, detachmentIds } = currentBattleDetachmentIds(built)
        const data = await app().battleDetachmentDataFor(catalogueId)
        return { detachments, rules: data && selectedBattleDetachmentData(data, detachments, detachmentIds) }
      }),
  )
  const core = armies.find((army) => army.rules)?.rules?.core ?? []
  return sideStratagems(
    armies.map((army) => ({ detachments: army.detachments, stratagems: army.rules?.stratagems ?? [] })),
    core,
  )
}

/** The set-prep the battle page writes for a side, built from this battle's rules rather than a device's references. */
async function missionCards(
  owner: string,
  token: string,
  submitted: z.output<typeof setSecondaries>,
  rules: LoadedRules,
): Promise<Command> {
  const { screen, state } = await app().service.seatedBattle(token, owner, rules)
  const seat = state.players.find((player) => player.id === (submitted.playerId ?? owner))
  if (!seat) throw new Response('that player is not in this battle', { status: 400 })
  const captain = sideCaptain(state, seat.side)
  // Its sides pick their primaries on the battle page, and it deals no secondaries, so there is nothing to set here.
  const patrol = detachmentPackOf(state.settings, rules)
  if (patrol) throw new Response(`${patrol.name} deals no secondaries; each side picks its primary on the battle page`, { status: 400 })
  // A battle scored by hand takes no primary until its missions are dealt.
  const missionId = missionsOpen(state) ? undefined : screen.missions.find((entry) => entry.side === seat.side)?.mission?.id
  const primary = rules.primaries.find((card) => card.key === missionId)
  const deck = rules.secondaries.map(asSecondary)
  if (isKotcLimit(state.settings.limit) && submitted.mode === 'fixed')
    throw new Response('King of the Colosseum plays tactical secondaries', { status: 400 })
  const fixed = submitted.mode === 'fixed' ? (submitted.fixed ?? []) : []
  const unknown = fixed.find((key) => !deck.some((card) => card.key === key))
  if (unknown) throw new Response(`${unknown} is not a secondary card; use a key from next.secondaryOptions`, { status: 400 })
  // The battle page offers only cards that score fixed, and begin-battle refuses a fixed side without its two.
  const tacticalOnly = fixed.find((key) => !deck.find((card) => card.key === key)!.awards?.some((award) => award.mode === 'fixed'))
  if (tacticalOnly)
    throw new Response(`${tacticalOnly} cannot be taken fixed; use a key from next.secondaryOptions where fixed is true`, { status: 400 })
  if (submitted.mode === 'fixed' && new Set(fixed).size !== FIXED_SECONDARIES)
    throw new Response(`fixed secondaries take ${FIXED_SECONDARIES} different cards`, { status: 400 })
  return {
    kind: 'set-prep',
    playerId: captain.id,
    stratagems: await sidePool(screen.view, seat.side),
    secondaries: fixed.map((key) => deck.find((card) => card.key === key)!),
    secondaryDeck: deck,
    primary: primary ? asSecondary(primary) : null,
    secondaryMode: submitted.mode,
  }
}

/** The one `set-prep` that deals both sides' missions, each playing its secondaries as recorded so far. */
async function dealtMissions(owner: string, token: string, rules: LoadedRules): Promise<Command> {
  const { screen } = await app().service.seatedBattle(token, owner, rules)
  const { setup } = screen.view
  if (!setup?.mayDeal)
    throw new Response(setup?.problem?.message ?? 'this battle has no missions to deal now; read next.setup', { status: 400 })
  const deck = rules.secondaries.map(asSecondary)
  const cards = setup.sides.map(async ({ side, captainId, mission, secondaryMode, fixed }) => {
    const primary = rules.primaries.find((card) => card.key === mission?.id)
    if (!captainId || !primary) throw new Response('each side picks its primary on the battle page', { status: 400 })
    return {
      playerId: captainId,
      stratagems: await sidePool(screen.view, side),
      secondaries: fixed.map((key) => deck.find((card) => card.key === key) ?? { key, name: key }),
      secondaryDeck: deck,
      primary: asSecondary(primary),
      secondaryMode,
    }
  })
  const [own, other] = await Promise.all(cards)
  return { kind: 'set-prep', ...own!, deals: other! }
}

/** The site's command for what an agent sent, filling in what the page would. */
export async function agentBattleCommand(owner: string, token: string, sent: object): Promise<Submitted> {
  const submitted = sent as Assembled
  if (submitted.kind === 'attach-saved-roster') return submitted
  const rules = await app().rulesFor()
  if (submitted.kind === 'set-secondaries') {
    if (!rules) throw new Response('Mission cards are unavailable right now.', { status: 503 })
    return missionCards(owner, token, submitted, rules)
  }
  if (submitted.kind === 'deal-missions') {
    if (!rules) throw new Response('Mission cards are unavailable right now.', { status: 503 })
    return dealtMissions(owner, token, rules)
  }
  if (submitted.kind === 'configure-battle') {
    const { settings } = (await app().service.seatedBattle(token, owner, rules)).state
    // The same follow-on changes the setup page makes: a twist belongs to its pack, and a manual battle has no pack, twist or layout.
    // One scored by hand only until its missions are in is no manual battle, and has none to turn off.
    const byHand = Boolean(settings.manual && !settings.missionsLater)
    const manual = submitted.manual ?? byHand
    const missionPackId = manual
      ? null
      : submitted.missionPackId !== undefined
        ? submitted.missionPackId
        : byHand && rules
          ? (gameReferencesFor(rules).packs[0]?.id ?? null)
          : settings.missionPackId
    const twistId = manual
      ? null
      : submitted.twistId !== undefined
        ? submitted.twistId
        : missionPackId === settings.missionPackId
          ? settings.twistId
          : null
    return commandSchema.parse({
      kind: 'configure-battle',
      limit: submitted.limit !== undefined ? submitted.limit : settings.sizeFromRosters ? null : settings.limit,
      missionPackId,
      terrainLayoutId: manual ? null : settings.terrainLayoutId,
      twistId,
      twistPrimaries: true,
      twistPrimaryId:
        submitted.twistPrimaryId !== undefined
          ? submitted.twistPrimaryId
          : twistId === settings.twistId
            ? (settings.twistPrimaryId ?? null)
            : null,
      teamBattle: settings.teamBattle,
      playerCount: settings.playerCount,
      armyPoints: settings.armyPoints ?? null,
      ...(settings.sharedArmyPoints ? { sharedArmyPoints: true } : {}),
      sizeFromSides: true,
      clockLimitMinutes: settings.clockLimitMinutes ?? null,
      ...(manual ? { manual: true } : {}),
    })
  }
  if (submitted.kind === 'draw-secondaries' || submitted.kind === 'use-new-orders') {
    const { state } = await app().service.seatedBattle(token, owner, rules)
    const seat = state.players.find((player) => player.id === (submitted.playerId ?? owner))
    if (!seat) throw new Response('that player is not in this battle', { status: 400 })
    const captain = sideCaptain(state, seat.side)
    const deck = undrawnSecondaries(captain)
    if (submitted.kind === 'use-new-orders') {
      const replacement = deck[0]
      if (!replacement) throw new Response('There are no secondary cards left to draw.', { status: 400 })
      return commandSchema.parse({ ...submitted, secondary: asSecondary(replacement) })
    }
    const owed = Math.max(1, Math.min(secondaryDrawTarget(captain) - captain.secondariesDrawnThisTurn.length, deck.length))
    // Without keys the service deals the cards at random under the battle lock; these only say how many.
    const cards = submitted.keys
      ? submitted.keys.map((key) => deck.find((card) => card.key === key) ?? { key, name: key })
      : deck.slice(0, owed)
    if (!cards.length) throw new Response('there are no secondary cards left to draw', { status: 400 })
    return {
      kind: 'draw-secondaries',
      secondaries: cards.map(asSecondary),
      ...(submitted.keys ? { selected: true as const } : {}),
      ...(submitted.playerId ? { playerId: submitted.playerId } : {}),
    }
  }
  return commandSchema.parse(sent)
}

const names = (view: BattleView) => new Map(view.players.map((player) => [player.id, player.name]))

/** A setup step in the order the battle page and the rules set the table. */
function setupSteps(
  view: BattleView,
  state: BattleState,
  screen: { missions: { side: number; mission: { id: string; name: string } | null }[] },
) {
  const named = names(view)
  const sides = [...new Set(view.players.map((player) => player.side))].toSorted((left, right) => left - right)
  const captains = sides.map((side) => sideCaptain(state, side))
  const open = missionsOpen(state)
  const manual = view.settings.manual === true && !open
  // A duel of faction-only armies has no units to place, so its battlefield and Defender are optional and it skips Reserves and Deploy.
  const rosterless = rosterlessDuel(state)
  const step = (name: string, done: boolean, send: string, extra: Record<string, unknown> = {}) => ({ step: name, done, send, ...extra })
  const cardsReady = (captain: (typeof captains)[number]) => {
    if (open) return captain.secondaryMode !== 'fixed' || captain.secondaries.length === FIXED_SECONDARIES
    const missionId = screen.missions.find((entry) => entry.side === captain.side)?.mission?.id
    if (!missionId) return true
    if (captain.primaryCard?.key !== missionId || !captain.secondaryDeck?.length) return false
    return captain.secondaryMode !== 'fixed' || captain.secondaries.length === FIXED_SECONDARIES
  }
  return [
    step(
      'Format',
      (view.settings.limit !== null || Boolean(view.settings.sizeFromRosters)) && (manual || Boolean(view.settings.missionPackId)),
      'configure-battle with limit and missionPackId (or manual: true)',
      { limit: view.settings.limit, missionPackId: view.settings.missionPackId, manual },
    ),
    step(
      'Armies',
      view.players.every((player) => player.roster),
      'attach-saved-roster for each seat, then set-painted if battle ready',
      {
        waitingFor: view.players.filter((player) => !player.roster).map(({ id, name, automated }) => ({ id, name, automated })),
      },
    ),
    step(
      'Warlord',
      view.players.every((player) => player.warlordChoices.length <= 1 || player.warlord),
      'set-side-warlord for an allied side',
    ),
    ...(manual
      ? []
      : [
          step(
            'Mission',
            view.players.every((player) => player.dispositionChoices.length <= 1 || player.disposition),
            'set-side-disposition for each side with several dispositions',
            {
              missions: screen.missions.map(({ side, mission }) => ({ side, mission: mission && { id: mission.id, name: mission.name } })),
            },
          ),
          step(
            'Battlefield',
            rosterless || Boolean(view.deploymentId),
            `${rosterless ? 'optional without lists: ' : ''}set-battlefield with one of battlefields`,
            { deploymentId: view.deploymentId },
          ),
          step(
            'Defender',
            rosterless || Boolean(view.attackerId),
            `${rosterless ? 'optional without lists: ' : ''}set-attacker after the roll-off`,
            {
              attacker: view.attackerId && named.get(view.attackerId),
            },
          ),
          step(
            'Secondaries',
            view.players.every((player) => player.roster) && captains.every(cardsReady),
            'set-secondaries for each side',
            {
              sides: captains.map((captain) => ({
                side: captain.side,
                playerId: captain.id,
                mode: captain.secondaryMode,
                ready: cardsReady(captain),
              })),
            },
          ),
          ...(rosterless
            ? []
            : [
                step(
                  'Reserves',
                  true,
                  'optional: pick-unit-grant for a unit a rule picks, then set-unit-formation for units not starting on the battlefield',
                ),
                step('Deploy', true, 'nothing to record: place the units at the table, defender first'),
              ]),
        ]),
    step('First turn', Boolean(view.firstPlayerId), 'set-first-turn after the roll-off', {
      first: view.firstPlayerId && named.get(view.firstPlayerId),
    }),
  ]
}

/** What the battlefield step offers: the layouts printed for this matchup, on a deployment the missions allow. */
function battlefields(view: BattleView, rules: LoadedRules, missions: { mission: { deploymentIds: string[] } | null }[]) {
  const kotc = isKotcLimit(view.settings.limit)
  const dispositions = [...new Set(view.players.map((player) => player.side))].flatMap(
    (side) => view.players.find((player) => player.side === side)?.disposition ?? [],
  )
  const matchups = new Set(battlefieldMatchupIds({ kotc, missionPackId: view.settings.missionPackId }, dispositions))
  const allowed = missions.flatMap(({ mission }) => mission?.deploymentIds ?? [])
  return rules.terrainLayouts.flatMap((terrain) => {
    const deployment = rules.deployments.find((candidate) => candidate.id === terrain.deploymentId)
    if (!deployment || !terrain.geometry || !matchups.has(terrain.matchupId)) return []
    if (!kotc && allowed.length && !allowed.includes(deployment.id)) return []
    return [{ patternId: deployment.id, deployment: deployment.name, terrainLayoutId: terrain.id, terrain: terrain.name }]
  })
}

/** The battlefields and secondary cards the setup steps choose from. */
function setupOptions(view: BattleView, rules: LoadedRules, missions: Parameters<typeof battlefields>[2]) {
  return {
    battlefields: battlefields(view, rules, missions),
    secondaryOptions: rules.secondaries.map((card) => ({
      key: card.key,
      name: card.name,
      fixed: card.awards.some((award) => award.mode === 'fixed'),
    })),
  }
}

/** The steps settled once a battle begins, which one scored by hand until its missions are in no longer asks. */
const BEGUN_STEPS: ReadonlySet<string> = new Set(['Reserves', 'Deploy', 'First turn'])

/** Each probe's refusal, so the agent reads what the domain accepts now rather than guessing. */
function probes(state: BattleState, by: string, commands: Command[]) {
  return commands.map((probe) => ({ kind: probe.kind, refusal: validate(state, by, probe) }))
}

/**
 * What the battle expects next, read from the fold and `validate`, the same authority
 * that accepts or refuses each command; nothing here is stored.
 */
export function battleNext(
  owner: string,
  screen: { view: BattleView; missions: { side: number; mission: { id: string; name: string; deploymentIds: string[] } | null }[] },
  state: BattleState,
  rules: LoadedRules | null,
) {
  const { view } = screen
  const named = names(view)
  if (state.status === 'finished') return { stage: 'finished' as const, result: view.result, undoable: view.undoable }
  if (state.status === 'setup') {
    const firstPlayerId = state.firstPlayerId ?? owner
    const missions = view.setup?.scoring === 'dealt' ? 'dealt' : 'later'
    const begin: Command = {
      kind: 'begin-battle',
      firstPlayerId,
      ...(state.attackerId ? { attackerId: state.attackerId } : {}),
      missions,
    }
    const refusal =
      [
        validate(state, owner, begin),
        rules && setupReferenceError(state, rules, missions)?.message,
        !state.firstPlayerId && 'record who takes the first turn with set-first-turn',
      ].find((reason): reason is string => typeof reason === 'string') ?? null
    const ready = view.players.every((player) => player.roster)
    return {
      stage: 'setup' as const,
      steps: setupSteps(view, state, screen),
      ...(ready && rules && !view.settings.manual ? setupOptions(view, rules, screen.missions) : {}),
      begin: { send: begin, refusal, scoring: missions === 'dealt' ? 'dealt' : 'by-hand' },
    }
  }
  // What a battle scored by hand still waits for before it deals missions, answered with the same commands as in setup.
  const setup = missionsOpen(state)
    ? {
        steps: setupSteps(view, state, screen).filter(({ step }) => !BEGUN_STEPS.has(step)),
        problem: view.setup?.problem?.message ?? null,
        mayDeal: view.setup?.mayDeal ?? false,
        ...(rules ? setupOptions(view, rules, view.setup?.sides ?? []) : {}),
      }
    : null
  const active = state.activePlayerId ? sideCaptain(state, state.players.find((player) => player.id === state.activePlayerId)!.side) : null
  const playerId = active?.id
  const settlement = state.pendingSettlement
  const scoringPlayer = settlement && state.players.find((player) => player.id === settlement.playerId)
  const owed =
    active && sideOwes(state, active) === 'cards'
      ? undrawnSecondaries(active).slice(0, secondaryDrawTarget(active) - active.secondariesDrawnThisTurn.length)
      : []
  const commands = probes(
    state,
    owner,
    [
      settlement ? ({ kind: 'settle-opponent-turn' } as const) : null,
      owed.length ? ({ kind: 'draw-secondaries', secondaries: owed.map(asSecondary), playerId } as const) : null,
      { kind: 'acknowledge-draw', playerId } as const,
      { kind: 'request-advance', playerId } as const,
      { kind: 'acknowledge-scoring', playerId } as const,
      { kind: 'advance', playerId } as const,
    ].filter((probe): probe is NonNullable<typeof probe> => probe !== null),
  )
  return {
    stage: 'playing' as const,
    scoring: state.settings.manual ? ('by-hand' as const) : ('dealt' as const),
    ...(setup ? { setup } : {}),
    round: state.round,
    phase: state.phase,
    activePlayer: active && {
      id: active.id,
      name: named.get(active.id),
      you: view.players.some((player) => player.isViewer && player.side === active.side),
    },
    settlement: settlement && {
      playerId: settlement.playerId,
      name: named.get(settlement.playerId),
      round: settlement.round,
      scoringDue: scoringPlayer
        ? scoringDueFromTheirTurn(state, scoringPlayer, settlement.round).map(({ key, name, category }) => ({ key, name, category }))
        : [],
    },
    scoringDue: active ? scoringDue(state, active).map(({ key, name, category }) => ({ key, name, category })) : [],
    allowed: commands.filter((probe) => !probe.refusal).map((probe) => probe.kind),
    advanceRefusal: commands.find((probe) => probe.kind === 'advance')?.refusal ?? null,
    stratagems: view.players
      .filter((player) => player.stratagems.length)
      .map((player) => ({
        playerId: player.id,
        name: player.name,
        usable: player.stratagems
          .filter((stratagem) => !stratagem.refusal)
          .map(({ key, name, cp, detachment }) => ({ key, name, cp, ...(detachment ? { detachment } : {}) })),
      })),
    newOrders: view.players
      .filter((player) => player.newOrders && !player.newOrders.refusal)
      .map((player) => ({ playerId: player.id, name: player.name, cp: player.newOrders!.cp })),
    undoable: view.undoable,
  }
}

const BATTLE_HELP =
  'next says what the battle expects: in setup, each step in table order with done and the command that answers it, the battlefields and secondary cards on offer, and begin with the command to send, its refusal until begin-battle would be accepted, and whether it would start dealt or by-hand; in play, whether scoring is dealt or by-hand, setup with what a battle scored by hand still waits for and mayDeal once deal-missions can deal its missions, the round, phase, active player, a pending settlement of the previous turn, cards scoring now, the turn commands allowed now and why advance is refused, stratagems usable now per side, the sides that can use New Orders now, and the undoable seq.'

const REPORT_PAGE = 200

export const REPORT_PAGING = `oldest first and ${REPORT_PAGE} entries a page: each entry's seq, round, phase, the player id that recorded it (by) and a sentence saying what happened. Pass nextAfter as after for the next page.`

export const reportAfter = z.number().int().min(0).optional().describe('nextAfter from the previous page.')

/** One page of a battle report after the seq a previous page ended on. */
export function reportPage(report: readonly { seq: number; round: number; phase: string; by: string; text: string }[], after = 0) {
  const entries = report.filter((entry) => entry.seq > after)
  const page = entries.slice(0, REPORT_PAGE)
  return {
    entries: page.map(({ seq, round, phase, by, text }) => ({ seq, round, phase, by, text })),
    nextAfter: entries.length > REPORT_PAGE ? page.at(-1)!.seq : null,
  }
}

export function registerBattleTools(server: AgentTools, userId: string | null) {
  const owner = () => signedInPlayer(userId)

  server.registerTool(
    'list_my_opponents',
    {
      title: 'List who I can play',
      description:
        'Lists the friends the signed-in player can seat in create_battle, by id. Everyone at the table needs an account: someone without one signs up and becomes a friend first. To play a game alone, create_battle takes bothSides instead. Requires mcp:read.',
      inputSchema: {},
      annotations: READ_ONLY_TOOL,
    },
    () =>
      resultOf(async () => ({
        opponents: (await app().service.socialService.opponents(owner())).map(({ id, name }) => ({ id, name })),
      })),
  )
  server.registerTool(
    'create_battle',
    {
      title: 'Create a battle',
      description:
        "Creates a battle in setup and returns its token. With nobody named it starts a draft with only you at the table, reusing your untouched draft with the same mission pack, and returns joinUrl: anyone with an account who opens it joins the open place, and the draft becomes a battle once every place is filled and every army chosen. opponentId seats one opponent from list_my_opponents for a duel; opponentIds seats one or two, and allyId seats a friend on your side, for a 2v1 or doubles. bothSides: true starts a duel you play alone instead: you hold both places and choose both armies from your own rosters, and it stays out of your record and the leaderboard. limit is the battle size in points (1000, 2000, 3000, or 600 for King of the Colosseum); omit it to take the size from the rosters, as a draft always does. missionPackId is a mission pack id from list_reference. casual: true plays it outside a tournament both players are entered in. manual: true tracks by hand without mission cards, stratagems or CP automation. groupToken counts it for a group both players are in, and fixture names that group's league fixture. Then set it up with submit_battle_action, following get_my_battle's next. Requires mcp:write.",
      inputSchema: createBattleSchema.safeExtend({
        bothSides: z.boolean().optional().describe('Play every side yourself, choosing every army from your own rosters.'),
      }),
      annotations: WRITE,
    },
    (data) =>
      resultOf(async () => {
        if (data.bothSides) {
          if (data.opponentId || data.opponentIds || data.allyId || data.groupToken || data.limit || data.manual)
            throw new Response('a battle played alone names nobody and takes its size from the lists', { status: 400 })
          const { token } = await startDraftBattle(owner(), data.missionPackId)
          await app().service.playBothSides(token, owner())
          return { token, url: `/battles/${encodeURIComponent(token)}` }
        }
        if (!data.opponentId && !data.opponentIds && !data.allyId && !data.groupToken) {
          // A draft's size follows its lists and its tracking is answered in setup, so nothing here would be kept.
          if (data.limit || data.manual)
            throw new Response('a battle started alone takes its size from the lists; choose manual tracking in setup', { status: 400 })
          const { token } = await startDraftBattle(owner(), data.missionPackId)
          const { invite } = await shareBattleLink(owner(), token)
          return { token, draft: true, url: `/battles/${encodeURIComponent(token)}`, joinUrl: battleInvitePath(invite) }
        }
        const { token } = await productActions.createBattle(owner(), data)
        return { token, url: `/battles/${encodeURIComponent(token)}` }
      }),
  )
  server.registerTool(
    'get_my_battle',
    {
      title: 'Read one of my battles',
      description: `Returns the signed-in player's seated view of a battle (battle) and what it expects next (next). ${BATTLE_HELP} Each alert on the player's own roster carries its ruleSummary, naming its VS Data record where Praetorium can tell which one it is, or null where VS Data has none. Requires mcp:read.`,
      inputSchema: tokenSchema.shape,
      annotations: READ_ONLY_TOOL,
    },
    ({ token }) =>
      resultOf(async () => {
        const instance = app()
        const rules = await instance.rulesFor()
        const { screen, state } = await instance.service.seatedBattle(token, owner(), rules)
        // A finished battle's timeline repeats its whole report unpaged; get_my_battle_report pages it.
        const { timeline: _timeline, ...battle } = await withReminderSummaries(screen)
        return { battle, next: battleNext(owner(), screen, state, rules) }
      }),
  )
  server.registerTool(
    'submit_battle_action',
    {
      title: 'Record a battle action',
      description:
        "Appends one command to a battle's log, only when expectedSeq equals the battle's current seq from get_my_battle. The answer's result.outcome is appended, stale (someone recorded first: read the battle again) or refused with the reason. Any seated player may record for any seat with playerId, as at a shared table. Each command kind says when it is used; follow get_my_battle's next for the order. screen holds the battle after the command, with the same alert summaries as get_my_battle. Requires mcp:write.",
      inputSchema: { token: submitSchema.shape.token, expectedSeq: submitSchema.shape.expectedSeq, command: agentCommandSchema },
      annotations: WRITE,
    },
    ({ token, expectedSeq, command: submitted }) =>
      resultOf(async () => {
        const answer = await submitBattleCommand(owner(), {
          token,
          expectedSeq,
          command: await agentBattleCommand(owner(), token, submitted),
        })
        return { ...answer, screen: await withReminderSummaries(answer.screen) }
      }),
  )
  server.registerTool(
    'get_my_battle_report',
    {
      title: 'Read my battle report',
      description: `Returns a battle's log as its report reads it, ${REPORT_PAGING} Totals and the result are in get_my_battle. Requires mcp:read.`,
      inputSchema: { token: tokenSchema.shape.token, after: reportAfter },
      annotations: READ_ONLY_TOOL,
    },
    ({ token, after }) =>
      resultOf(async () => {
        const instance = app()
        return reportPage(await instance.service.report(token, owner(), await instance.rulesFor()), after)
      }),
  )
  server.registerTool(
    'delete_battle',
    {
      title: 'Delete my battle',
      description:
        'Permanently deletes a battle the signed-in player created, for every player in it, with its result. Only the creator can. Confirm with the player first. Requires mcp:write.',
      inputSchema: tokenSchema.shape,
      annotations: WRITE,
    },
    ({ token }) =>
      resultOf(async () => {
        await productActions.deleteBattle(owner(), { token })
        return { deleted: token }
      }),
  )
}
