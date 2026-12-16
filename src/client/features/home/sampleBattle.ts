/**
 * The showcase's battles, folded from a made-up command log by the same fold a real battle reads, so the tracker, its
 * turn controls and cards, and a table setting up all show what the app would draw for that game. In memory only, like
 * the rest of the sample: nothing is fetched, stored or sent, and every time is fixed so the server and browser agree.
 */
import { reduceBattle, type Command, type LoggedCommand, type Stratagem } from '../../../core/battle'
import type { BattleClock } from '../../../core/battleClock'
import { battleReport } from '../../../core/battleReport'
import { battleView } from '../../../core/battleView'
import { sides } from '../../sides'
import { ARMY, PLAYERS, type Player } from './sampleFeatures'

const MINUTE = 60 * 1_000
/** When the sample duel began: a fixed moment, as every time in the sample is. */
const BEGAN = Date.UTC(2026, 10, 28, 14, 0)

const log = (entries: [Player, Command][]): LoggedCommand[] =>
  entries.map(([by, command], at) => ({ seq: at + 1, by: by.id, at: BEGAN + at * MINUTE, command }))

const card = (name: string) => ({ key: `sample-${name.toLowerCase().replaceAll(' ', '-')}`, name })

/** Stratagems by their published names and timings, a core set and the army's Detachment's own. */
const stratagem = (name: string, cp: number, timing: Pick<Stratagem, 'phases' | 'turn'>, detachment?: string): Stratagem => ({
  ...card(name),
  cp,
  limit: 'phase',
  ...timing,
  ...(detachment ? { detachment } : {}),
})
const CORE = [
  stratagem('Command Re-roll', 1, { turn: 'either' }),
  stratagem('Grenade', 1, { phases: ['shooting'], turn: 'your-turn' }),
  stratagem('Fire Overwatch', 1, { phases: ['movement', 'charge'], turn: 'opponent-turn' }),
  stratagem('Go to Ground', 1, { phases: ['shooting'], turn: 'opponent-turn' }),
  stratagem('Smokescreen', 1, { phases: ['shooting'], turn: 'opponent-turn' }),
  stratagem('Tank Shock', 1, { phases: ['charge'], turn: 'your-turn' }),
  stratagem('Heroic Intervention', 2, { phases: ['charge'], turn: 'opponent-turn' }),
  stratagem('Counter-offensive', 2, { phases: ['fight'], turn: 'either' }),
]
export const CORE_KEYS: ReadonlySet<string> = new Set(CORE.map((entry) => entry.key))
const DETACHMENT = [
  stratagem('Let the Galaxy Burn', 1, { phases: ['shooting'], turn: 'your-turn' }, ARMY.detachment),
  stratagem('Contemptuous Disregard', 1, { phases: ['shooting', 'fight'], turn: 'either' }, ARMY.detachment),
  stratagem('Endless Ire', 2, { turn: 'either' }, ARMY.detachment),
  stratagem('Black Crusade', 1, { phases: ['movement'], turn: 'your-turn' }, ARMY.detachment),
  stratagem('Bringers of Despair', 1, { phases: ['fight'], turn: 'either' }, ARMY.detachment),
]

const PRIMARY = card('Take and Hold')
const ASSASSINATION = card('Assassination')
const BRING_IT_DOWN = card('Bring It Down')

const prep = (stratagems: Stratagem[]) => ({
  stratagems,
  secondaries: [ASSASSINATION, BRING_IT_DOWN],
  primary: PRIMARY,
  secondaryMode: 'fixed' as const,
})

const DECIMUS = PLAYERS.decimus
const AURELIA = PLAYERS.aurelia
const advance = (count: number, by: Player): [Player, Command][] => Array.from({ length: count }, () => [by, { kind: 'advance' }])

