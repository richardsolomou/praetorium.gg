/**
 * PROTOTYPE, throwaway: hard-coded sample data for the /prototype/features page.
 *
 * In memory only: nothing here is fetched, stored or sent. Names are datasheet and faction names the app already
 * publishes; every number (points, scores, odds, grades) is made up for the demo, and the page labels it a sample.
 * A production page would take its numbers from the bundled catalogue or label them as made up, as `/tournaments/sample` does.
 */
import type { CombatResult } from '../../../core/combat'
import type { Standing } from '../../../core/standings'
import type { ReportEntry } from '../../../core/battleReport'
import type { OptionEstimate } from '../../../core/combatLoadouts'
import { estimateKey } from '../../../core/combatLoadouts'
import type { LinkedChangeGroup } from '../../../contracts/catalogueChanges'
import type { RosterReview } from '../../../contracts/rosterAssessment'
import type { TerrainGeometry } from '../../../contracts/terrain'
import type { Battle } from '../battles/battle'
import type { ListMember } from '../rosters/builder/RosterListRow'

const DAY = 24 * 60 * 60 * 1_000
const now = () => Math.floor(Date.now() / 60_000) * 60_000

export const FACTIONS = {
  csm: { slug: 'chaos-space-marines', displayName: 'Chaos Space Marines', icon: null },
  necrons: { slug: 'necrons', displayName: 'Necrons', icon: null },
  orks: { slug: 'orks', displayName: 'Orks', icon: null },
  tyranids: { slug: 'tyranids', displayName: 'Tyranids', icon: null },
  ultramarines: { slug: 'ultramarines', displayName: 'Ultramarines', icon: null },
} as const

/** The one army the guided story follows, and the builder shows. */
export const ARMY = { name: 'Iron warband', faction: FACTIONS.csm, detachment: 'Veterans of the Long War', points: 1_985, limit: 2_000 }

/** The builder's list rows: one attached unit, a transport ride and a warlord. */
export const ROSTER_ROWS: { members: ListMember[]; points: number; ridesIn?: string }[] = [
  {
    members: [
      { index: 0, name: 'Chaos Lord', models: 1, warlord: true, specials: ['Talisman of Burning Blood'] },
      { index: 1, name: 'Legionaries', models: 10, specials: [] },
    ],
    points: 270,
  },
  { members: [{ index: 2, name: 'Chaos Terminator Squad', models: 5, specials: [] }], points: 180 },
  { members: [{ index: 3, name: 'Chaos Rhino', models: 1, specials: [] }], points: 80 },
  { members: [{ index: 4, name: 'Cultist Mob', models: 10, specials: [] }], points: 50, ridesIn: 'Chaos Rhino' },
  { members: [{ index: 5, name: 'Chaos Predator Destructor', models: 1, specials: [] }], points: 135 },
  { members: [{ index: 6, name: 'Havocs', models: 5, specials: [] }], points: 125 },
]

/** A made-up probability distribution peaking near `mean`, `size` outcomes long. */
function spread(mean: number, size: number): number[] {
  const weights = Array.from({ length: size }, (_, value) => Math.exp(-((value - mean) ** 2) / (2 * Math.max(1, mean / 2))))
  const total = weights.reduce((sum, weight) => sum + weight, 0)
  return weights.map((weight) => weight / total)
}

const result = (meanKills: number, meanDamage: number, wipe: number, models = 5): CombatResult => ({
  kills: spread(meanKills, models + 1),
  damage: spread(meanDamage, 16),
  meanKills,
  meanDamage,
  wipe,
})

/** Terminators against a squad of Intercessors, as the simulator reports it. */
export const COMBAT = {
  attacker: 'Chaos Terminator Squad',
  defender: 'Intercessor Squad',
  ranged: result(1.4, 2.9, 0.04),
  melee: result(3.1, 6.4, 0.31),
  combined: result(3.9, 7.8, 0.47),
}

/** The optimizer's three options for one weapon choice, the best marked. */
export const LOADOUT_CHOICE = 'terminator-weapon'
export const LOADOUT_OPTIONS = [
  { id: 'combi-bolter', name: 'Combi-bolter' },
  { id: 'combi-weapon', name: 'Combi-weapon' },
  { id: 'reaper-autocannon', name: 'Reaper autocannon' },
]
export const LOADOUT_ESTIMATES = new Map<string, OptionEstimate>([
  [estimateKey(LOADOUT_CHOICE, 'combi-bolter'), { step: 0, phases: { ranged: { result: result(1.1, 2.2, 0.02), best: false } } }],
  [estimateKey(LOADOUT_CHOICE, 'combi-weapon'), { step: 0, phases: { ranged: { result: result(1.6, 3.4, 0.06), best: false } } }],
  [
    estimateKey(LOADOUT_CHOICE, 'reaper-autocannon'),
    { step: 0, phases: { ranged: { result: result(2.3, 4.9, 0.12), best: true, bestBy: 'wipe' } } },
  ] as [string, OptionEstimate],
])

