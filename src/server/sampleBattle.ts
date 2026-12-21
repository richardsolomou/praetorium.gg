import { asSecondary, secondaryDrawTarget, undrawnSecondaries, type Command, type LoggedCommand } from '../core/battle'
import { activeTacticalSecondaries } from '../core/battleSecondaries'
import type { BattleView } from '../core/battleView'
import { localBattleState } from '../core/offlineBattle'
import { rosterUseError } from '../core/rosterLegality'
import { rosterSnapshot } from '../core/rosterSnapshot'
import { SAMPLE_BATTLE_TOKEN, SAMPLE_SEATS } from '../contracts/battles'
import { terrainMatchupIds } from '../contracts/terrainReference'
import { gameReferencesFor } from '../shared/gameReferences'
import { calculateRosterPrice } from '../shared/pricing'
import type { LoadedRules } from '../shared/rules'
import { unitBattleDetailsIn } from '../shared/unitBattleDetails'
import { appendWithRules, workspaceReport, workspaceScreen } from '../shared/workspaceBattle'
import { app } from './app'
import { sidePool } from './battleTools'
import { isPracticeSeat, mayQuickStartPractice } from '../core/newBattle'
import { captureBattleCommand } from './battleTelemetry'
import { captureMutation } from './mutationTelemetry'

/** VS Data picks of a unit's models and no wargear changes, keyed `<faction>.<unit>.<model>`. */
function vsModels(faction: string) {
  return (unit: string, models: Record<string, number>) => ({
    models: Object.fromEntries(Object.entries(models).map(([model, count]) => [`${faction}.${unit}.${model}`, count])),
    options: {},
  })
}
const sm = vsModels('space-marines')
const nid = vsModels('tyranids')

/**
 * The two sample armies, named by IDs only: the catalogue the server loads prices and describes them, so no rules text or
 * catalogue copy lives here. Each pick carries its VS Data models beside the legacy entry ID, so it builds from VS Data
 * whether or not the loaded catalogue still has its tree.
 */
const SAMPLE_ARMIES = [
  {
    id: 'sample-space-marines',
    name: 'Space Marines',
    catalogueId: 'e0af-67df-9d63-8fb7',
    detachmentIds: ['ec44-c977-f09b-3f28'],
    disposition: 'priority-assets',
    limit: 1000,
    picks: [
      {
        entryId: '91e3-a419-8c58-98f5',
        toggles: { 'a89c-b01e-ffab-8ebb': 1 },
        vs: { models: { 'space-marines.captain.captain': 1 }, options: {}, warlord: 'space-marines.captain.captain' },
      },
      { entryId: '9770-3a56-619e-f390', attachedTo: 3, vs: sm('lieutenant', { lieutenant: 1 }) },
      { entryId: 'cd69-af58-774-d387', attachedTo: 4, vs: sm('ancient', { ancient: 1 }) },
      { entryId: '85b1-eb9a-17a6-e5be', vs: sm('intercessor-squad', { intercessor: 4, 'intercessor-sergeant': 1 }) },
      {
        entryId: 'c432-5254-8a25-6c8a',
        vs: sm('assault-intercessor-squad', { 'assault-intercessor': 4, 'assault-intercessor-sergeant': 1 }),
      },
      { entryId: '4c8-e877-566b-a1ee', vs: sm('hellblaster-squad', { hellblaster: 4, 'hellblaster-sergeant': 1 }) },
      { entryId: 'fcb6-80ca-22a-4771', vs: sm('redemptor-dreadnought', { 'redemptor-dreadnought': 1 }) },
      { entryId: 'efc9-2aff-c5b-6790', vs: sm('rhino', { rhino: 1 }) },
      { entryId: '13d8-1933-472c-80ed', vs: sm('terminator-squad', { terminator: 4, 'terminator-sergeant': 1 }) },
    ],
  },
  {
    id: 'sample-tyranids',
    name: 'Tyranids',
    catalogueId: 'b984-7317-81cc-20f',
    detachmentIds: ['4cd9-313f-cd9b-c85a'],
    disposition: 'take-and-hold',
    limit: 1000,
    picks: [
      {
        entryId: 'd160-2a74-7d96-5e9f',
        toggles: { 'a2d3-5a18-5a14-26ac': 1 },
        vs: { models: { 'tyranids.hive-tyrant.hive-tyrant': 1 }, options: {}, warlord: 'tyranids.hive-tyrant.hive-tyrant' },
      },
      { entryId: '16f9-9c76-2e0e-dc49', vs: nid('termagants', { termagant: 10 }) },
      { entryId: '16f9-9c76-2e0e-dc49', vs: nid('termagants', { termagant: 10 }) },
      { entryId: '210a-cb5f-b323-6cbb', vs: nid('hormagaunts', { hormagaunt: 10 }) },
      { entryId: 'b2fd-5fa7-ea48-c851', vs: nid('genestealers', { genestealer: 5 }) },
      { entryId: '53a9-7a08-b3dd-1547', vs: nid('exocrine', { exocrine: 1 }) },
      { entryId: 'fe7f-7bff-cc64-ef7', vs: nid('zoanthropes', { neurothrope: 1, zoanthrope: 2 }) },
      { entryId: 'b25f-20ce-a25a-1642', vs: nid('venomthropes', { venomthrope: 3 }) },
      { entryId: 'bb17-5e67-f80d-1479', vs: nid('psychophage', { psychophage: 1 }) },
      { entryId: 'b6ef-5582-5c2c-c917', vs: nid('biovores', { biovore: 1 }) },
      { entryId: '2022-800a-5f81-59c3', vs: nid('barbgaunts', { barbgaunt: 5 }) },
    ],
  },
] as const

