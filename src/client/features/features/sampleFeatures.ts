/**
 * The made-up army, battles and results the features page draws each feature from, as `sampleTournament` is for the
 * sample tournament.
 *
 * In memory only: nothing here is fetched, stored or sent. Names are faction, datasheet and wargear names the app already
 * publishes; every number (points, scores, odds, grades) is invented, and the page marks each demo as a sample. Times are
 * fixed, so the server and the browser draw the same page.
 */
import type { BattleSettings } from '../../../core/battle'
import type { ReportEntry } from '../../../core/battleReport'
import type { CombatResult } from '../../../core/combat'
import { estimateKey, type OptionEstimate } from '../../../core/combatLoadouts'
import type { StandingFaction } from '../../../core/standings'
import type { LinkedChangeGroup } from '../../../contracts/catalogueChanges'
import type { RuleSummary } from '../../../contracts/rules'
import type { RosterReview } from '../../../contracts/rosterAssessment'
import type { TerrainGeometry } from '../../../contracts/terrain'
import type { Battle } from '../battles/battle'
import type { ScoreboardBattle, ScoreboardSide } from '../battle/Scoreboard'
import type { ReminderRow } from '../battle/ReminderList'
import type { RosterSummaryFaction } from '../rosters/RosterSummary'
import type { WinningList } from '../rosters/WinningListsPage'

const MINUTE = 60 * 1_000
const DAY = 24 * 60 * MINUTE
/** When the sample's latest game ended: a fixed moment, so every reader's page and the server's agree. */
const LATELY = Date.UTC(2026, 10, 28, 18, 0)

// The icon route serves each faction's mark as a cached image, so the samples wear the real marks without reading the
// faction index.
const faction = (slug: string, displayName: string) => ({ slug, displayName, icon: `/api/faction-icons/${slug}` })
const FACTIONS = {
  csm: faction('chaos-space-marines', 'Chaos Space Marines'),
  necrons: faction('necrons', 'Necrons'),
  orks: faction('orks', 'Orks'),
  tyranids: faction('tyranids', 'Tyranids'),
} satisfies Record<string, StandingFaction>

/** The one army the list demos follow. */
export const ARMY = { name: 'Iron warband', faction: FACTIONS.csm, detachment: 'Veterans of the Long War' }

type SampleUnit = { name: string; points: number; models?: number; wargear: [string, number][]; enhancement?: string }
const unit = ({ name, points, models, wargear, enhancement }: SampleUnit) => ({
  entryId: `sample-${name.toLowerCase().replaceAll(' ', '-')}`,
  name,
  points,
  modelCount: models,
  wargear: wargear.map(([piece, count]) => ({ name: piece, count })),
  attachment: null,
  enhancements: enhancement ? [enhancement] : [],
  upgrades: [],
})

const LORD = unit({
  name: 'Chaos Lord',
  points: 120,
  wargear: [
    ['Plasma pistol', 1],
    ['Accursed weapon', 1],
  ],
  enhancement: 'Talisman of Burning Blood',
})
const LEGIONARIES = unit({
  name: 'Legionaries',
  points: 180,
  models: 10,
  wargear: [
    ['Boltgun', 8],
    ['Plasma gun', 1],
    ['Heavy melee weapon', 1],
    ['Bolt pistol', 10],
    ['Close combat weapon', 10],
  ],
})
const CULTISTS = unit({
  name: 'Cultist Mob',
  points: 65,
  models: 10,
  wargear: [
    ['Autogun', 9],
    ['Heavy stubber', 1],
    ['Close combat weapon', 10],
  ],
})
const TERMINATORS = unit({
  name: 'Chaos Terminator Squad',
  points: 205,
  models: 5,
  wargear: [
    ['Combi-bolter', 4],
    ['Reaper autocannon', 1],
    ['Accursed weapon', 5],
  ],
})
const HAVOCS = unit({
  name: 'Havocs',
  points: 140,
  models: 5,
  wargear: [
    ['Lascannon', 4],
    ['Bolt pistol', 5],
    ['Close combat weapon', 5],
  ],
})
const PREDATOR = unit({
  name: 'Chaos Predator Destructor',
  points: 185,
  wargear: [
    ['Predator autocannon', 1],
    ['Lascannon', 2],
    ['Armoured tracks', 1],
  ],
})
const RHINO = unit({
  name: 'Chaos Rhino',
  points: 95,
  wargear: [
    ['Combi-bolter', 1],
    ['Armoured tracks', 1],
  ],
})