/** A unit's statline and two weapons, names and numbers only, as the reference prints them. */
const value = (name: string, text: string) => ({ name, value: text })
export const DATASHEET = {
  name: 'Chaos Terminator Squad',
  keywords: ['Infantry', 'Terminator', 'Chaos'],
  profile: {
    id: 'sample-unit',
    name: 'Chaos Terminator',
    type: 'Unit',
    values: [value('M', '5"'), value('T', '5'), value('SV', '2+'), value('W', '3'), value('LD', '6+'), value('OC', '1')],
  },
  weapons: [
    {
      id: 'sample-combi',
      name: 'Combi-bolter',
      type: 'Ranged Weapons',
      count: 4,
      values: [value('Range', '24"'), value('A', '2'), value('BS', '3+'), value('S', '4'), value('AP', '0'), value('D', '1'), value('Keywords', 'Rapid Fire 2')],
    },
    {
      id: 'sample-claw',
      name: 'Lightning claws',
      type: 'Melee Weapons',
      count: 5,
      values: [value('Range', 'Melee'), value('A', '4'), value('WS', '3+'), value('S', '5'), value('AP', '-2'), value('D', '1'), value('Keywords', 'Twin-linked')],
    },
  ],
}

/** A grade as the built-in assessment writes it; the insights are written for the demo, not taken from a real review. */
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
      insight: 'Plan survives losing one unit.',
      evidence: 'roster',
      measures: [{ label: 'Redundancy', score: 68, detail: 'Two units can do each job.', evidence: 'roster' }],
    },
  },
}

/** Tournament placings, shaped as the discover tab reads them. */
export const WINNING_LISTS = [
  {
    id: 'sample-winning-1',
    name: 'Iron warband',
    catalogueId: 'sample-csm',
    detachmentIds: [],
    disposition: null,
    limit: 2_000,
    unitCount: 11,
    datasheets: [],
    fielded: [],
    points: 1_985,
    reportedPoints: 1_985,
    problem: null,
    placing: 1,
    record: '5–0',
    event: { name: 'Autumn Open', url: null, date: new Date(now() - 9 * DAY).toISOString().slice(0, 10), rounds: 5, players: 48, source: '40kstats' },
  },
  {
    id: 'sample-winning-2',
    name: 'Tomb world vanguard',
    catalogueId: 'sample-necrons',
    detachmentIds: [],
    disposition: null,
    limit: 2_000,
    unitCount: 9,
    datasheets: [],
    fielded: [],
    points: 1_995,
    reportedPoints: 2_000,
    problem: null,
    placing: 2,
    record: '4–1',
    event: { name: 'Winter Throne GT', url: null, date: new Date(now() - 16 * DAY).toISOString().slice(0, 10), rounds: 5, players: 96, source: '40kstats' },
  },
] as const

export const WINNING_FACTIONS = [
  { ...FACTIONS.csm, detachments: [] },
  { ...FACTIONS.necrons, detachments: [] },
]

/** One data update's points changes for the army. */
export const UPDATE_GROUPS: LinkedChangeGroup[] = [
  {
    factions: [{ catalogueId: 'sample-csm', faction: 'Chaos Space Marines', slug: 'chaos-space-marines' }],
    changes: [
      {
        kind: 'datasheet-points',
        id: 'sample-terminators',
        name: 'Chaos Terminator Squad',
        rows: [{ models: '5', condition: null, from: '180', to: '170' }],
        link: null,
      },
      {
        kind: 'datasheet-points',
        id: 'sample-havocs',
        name: 'Havocs',
        rows: [{ models: '5', condition: null, from: '125', to: '135' }],
        link: null,
      },
      { kind: 'enhancement-points', detachmentId: 'sample-vlw', detachment: 'Veterans of the Long War', name: 'Talisman of Burning Blood', upgrade: false, from: '20', to: '25', link: null },
    ],
  },
]

/** The collection's three entries, counts kept in the demo's own state. */
export const COLLECTION = [
  { entryId: 'sample-legionaries', name: 'Legionaries', owned: 20, needed: 10 },
  { entryId: 'sample-terminators', name: 'Chaos Terminator Squad', owned: 5, needed: 5 },
  { entryId: 'sample-havocs', name: 'Havocs', owned: 3, needed: 5 },
]