const [VISITOR, OPPONENT] = SAMPLE_SEATS

/** The visitor plays the Space Marines and, as in a practice battle, answers for the Tyranids too. */
const SAMPLE = {
  battle: { id: SAMPLE_BATTLE_TOKEN, token: SAMPLE_BATTLE_TOKEN, createdAt: Date.UTC(2026, 0, 1, 18) },
  players: [
    { id: VISITOR, name: 'Space Marines', side: 0, automated: false },
    { id: OPPONENT, name: 'Tyranids', side: 1, automated: true },
  ],
}
type Log = LoggedCommand[]

/** How far apart the sample's commands are recorded, so its clock and timeline read like a game at a table. */
const COMMAND_GAP_MS = 47_000

/** A fixed sequence from `seed`, so a command replays to the same card draw every time it is sent. */
function seededIndex(seed: number) {
  let value = seed
  return (limit: number) => {
    value = (value * 1_103_515_245 + 12_345) % 2_147_483_648
    return value % limit
  }
}

async function fieldedArmy(army: (typeof SAMPLE_ARMIES)[number]) {
  const [catalogue, rules] = await Promise.all([app().catalogueFor(army.catalogueId), app().rulesFor(army.catalogueId)])
  if (!catalogue) throw new Error(`${army.name} has no catalogue`)
  const saved = { ...army, detachmentIds: [...army.detachmentIds], waivedRules: [], picks: army.picks.map((pick) => ({ ...pick })) }
  const priced = calculateRosterPrice(
    {
      catalogueId: army.catalogueId,
      detachmentIds: saved.detachmentIds,
      disposition: army.disposition,
      limit: army.limit,
      units: saved.picks,
    },
    catalogue,
    rules,
  )
  if (!priced) throw new Error(`${army.name} could not be priced`)
  // A catalogue update can drop a pick or raise its cost: the sample then fails to build instead of fielding a list no
  // battle would accept.
  const problem = rosterUseError(priced, saved)
  if (problem) throw new Error(`${army.name} can't be fielded: ${problem}`)
  return rosterSnapshot(
    saved,
    priced,
    unitBattleDetailsIn(
      catalogue,
      army.catalogueId,
      saved.picks.map((pick) => pick.entryId),
    ),
  )
}

type SetupScreen = { view: BattleView; missions: { side: number; mission: { id: string; deploymentIds: string[] } | null }[] }

/**
 * Fields both sample armies and sets up a guided battle the way the setup page does, then begins it. `apply` appends one
 * command and answers the screen after it.
 */
export async function sampleSetup(me: string, opponent: string, apply: (command: Command) => Promise<SetupScreen>, rules: LoadedRules) {
  const [mine, theirs] = await Promise.all(SAMPLE_ARMIES.map(fieldedArmy))
  await apply({ kind: 'attach-roster', playerId: me, roster: mine!, prep: null, painted: true })
  let screen = await apply({ kind: 'attach-roster', playerId: opponent, roster: theirs!, prep: null, painted: true })

  // The first printed layout for this matchup on a deployment the missions allow.
  const matchups = new Set(terrainMatchupIds(SAMPLE_ARMIES.map((army) => army.disposition)))
  const allowed = new Set(screen.missions.flatMap(({ mission }) => mission?.deploymentIds ?? []))
  const terrain = rules.terrainLayouts.find(
    (layout) =>
      layout.geometry && layout.deploymentId && matchups.has(layout.matchupId) && (!allowed.size || allowed.has(layout.deploymentId)),
  )
  if (terrain?.deploymentId) screen = await apply({ kind: 'set-battlefield', patternId: terrain.deploymentId, terrainLayoutId: terrain.id })

  // Tactical mission cards for both sides, as the setup's mission step writes them.
  for (const [side, playerId] of [
    [0, me],
    [1, opponent],
  ] as const) {
    const missionId = screen.missions.find((entry) => entry.side === side)?.mission?.id
    const primary = rules.primaries.find((card) => card.key === missionId)
    screen = await apply({
      kind: 'set-prep',
      playerId,
      stratagems: await sidePool(screen.view, side),
      secondaries: [],
      secondaryDeck: rules.secondaries.map(asSecondary),
      primary: primary ? asSecondary(primary) : null,
      secondaryMode: 'tactical',
    })
  }
  return apply({ kind: 'begin-battle', firstPlayerId: me })
}