type BuiltCard = { unit: ReturnType<typeof unit>; warlord?: boolean; joined?: { label: string; name: string }[] }

/**
 * The army's shelves as the builder draws them by default: attached units together under their bodyguard's role, the
 * leader indented under it, and who rides in what on both cards.
 */
export const SHELVES: { title: string; blocks: { bodyguard: BuiltCard; joined: BuiltCard[] }[] }[] = [
  {
    title: 'Battleline',
    blocks: [
      { bodyguard: { unit: LEGIONARIES }, joined: [{ unit: LORD, warlord: true, joined: [{ label: 'Leader', name: '' }] }] },
      { bodyguard: { unit: CULTISTS, joined: [{ label: 'Embarked in', name: RHINO.name }] }, joined: [] },
    ],
  },
  {
    title: 'Infantry',
    blocks: [
      { bodyguard: { unit: TERMINATORS }, joined: [] },
      { bodyguard: { unit: HAVOCS }, joined: [] },
    ],
  },
  { title: 'Vehicles', blocks: [{ bodyguard: { unit: PREDATOR }, joined: [] }] },
  {
    title: 'Dedicated transports',
    blocks: [{ bodyguard: { unit: RHINO, joined: [{ label: 'Embarked', name: CULTISTS.name }] }, joined: [] }],
  },
]

export const shelfPoints = (blocks: (typeof SHELVES)[number]['blocks']) =>
  blocks.reduce((total, block) => total + [block.bodyguard, ...block.joined].reduce((sum, card) => sum + card.unit.points, 0), 0)

export const ARMY_POINTS = SHELVES.reduce((total, shelf) => total + shelfPoints(shelf.blocks), 0)

/**
 * A made-up spread of outcomes peaking near `mean`, `size` outcomes long. Each weight is rounded, because `Math.exp` may
 * differ in its last digit between the server and the browser, and the page must draw the same bars on both.
 */
function spread(mean: number, size: number): number[] {
  const curve = (value: number) => Math.exp(-((value - mean) ** 2) / (2 * Math.max(1, mean / 2)))
  const weights = Array.from({ length: size }, (_, value) => Math.round(curve(value) * 10_000) / 10_000)
  const total = weights.reduce((sum, weight) => sum + weight, 0)
  return weights.map((weight) => weight / total)
}

/** Against a squad of five, so none to five models slain. */
const result = (meanKills: number, meanDamage: number, wipe: number): CombatResult => ({
  kills: spread(meanKills, 6),
  damage: spread(meanDamage, 16),
  meanKills,
  meanDamage,
  wipe,
})

/** Terminators against a squad of Intercessors, as the simulator reports it. */
export const COMBAT = {
  attacker: TERMINATORS.name,
  defender: 'Intercessor Squad',
  ranged: result(1.4, 2.9, 0.04),
  melee: result(3.1, 6.4, 0.31),
  combined: result(3.9, 7.8, 0.47),
}

const value = (name: string, text: string) => ({ name, value: text })
/** A ranged weapon's line, its characteristics in the order the reference prints them. */
const ranged = (id: string, name: string, line: Record<'Range' | 'A' | 'BS' | 'S' | 'AP' | 'D', string>) => ({
  id: `sample-${id}`,
  name,
  type: 'Ranged Weapons',
  values: Object.entries(line).map(([characteristic, text]) => value(characteristic, text)),
})

/** A unit's statline and two weapons, names and numbers only, as the reference prints them. */
export const DATASHEET = {
  name: TERMINATORS.name,
  keywords: 'Infantry, Terminator, Chaos',
  profile: {
    id: 'sample-terminator',
    name: 'Chaos Terminator',
    type: 'Unit',
    values: [value('M', '5"'), value('T', '5'), value('SV', '2+'), value('W', '3'), value('LD', '6+'), value('OC', '1')],
  },
  weapons: [
    { ...ranged('combi-bolter', 'Combi-bolter', { Range: '24"', A: '2', BS: '3+', S: '4', AP: '0', D: '1' }), count: 4 },
    {
      id: 'sample-accursed-weapon',
      name: 'Accursed weapon',
      type: 'Melee Weapons',
      count: 5,
      values: [value('Range', 'Melee'), value('A', '4'), value('WS', '3+'), value('S', '5'), value('AP', '-2'), value('D', '1')],
    },
  ],
}