/** Reminders as the battle raises them in the command phase: ability names and units only, no rules text. */
export const REMINDERS = [
  { ability: 'Dark Pacts', units: 'Legionaries, Chaos Terminator Squad, Havocs' },
  { ability: 'Veterans of the Long War', units: 'Your army' },
  { ability: 'Talisman of Burning Blood', units: 'Chaos Lord' },
]

/** Players the battle demos seat. */
export const PLAYERS = {
  you: { id: 'sample-you', name: 'You', image: null, automated: false },
  aurelia: { id: 'sample-aurelia', name: 'Aurelia', image: null, automated: false },
  brutus: { id: 'sample-brutus', name: 'Brutus', image: null, automated: false },
  cassia: { id: 'sample-cassia', name: 'Cassia', image: null, automated: false },
  decimus: { id: 'sample-decimus', name: 'Decimus', image: null, automated: false },
}

/** A battle summary as the battle feed hands it over; only what a card reads. */
function battle(fields: {
  token: string
  status: 'setup' | 'playing' | 'finished'
  seats: { player: (typeof PLAYERS)[keyof typeof PLAYERS]; army: string; faction: (typeof FACTIONS)[keyof typeof FACTIONS]; detachment: string; side: number }[]
  scores: number[]
  round: number
  limit: number
  battlefield: string
  ago: number
}): Battle {
  return {
    token: fields.token,
    status: fields.status,
    phase: 'shooting',
    round: fields.round,
    players: fields.seats.map((seat) => seat.player.name),
    playerIds: fields.seats.map((seat) => seat.player.id),
    playerDetails: fields.seats.map((seat) => seat.player),
    armies: fields.seats.map((seat) => seat.army),
    factions: fields.seats.map((seat) => seat.faction),
    detachments: fields.seats.map((seat) => [seat.detachment]),
    dispositionNames: fields.seats.map(() => null),
    sides: fields.seats.map((seat) => seat.side),
    scores: fields.scores,
    settings: { limit: fields.limit, manual: false },
    battlefield: fields.battlefield,
    deploymentId: null,
    lastActivity: now() - fields.ago,
    result: fields.status === 'finished' ? { reason: 'completed' } : null,
  } as unknown as Battle
}

const csm = { army: 'Iron warband', faction: FACTIONS.csm, detachment: 'Veterans of the Long War' }

/** One game of each shape: a finished duel, a live 2v1 and a 2v2 still setting up. */
export const BATTLES: Battle[] = [
  battle({
    token: 'sample-1v1',
    status: 'finished',
    seats: [
      { player: PLAYERS.you, ...csm, side: 0 },
      { player: PLAYERS.aurelia, army: 'Tomb world vanguard', faction: FACTIONS.necrons, detachment: 'Awakened Dynasty', side: 1 },
    ],
    scores: [77, 64],
    round: 5,
    limit: 2_000,
    battlefield: 'Search and Destroy',
    ago: 2 * DAY,
  }),
  battle({
    token: 'sample-2v1',
    status: 'playing',
    seats: [
      { player: PLAYERS.you, ...csm, side: 0 },
      { player: PLAYERS.cassia, army: 'Swarm of the deep', faction: FACTIONS.tyranids, detachment: 'Invasion Fleet', side: 0 },
      { player: PLAYERS.brutus, army: 'Big red stompa', faction: FACTIONS.orks, detachment: 'War Horde', side: 1 },
    ],
    scores: [41, 0, 33],
    round: 3,
    limit: 1_000,
    battlefield: 'Hammer and Anvil',
    ago: 20 * 60 * 1_000,
  }),
  battle({
    token: 'sample-2v2',
    status: 'setup',
    seats: [
      { player: PLAYERS.you, ...csm, side: 0 },
      { player: PLAYERS.brutus, army: 'Big red stompa', faction: FACTIONS.orks, detachment: 'War Horde', side: 0 },
      { player: PLAYERS.aurelia, army: 'Tomb world vanguard', faction: FACTIONS.necrons, detachment: 'Awakened Dynasty', side: 1 },
      { player: PLAYERS.cassia, army: 'Swarm of the deep', faction: FACTIONS.tyranids, detachment: 'Invasion Fleet', side: 1 },
    ],
    scores: [0, 0, 0, 0],
    round: 0,
    limit: 1_000,
    battlefield: 'Crucible of Battle',
    ago: 5 * 60 * 1_000,
  }),
]