/** What a player at the table would do next, in order of preference, or nothing once the visitor's second turn is ready. */
function openingCandidates(log: Log, scoredTurns: Set<string>): Command[] {
  const state = localBattleState(SAMPLE.players, log)
  const active = state.players.find((player) => player.id === state.activePlayerId)
  if (!active) return []
  if (state.round >= 2 && active.id === VISITOR && state.phase === 'command' && state.drawAcknowledged && !state.pendingSettlement)
    return []
  // A card that asks for a choice of objective or unit would open the sample on that question, so the opening draws others.
  const owed = secondaryDrawTarget(active) - active.secondariesDrawnThisTurn.length
  const undrawn = undrawnSecondaries(active)
  const plain = [...undrawn.filter((card) => !card.selection), ...undrawn.filter((card) => card.selection)]
  const scoring = activeTacticalSecondaries(active)[0]
  const scores = state.phase === 'end' && state.advanceRequested && scoring && !scoredTurns.has(`${state.round}:${active.id}`)
  return [
    ...(owed > 0
      ? [{ kind: 'draw-secondaries' as const, secondaries: plain.slice(0, owed), selected: true as const, playerId: active.id }]
      : []),
    { kind: 'acknowledge-draw', playerId: active.id },
    { kind: 'settle-opponent-turn' },
    ...(scores
      ? [
          {
            kind: 'score-secondary' as const,
            key: scoring.key,
            delta: scoring.awards?.find((award) => award.vp > 0)?.vp ?? 2,
            playerId: active.id,
          },
        ]
      : []),
    { kind: 'acknowledge-scoring', playerId: active.id },
    { kind: 'request-advance', playerId: active.id },
    { kind: 'advance', playerId: active.id },
  ]
}

/** `command` appended to `log` under the rules a stored battle is held to, or why they refuse it. */
function appended(log: Log, command: Command, rules: LoadedRules, at: number): { log: Log } | { refusal: string } {
  try {
    const result = appendWithRules({ players: SAMPLE.players, log }, VISITOR, command, rules, at, seededIndex(log.length + 1))
    if (result.refused) return { refusal: result.refused.message }
    return { log: result.log }
  } catch (error) {
    return { refusal: error instanceof Error ? error.message : String(error) }
  }
}

/** The battle set up and played to the start of the visitor's second turn, with a few points scored on the way. */
async function sampleOpening(): Promise<Log> {
  const rules = await app().rulesFor()
  if (!rules) throw new Error('No rules are loaded')
  let log: Log = []
  const apply = async (command: Command) => {
    const next = appended(log, command, rules, SAMPLE.battle.createdAt + log.length * COMMAND_GAP_MS)
    if ('refusal' in next) throw new Error(`The sample battle refused ${command.kind}: ${next.refusal}`)
    log = next.log
    return workspaceScreen({ ...SAMPLE, log }, VISITOR, rules)
  }
  await apply({
    kind: 'configure-battle',
    limit: 1000,
    missionPackId: gameReferencesFor(rules).packs[0]?.id ?? null,
    terrainLayoutId: null,
    twistId: null,
    teamBattle: false,
    playerCount: 2,
    sizeFromSides: true,
    clockLimitMinutes: null,
  })
  await sampleSetup(VISITOR, OPPONENT, apply, rules)

  const scoredTurns = new Set<string>()
  // Bounded, so rules that stop the opening short fail it rather than spin.
  for (let step = 0; step < 200; step++) {
    const candidates = openingCandidates(log, scoredTurns)
    if (!candidates.length) return log
    const at = SAMPLE.battle.createdAt + log.length * COMMAND_GAP_MS
    const next = candidates.map((command) => ({ command, result: appended(log, command, rules, at) })).find(({ result }) => 'log' in result)
    if (!next || !('log' in next.result)) break
    if (next.command.kind === 'score-secondary') {
      const state = localBattleState(SAMPLE.players, log)
      scoredTurns.add(`${state.round}:${state.activePlayerId}`)
    }
    log = next.result.log
  }
  const state = localBattleState(SAMPLE.players, log)
  throw new Error(`The sample battle's opening stopped in round ${state.round}, ${state.phase} phase`)
}