/** The optimizer's options for one Terminator's weapon, the reaper autocannon marked best. */
export const LOADOUT_CHOICE = 'terminator-weapon'
export const LOADOUT_OPTIONS = [
  {
    id: 'combi-bolter',
    name: 'Combi-bolter',
    taken: false,
    weapon: ranged('combi-bolter', 'Combi-bolter', { Range: '24"', A: '2', BS: '3+', S: '4', AP: '0', D: '1' }),
  },
  {
    id: 'combi-weapon',
    name: 'Combi-weapon',
    taken: false,
    weapon: ranged('combi-weapon', 'Combi-weapon', { Range: '24"', A: '1', BS: '4+', S: '4', AP: '0', D: '1' }),
  },
  {
    id: 'reaper-autocannon',
    name: 'Reaper autocannon',
    taken: true,
    weapon: ranged('reaper-autocannon', 'Reaper autocannon', { Range: '36"', A: '4', BS: '3+', S: '7', AP: '-1', D: '1' }),
  },
]
const shooting = (outcome: CombatResult, best = false): OptionEstimate => ({
  step: 0,
  phases: { ranged: best ? { result: outcome, best, bestBy: 'wipe' } : { result: outcome, best } },
})
export const LOADOUT_ESTIMATES = new Map<string, OptionEstimate>([
  [estimateKey(LOADOUT_CHOICE, 'combi-bolter'), shooting(result(1.1, 2.2, 0.02))],
  [estimateKey(LOADOUT_CHOICE, 'combi-weapon'), shooting(result(1.6, 3.4, 0.06))],
  [estimateKey(LOADOUT_CHOICE, 'reaper-autocannon'), shooting(result(2.3, 4.9, 0.12), true)],
])

/** A grade as the built-in assessment writes it, its words written for the sample. */
export const REVIEW: RosterReview = {
  overall: 74,
  plan: 'Holds the middle with Legionaries and Terminators while Havocs and the Predator shoot from home.',
  improvement: 'Few fast units: add a second scoring unit that can reach far objectives late in the game.',
  categories: {
    control: {
      score: 78,
      insight: 'Enough bodies to hold two objectives.',
      evidence: 'roster',
      measures: [{ label: 'Objective holders', score: 78, detail: 'Two durable units for the middle.', evidence: 'roster' }],
    },
    mobility: {
      score: 52,
      insight: 'One transport and nothing fast.',
      evidence: 'roster',
      measures: [{ label: 'Reach', score: 52, detail: 'Far objectives are slow to take.', evidence: 'roster' }],
    },
    damage: {
      score: 81,
      insight: 'Strong shooting into vehicles.',
      evidence: 'simulation',
      measures: [{ label: 'Anti-tank', score: 81, detail: 'Havocs and the Predator cover it.', evidence: 'simulation' }],
    },
    durability: {
      score: 76,
      insight: 'Terminators soak a turn of fire.',
      evidence: 'simulation',
      measures: [{ label: 'Toughness', score: 76, detail: 'Two-up saves where it counts.', evidence: 'simulation' }],
    },
    resilience: {
      score: 68,
      insight: 'The plan survives losing one unit.',
      evidence: 'roster',
      measures: [{ label: 'Redundancy', score: 68, detail: 'Two units can do each job.', evidence: 'roster' }],
    },
  },
}

const winningList = (
  fields: Pick<WinningList, 'id' | 'name' | 'catalogueId' | 'detachmentIds' | 'unitCount' | 'points' | 'placing' | 'record'> & {
    event: Pick<WinningList['event'], 'name' | 'date' | 'players'>
  },
): WinningList => ({
  ...fields,
  disposition: null,
  limit: 2_000,
  datasheets: [],
  fielded: [],
  reportedPoints: fields.points,
  problem: null,
  event: { ...fields.event, url: null, rounds: 5, source: '40kstats' },
})