/** A duel in its third round, Decimus's Iron warband shooting, as the tracker shows the game to its player. */
const DUEL_LOG = log([
  [DECIMUS, { kind: 'configure-battle', limit: 2_000, missionPackId: null, terrainLayoutId: null, twistId: null, clockLimitMinutes: null }],
  [DECIMUS, { kind: 'attach-roster', roster: { name: ARMY.name, text: ARMY.name }, prep: prep([...DETACHMENT, ...CORE]) }],
  [AURELIA, { kind: 'attach-roster', roster: { name: 'Tomb world vanguard', text: 'Tomb world vanguard' }, prep: prep(CORE) }],
  [AURELIA, { kind: 'begin-battle', firstPlayerId: AURELIA.id }],
  ...advance(6, AURELIA),
  [DECIMUS, { kind: 'score-secondary', key: BRING_IT_DOWN.key, delta: 4 }],
  ...advance(6, DECIMUS),
  [AURELIA, { kind: 'score', category: 'primary', delta: 10 }],
  [AURELIA, { kind: 'adjust-cp', delta: -2 }],
  ...advance(6, AURELIA),
  [DECIMUS, { kind: 'score', category: 'primary', delta: 12 }],
  [DECIMUS, { kind: 'score-secondary', key: ASSASSINATION.key, delta: 5 }],
  [DECIMUS, { kind: 'adjust-cp', delta: -2 }],
  ...advance(6, DECIMUS),
  [AURELIA, { kind: 'score', category: 'primary', delta: 15 }],
  [AURELIA, { kind: 'score-secondary', key: BRING_IT_DOWN.key, delta: 4 }],
  [AURELIA, { kind: 'score-secondary', key: ASSASSINATION.key, delta: 4 }],
  [AURELIA, { kind: 'adjust-cp', delta: -2 }],
  ...advance(6, AURELIA),
  [DECIMUS, { kind: 'score', category: 'primary', delta: 20 }],
  ...advance(2, DECIMUS),
  [DECIMUS, { kind: 'use-stratagem', key: DETACHMENT[0]!.key }],
])
const DUEL_PLAYERS = [
  { ...DECIMUS, automated: true },
  { ...AURELIA, automated: true },
]
const duelState = reduceBattle(
  DUEL_PLAYERS.map((player) => player.id),
  DUEL_LOG,
  [0, 1],
  DUEL_PLAYERS.map((player) => player.id),
)
export const DUEL = battleView({ token: 'sample-tracker' }, DUEL_PLAYERS, duelState, DECIMUS.id)
export const DUEL_SIDES = sides(DUEL)
/** The game's record so far, as its log reads under the scoreboard. */
export const DUEL_REPORT = battleReport(DUEL_PLAYERS, DUEL_LOG, undefined, [0, 1])
export const DUEL_READERS = DUEL_PLAYERS.map((player, side) => ({ ...player, side }))

/** A paused clock, so the rail shows the phase's time without one ticking on the page. */
export const DUEL_CLOCK: BattleClock = {
  spans: [{ side: 0, round: 3, phase: 'shooting', ms: 7 * MINUTE }],
  running: null,
  paused: true,
  holder: 0,
  limitMs: null,
}

/** A two-against-two table still setting up: three lists in, and one place still open for a friend to join by the link. */
const TABLE_PLAYERS = [PLAYERS.you, PLAYERS.brutus, PLAYERS.aurelia]
const TABLE_SIDES = [0, 0, 1]
const army = (by: Player, name: string): [Player, Command] => [by, { kind: 'attach-roster', roster: { name, text: name } }]
const TABLE_LOG = log([
  [
    PLAYERS.you,
    {
      kind: 'configure-battle',
      limit: 2_000,
      missionPackId: null,
      terrainLayoutId: null,
      twistId: null,
      clockLimitMinutes: null,
      teamBattle: true,
      playerCount: 4,
      places: [2, 2],
    },
  ],
  army(PLAYERS.you, ARMY.name),
  army(PLAYERS.brutus, 'Big red stompa'),
  army(PLAYERS.aurelia, 'Tomb world vanguard'),
])
const tableState = reduceBattle(
  TABLE_PLAYERS.map((player) => player.id),
  TABLE_LOG,
  TABLE_SIDES,
)
export const TABLE = battleView({ token: 'sample-table' }, TABLE_PLAYERS, tableState, PLAYERS.you.id)
export const TABLE_ARMIES = sides(TABLE)
/** Each side's places nobody has taken yet. */
export const TABLE_OPEN: [number, number] = [0, 1]