/** The live duel the tracker demo draws, as the scoreboard reads a battle view and its sides. */
export function trackerSides() {
  const rounds = (scores: number[]) => scores.map((total, at) => ({ round: at + 1, primary: total, secondary: 0, total }))
  const army = (player: (typeof PLAYERS)[keyof typeof PLAYERS]) => ({
    playerId: player.id,
    playerName: player.name,
    playerImage: null,
    automated: true,
  })
  return [
    { index: 0, armies: [army(PLAYERS.decimus)], total: 41, cp: 3, isActive: true, rounds: rounds([0, 13, 28, 0, 0]) },
    { index: 1, armies: [army(PLAYERS.aurelia)], total: 33, cp: 2, isActive: false, rounds: rounds([5, 12, 16, 0, 0]) },
  ]
}

export function trackerView() {
  return {
    status: 'playing',
    round: 3,
    rounds: 5,
    phase: 'shooting',
    firstPlayerId: PLAYERS.aurelia.id,
    activePlayerId: PLAYERS.decimus.id,
    players: [
      { id: PLAYERS.decimus.id, name: 'Decimus', side: 0, isActive: true },
      { id: PLAYERS.aurelia.id, name: 'Aurelia', side: 1, isActive: false },
    ],
  }
}

/** The battle's record, newest last, as the log reads back. */
export function reportEntries(): ReportEntry[] {
  const start = now() - 2 * 60 * 60 * 1_000
  const line = (seq: number, round: number, phase: string, by: string, text: string, commandKind = 'advance'): ReportEntry =>
    ({ seq, at: start + seq * 4 * 60 * 1_000, round, phase, by, commandKind, text }) as ReportEntry
  return [
    line(1, 1, 'command', PLAYERS.aurelia.id, 'Aurelia gained 1 CP'),
    line(2, 1, 'shooting', PLAYERS.aurelia.id, 'Aurelia used Protocol of the Hungry Void', 'use-stratagem'),
    line(3, 1, 'end', PLAYERS.aurelia.id, 'Aurelia scored 5 VP for Take and Hold', 'score'),
    line(4, 1, 'command', PLAYERS.you.id, 'You gained 1 CP'),
    line(5, 1, 'fight', PLAYERS.you.id, 'You used Heroic Intervention', 'use-stratagem'),
    line(6, 2, 'command', PLAYERS.you.id, 'You scored 8 VP for Take and Hold', 'score'),
    line(7, 2, 'end', PLAYERS.you.id, 'You scored 5 VP for Assassination', 'score'),
  ]
}

export const REPORT_PLAYERS = [
  { id: PLAYERS.you.id, name: 'You', className: 'text-side-a' },
  { id: PLAYERS.aurelia.id, name: 'Aurelia', className: 'text-side-b' },
]

/** The record a profile shows: recent results, newest first. */
export const FORM = ['won', 'won', 'lost', 'drawn', 'won'] as const

/** A small league table, shaped as the leaderboard's. */
export const STANDINGS: Standing[] = [
  { id: PLAYERS.aurelia.id, name: 'Aurelia', image: null, battles: 9, won: 7, lost: 1, drawn: 1, rating: 1_184, points: 641, lastPlayed: now() - DAY },
  { id: PLAYERS.you.id, name: 'You', image: null, battles: 8, won: 5, lost: 2, drawn: 1, rating: 1_092, points: 548, lastPlayed: now() - 2 * DAY },
  { id: PLAYERS.brutus.id, name: 'Brutus', image: null, battles: 7, won: 3, lost: 4, drawn: 0, rating: 981, points: 402, lastPlayed: now() - 3 * DAY },
  { id: PLAYERS.cassia.id, name: 'Cassia', image: null, battles: 6, won: 1, lost: 5, drawn: 0, rating: 903, points: 311, lastPlayed: now() - 4 * DAY },
]

/**
 * A square duel board drawn for the demo: two deployment zones, three objectives and four ruins. Not the published
 * Colosseum layout, which a production page would read from the reference download.
 */
const square = (x: number, y: number, width: number, height: number) => [
  { x, y },
  { x: x + width, y },
  { x: x + width, y: y + height },
  { x, y: y + height },
]
const ruin = (id: string, x: number, y: number) => ({
  id,
  name: 'Ruin',
  points: square(x, y, 6, 4),
  markers: [],
  objective: null,
  group: null,
  measurements: [],
  parts: [{ id: `${id}-wall`, name: 'Wall', material: 'ruin', roof: null, walls: [{ id: `${id}-w`, points: [{ x, y }, { x: x + 6, y }, { x: x + 6, y: y + 4 }], thickness: 0.5 }] }],
})
export const KOTC_BOARD = {
  layout: {
    name: 'Sample duel battlefield',
    pieces: [],
    geometry: {
      board: { width: 30, height: 30 },
      areas: [ruin('r1', 5, 9), ruin('r2', 19, 9), ruin('r3', 5, 17), ruin('r4', 19, 17)],
    } satisfies TerrainGeometry,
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