/** Two tournament placings, each with the faction its card is drawn in. */
export const WINNING_LISTS: { list: WinningList; faction: RosterSummaryFaction }[] = [
  {
    list: winningList({
      id: 'sample-winning-1',
      name: 'Iron warband',
      catalogueId: 'sample-csm',
      detachmentIds: ['sample-csm-detachment'],
      unitCount: 11,
      points: 1_985,
      placing: 1,
      record: '5–0',
      event: { name: 'Autumn Open', date: '2026-11-21', players: 48 },
    }),
    faction: { ...FACTIONS.csm, detachments: [{ id: 'sample-csm-detachment', name: ARMY.detachment }] },
  },
  {
    list: winningList({
      id: 'sample-winning-2',
      name: 'Tomb world vanguard',
      catalogueId: 'sample-necrons',
      detachmentIds: ['sample-necrons-detachment'],
      unitCount: 9,
      points: 1_995,
      placing: 2,
      record: '4–1',
      event: { name: 'Winter Throne GT', date: '2026-11-14', players: 96 },
    }),
    faction: { ...FACTIONS.necrons, detachments: [{ id: 'sample-necrons-detachment', name: 'Awakened Dynasty' }] },
  },
]

/** One data update's changes to the army's points. */
export const UPDATE_GROUPS: LinkedChangeGroup[] = [
  {
    factions: [{ catalogueId: 'sample-csm', faction: FACTIONS.csm.displayName, slug: FACTIONS.csm.slug }],
    changes: [
      {
        kind: 'datasheet-points',
        id: 'sample-terminators',
        name: TERMINATORS.name,
        rows: [{ models: '5', condition: null, from: '205', to: '190' }],
        link: null,
      },
      {
        kind: 'datasheet-points',
        id: 'sample-havocs',
        name: HAVOCS.name,
        rows: [{ models: '5', condition: null, from: '140', to: '150' }],
        link: null,
      },
      {
        kind: 'enhancement-points',
        detachmentId: 'sample-csm-detachment',
        detachment: ARMY.detachment,
        name: 'Talisman of Burning Blood',
        upgrade: false,
        from: '20',
        to: '25',
        link: null,
      },
    ],
  },
]

/** The army's shelf in the collection: what is owned, built and painted of each datasheet. */
export const COLLECTION = [
  { name: LEGIONARIES.name, owned: 20, built: 20, painted: 12 },
  { name: TERMINATORS.name, owned: 5, built: 5, painted: 5 },
  { name: HAVOCS.name, owned: 5, built: 3, painted: 0 },
]

/** The alerts the army's abilities raise at the start of its command phase: names and units only, no rules text. */
/**
 * The army rule due as the shooting phase starts, with a summary in the app's own words, as a VS Data summary reads: never
 * the official text. Only a rule whose effect is known for certain is summarised, since the sample must not misstate one.
 */
export const REMINDERS: (Omit<ReminderRow, 'rule'> & { summary: RuleSummary })[] = [
  {
    key: 'sample-dark-pacts',
    ability: 'Dark Pacts',
    units: `${LEGIONARIES.name}, ${TERMINATORS.name}, ${HAVOCS.name}`,
    summary: {
      blocks: [
        {
          paragraph: [
            { text: 'When one of these units is picked to shoot, it can make a pact: its attacks gain ' },
            { text: 'Lethal Hits', bold: true },
            { text: ' or ' },
            { text: 'Sustained Hits 1', bold: true },
            { text: '. Once it has shot, it takes a Leadership test and suffers D3 mortal wounds if it fails.' },
          ],
        },
      ],
      questions: [],
    },
  },
]

/** The people the battle demos seat. */
const PLAYERS = {
  you: { id: 'sample-you', name: 'You' },
  aurelia: { id: 'sample-aurelia', name: 'Aurelia' },
  brutus: { id: 'sample-brutus', name: 'Brutus' },
  cassia: { id: 'sample-cassia', name: 'Cassia' },
  decimus: { id: 'sample-decimus', name: 'Decimus' },
}
export const VIEWER = PLAYERS.you.id
type Player = (typeof PLAYERS)[keyof typeof PLAYERS]