/** The opening built from the catalogue the server loads now, built again when a refresh replaces it. */
let opening: { generation: object; log: Promise<Log> } | null = null

function currentOpening() {
  const generation = app().catalogueGeneration
  if (opening?.generation === generation) return opening.log
  const log = sampleOpening().catch((error: unknown) => {
    if (opening?.log === log) opening = null
    throw error
  })
  opening = { generation, log }
  return log
}

/**
 * The sample battle after the visitor's commands, which the browser keeps and sends back whole: the server stores
 * nothing. They replay onto the same opening with draws seeded by their place in the log, so they always fold the same
 * way. A command the rules refuse ends the replay there and says why.
 */
export async function sampleBattle(commands: readonly Command[]) {
  const [rules, start] = await Promise.all([app().rulesFor(), currentOpening()])
  if (!rules) throw new Error('No rules are loaded')
  let log = start
  let refusal: string | null = null
  for (const command of commands) {
    // The sample fields its own armies: a list sent in its place would be one nobody built, and costly to fold.
    if (command.kind === 'attach-roster' || command.kind === 'detach-roster') {
      refusal = 'The sample battle’s armies are already set. Start a battle of your own to field your lists.'
      break
    }
    const next = appended(log, command, rules, (log.at(-1)?.at ?? SAMPLE.battle.createdAt) + COMMAND_GAP_MS)
    if ('refusal' in next) {
      refusal = next.refusal
      break
    }
    log = next.log
  }
  const screen = workspaceScreen({ ...SAMPLE, log }, VISITOR, rules)
  // The log's times are made up, so a running clock counts from now rather than from the last of them.
  const running = screen.clock.running && { ...screen.clock.running, since: Date.now() }
  return {
    screen: { ...screen, clock: { ...screen.clock, running } },
    report: workspaceReport({ ...SAMPLE, log }, rules),
    refusal,
  }
}

/**
 * Skips setup on the caller's own fresh draft: seats a practice opponent as playing both sides does, fields both sample
 * armies, picks the battlefield and mission cards, and begins round 1. Each command is an ordinary append, checked
 * against the sequence it was worked out from, so a second tap, or a change from another device meanwhile, stops it.
 */
export async function quickStartPractice(token: string, userId: string) {
  const { service } = app()
  const rules = await app().rulesFor()
  if (!rules) throw new Error('No rules are loaded')
  const seated = async () => {
    const screen = await service.screen(token, userId, rules)
    if (screen.kind !== 'battle') throw new Response('you are not in this battle', { status: 403 })
    return screen
  }
  const refused = () => new Response('only a new draft nobody else has joined, with no army chosen yet, can skip setup', { status: 409 })
  const first = (await seated()).view
  if (!mayQuickStartPractice(first)) throw refused()
  // Seats only the one place checked above: a 409 is a tap seating it at the same moment, or a place added since, which
  // stays open for a person. Once the practice opponent sits there, as after a quick start that failed partway, the
  // appends' sequence check below stops a second tap instead.
  if (first.players.length === 1)
    await service.playBothSides(token, userId, 1).catch((error: unknown) => {
      throw error instanceof Response && error.status === 409 ? refused() : error
    })
  let screen = await seated()
  // Checked again on the screen the appends start from: another device may have chosen an army or added a place, or
  // someone joined through the link, since the check above, and that setup is theirs to keep.
  const opponent = screen.view.players.find((player) => !player.isViewer)
  if (!mayQuickStartPractice(screen.view) || !opponent || !isPracticeSeat(opponent) || screen.view.players.length !== 2) throw refused()
  let battleId = ''
  await sampleSetup(
    userId,
    opponent.id,
    async (command) => {
      const startedAt = performance.now()
      // Never rebased: a roster attach would otherwise land over another tap's setup and the two would interleave.
      const answer = await service.submit(token, userId, screen.view.seq, command, rules, undefined, false)
      battleId = answer.battleId
      await captureBattleCommand(userId, answer.battleId, command, answer, performance.now() - startedAt, 'direct')
      // A stale answer is another tap or device that got there first; a refusal is the rules', and says why.
      if (answer.result.outcome === 'stale') throw refused()
      if (answer.result.outcome === 'refused') throw new Response(answer.result.reason, { status: 409 })
      screen = answer.screen
      return screen
    },
    rules,
  )
  captureMutation(userId, 'battle_quick_started', { battle_id: battleId })
  return null
}