/** A live duel in its third round, as the tracker's scoreboard reads it. */
export const TRACKER: { battle: ScoreboardBattle; sides: ScoreboardSide[] } = {
  battle: {
    status: 'playing',
    round: 3,
    rounds: 5,
    phase: 'shooting',
    result: null,
    firstPlayerId: PLAYERS.aurelia.id,
    activePlayerId: PLAYERS.decimus.id,
    players: [
      { id: PLAYERS.decimus.id, name: PLAYERS.decimus.name, side: 0, isActive: true },
      { id: PLAYERS.aurelia.id, name: PLAYERS.aurelia.name, side: 1, isActive: false },
    ],
  },
  sides: [
    { index: 0, total: 41, cp: 3, isActive: true, armies: [seatOf(PLAYERS.decimus)], rounds: roundsOf() },
    { index: 1, total: 33, cp: 2, isActive: false, armies: [seatOf(PLAYERS.aurelia)], rounds: roundsOf() },
  ],
}

/** A sample seat: nobody's account, so the strip names it without a profile to open. */
function seatOf(player: Player) {
  return { playerId: player.id, playerName: player.name, playerImage: null, automated: true }
}

function roundsOf() {
  return Array.from({ length: 5 }, (_, at) => ({ round: at + 1 }))
}

/** A battle's record, oldest first, as the log reads back. */
const START = LATELY - 2 * 60 * MINUTE
const line = (
  seq: number,
  round: number,
  phase: ReportEntry['phase'],
  by: Player,
  text: string,
  commandKind: ReportEntry['commandKind'],
) => ({
  seq,
  at: START + seq * 4 * MINUTE,
  round,
  phase,
  by: by.id,
  commandKind,
  text,
})
export const REPORT: ReportEntry[] = [
  line(1, 1, 'command', PLAYERS.aurelia, 'Aurelia gained 1 CP', 'adjust-cp'),
  line(2, 1, 'end', PLAYERS.aurelia, 'Aurelia scored 5 VP for Take and Hold', 'score'),
  line(3, 1, 'command', PLAYERS.you, 'You gained 1 CP', 'adjust-cp'),
  line(4, 1, 'fight', PLAYERS.you, 'You spent 1 CP', 'adjust-cp'),
  line(5, 2, 'command', PLAYERS.you, 'You scored 8 VP for Take and Hold', 'score'),
  line(6, 2, 'end', PLAYERS.you, 'You scored 5 VP for Assassination', 'score-secondary'),
]
export const REPORT_PLAYERS = [
  { ...PLAYERS.you, side: 0 },
  { ...PLAYERS.aurelia, side: 1 },
]

/** The player's last five results, newest first. */
export const FORM = ['won', 'won', 'lost', 'drawn', 'won'] as const

const settings = (limit: number, playerCount: BattleSettings['playerCount']): BattleSettings => ({
  limit,
  missionPackId: null,
  terrainLayoutId: null,
  twistId: null,
  teamBattle: playerCount > 2,
  playerCount,
})

type Seat = { player: Player; army: string; faction: StandingFaction; detachment: string; side: number; score: number }

/** A battle as the battle feed hands one over. */
function battle(fields: {
  token: string
  status: Battle['status']
  round: number
  limit: number
  battlefield: string
  seats: Seat[]
  at: number
}): Battle {
  const { seats } = fields
  return {
    token: fields.token,
    createdAt: fields.at - 3 * 60 * MINUTE,
    status: fields.status,
    round: fields.round,
    phase: 'shooting',
    players: seats.map((seat) => seat.player.name),
    playerDetails: seats.map(({ player }) => ({ ...player, image: null, colour: null, automated: false })),
    playerIds: seats.map((seat) => seat.player.id),
    sides: seats.map((seat) => seat.side),
    armies: seats.map((seat) => seat.army),
    factions: seats.map((seat) => seat.faction),
    detachments: seats.map((seat) => [seat.detachment]),
    firstPlayerId: seats[0]!.player.id,
    primaries: seats.map((seat) => seat.score),
    secondaries: seats.map(() => 0),
    scores: seats.map((seat) => seat.score),
    mission: null,
    missions: seats.map(() => null),
    dispositions: seats.map(() => null),
    dispositionNames: seats.map(() => null),
    battlefield: fields.battlefield,
    deploymentId: null,
    settings: settings(fields.limit, seats.length === 2 ? 2 : seats.length === 3 ? 3 : 4),
    organised: false,
    result: fields.status === 'finished' ? { reason: 'completed', concededBy: null } : null,
    lastActivity: fields.at,
    serverSeq: 0,
  }
}

const IRON = { army: ARMY.name, faction: FACTIONS.csm, detachment: ARMY.detachment }
const TOMB = { army: 'Tomb world vanguard', faction: FACTIONS.necrons, detachment: 'Awakened Dynasty' }
const SWARM = { army: 'Swarm of the deep', faction: FACTIONS.tyranids, detachment: 'Invasion Fleet' }
const STOMPA = { army: 'Big red stompa', faction: FACTIONS.orks, detachment: 'War Horde' }

/** One game of each shape: a finished duel, a 2v1 under way and a 2v2 still setting up. */
export const BATTLES: Battle[] = [
  battle({
    token: 'sample-1v1',
    status: 'finished',
    round: 5,
    limit: 2_000,
    battlefield: 'Search and Destroy',
    at: LATELY,
    seats: [
      { player: PLAYERS.you, ...IRON, side: 0, score: 77 },
      { player: PLAYERS.aurelia, ...TOMB, side: 1, score: 64 },
    ],
  }),
  battle({
    token: 'sample-2v1',
    status: 'playing',
    round: 3,
    limit: 1_000,
    battlefield: 'Hammer and Anvil',
    at: LATELY - 2 * DAY,
    seats: [
      { player: PLAYERS.you, ...IRON, side: 0, score: 41 },
      { player: PLAYERS.cassia, ...SWARM, side: 0, score: 0 },
      { player: PLAYERS.brutus, ...STOMPA, side: 1, score: 33 },
    ],
  }),
  battle({
    token: 'sample-2v2',
    status: 'setup',
    round: 0,
    limit: 1_000,
    battlefield: 'Crucible of Battle',
    at: LATELY - 3 * DAY,
    seats: [
      { player: PLAYERS.you, ...IRON, side: 0, score: 0 },
      { player: PLAYERS.brutus, ...STOMPA, side: 0, score: 0 },
      { player: PLAYERS.aurelia, ...TOMB, side: 1, score: 0 },
      { player: PLAYERS.cassia, ...SWARM, side: 1, score: 0 },
    ],
  }),
]

/**
 * A square duel board drawn for the sample: two deployment zones, three objectives and four ruins. Not a published
 * layout, which the reference reads from its own download.
 */
const square = (x: number, y: number, width: number, height: number) => [
  { x, y },
  { x: x + width, y },
  { x: x + width, y: y + height },
  { x, y: y + height },
]
const ruin = (id: string, x: number, y: number): TerrainGeometry['areas'][number] => ({
  id,
  name: 'Ruin',
  points: square(x, y, 6, 4),
  markers: [],
  objective: null,
  group: null,
  measurements: [],
  parts: [
    {
      id: `${id}-wall`,
      name: 'Wall',
      material: 'ruin',
      roof: null,
      walls: [
        {
          id: `${id}-w`,
          points: [
            { x, y },
            { x: x + 6, y },
            { x: x + 6, y: y + 4 },
          ],
          thickness: 0.5,
        },
      ],
    },
  ],
})
export const KOTC_BOARD = {
  layout: {
    name: 'Sample duel battlefield',
    pieces: [],
    geometry: { board: { width: 30, height: 30 }, areas: [ruin('r1', 5, 9), ruin('r2', 19, 9), ruin('r3', 5, 17), ruin('r4', 19, 17)] },
  },
  deployment: {
    zones: [
      { player: 'attacker', name: 'Attacker', points: square(0, 0, 30, 6) },
      { player: 'defender', name: 'Defender', points: square(0, 24, 30, 6) },
    ],
    objectives: [
      { x: 15, y: 15 },
      { x: 6, y: 15 },
      { x: 24, y: 15 },
    ],
  },
}
