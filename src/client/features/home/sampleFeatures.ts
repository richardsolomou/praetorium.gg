/**
 * The made-up army, battles and results the home showcase draws each feature from, as `sampleTournament` is for the
 * sample tournament.
 *
 * In memory only: nothing here is fetched, stored or sent. Names are faction, datasheet and wargear names the app already
 * publishes; every number (points, scores, odds, grades) is invented, and the showcase marks each demo as a sample. Times
 * are fixed, so the server and the browser draw the same page. The rules the reminders and Colosseum demos show are not
 * here: those read the published rules when a visitor opens them.
 */
import type { ComponentProps } from 'react'
import type { BattleSettings } from '../../../core/battle'
import type { CombatRule } from '../../../core/combatRules'
import type { Datasheet } from '../../../core/datasheet'
import type { RecordBattle, SeatPlay } from '../../../core/serviceRecord'
import { rosterReadiness } from '../../../core/collectionReadiness'
import type { ReportEntry } from '../../../core/battleReport'
import type { CombatResult } from '../../../core/combat'
import { estimateKey, type OptionEstimate } from '../../../core/combatLoadouts'
import type { StandingFaction } from '../../../core/standings'
import type { LinkedChangeGroup } from '../../../contracts/catalogueChanges'
import type { RosterReview } from '../../../contracts/rosterAssessment'
import type { Battle } from '../battles/battle'
import type { ReminderRow } from '../battle/ReminderList'
import type { RosterSummaryFaction } from '../rosters/RosterSummary'
import type { WinningList } from '../rosters/WinningListsPage'
import type { Loadout } from '../rosters/builder/Loadout'
import type { LoadoutChoice, LoadoutUnit } from '../rosters/builder/loadoutModel'
import type { BuffRule } from '../simulator/CombatBuffControls'
import type { RoundsLeague } from '../groups/GroupLeague'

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
  enhancement: 'Eye of Abaddon',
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
      measures: [
        { label: 'Objective holders', score: 78, detail: 'Two durable units for the middle.', evidence: 'roster' },
        { label: 'Objective control', score: 74, detail: 'Legionaries outnumber most screens.', evidence: 'roster' },
        { label: 'Actions', score: 70, detail: 'Cultists can do actions without losing a scorer.', evidence: 'roster' },
      ],
    },
    mobility: {
      score: 52,
      insight: 'One transport and nothing fast.',
      evidence: 'roster',
      measures: [
        { label: 'Reach', score: 52, detail: 'Far objectives are slow to take.', evidence: 'roster' },
        { label: 'Transport', score: 58, detail: 'One Rhino moves ten models.', evidence: 'roster' },
        { label: 'Deep Strike', score: 64, detail: 'Terminators can arrive where needed.', evidence: 'roster' },
      ],
    },
    damage: {
      score: 81,
      insight: 'Strong shooting into vehicles.',
      evidence: 'simulation',
      measures: [
        { label: 'Anti-tank', score: 81, detail: 'Havocs and the Predator cover it.', evidence: 'simulation' },
        { label: 'Anti-infantry', score: 72, detail: 'Boltguns and combi-bolters thin out squads.', evidence: 'simulation' },
        { label: 'Melee', score: 69, detail: 'Terminators win most fights they start.', evidence: 'simulation' },
      ],
    },
    durability: {
      score: 76,
      insight: 'Terminators soak a turn of fire.',
      evidence: 'simulation',
      measures: [
        { label: 'Toughness', score: 76, detail: 'Two-up saves where it counts.', evidence: 'simulation' },
        { label: 'Wounds', score: 71, detail: 'Plenty of models to lose before the plan fails.', evidence: 'simulation' },
      ],
    },
    resilience: {
      score: 68,
      insight: 'The plan survives losing one unit.',
      evidence: 'roster',
      measures: [
        { label: 'Redundancy', score: 68, detail: 'Two units can do each job.', evidence: 'roster' },
        { label: 'Leadership', score: 63, detail: 'Battle-shock tests pass more often than not.', evidence: 'roster' },
      ],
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

/** Four tournament placings, each with the faction its card is drawn in. */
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
  {
    list: winningList({
      id: 'sample-winning-3',
      name: 'Swarm of the deep',
      catalogueId: 'sample-tyranids',
      detachmentIds: ['sample-tyranids-detachment'],
      unitCount: 14,
      points: 1_990,
      placing: 1,
      record: '4–0',
      event: { name: 'Harbour Clash', date: '2026-11-07', players: 32 },
    }),
    faction: { ...FACTIONS.tyranids, detachments: [{ id: 'sample-tyranids-detachment', name: 'Invasion Fleet' }] },
  },
  {
    list: winningList({
      id: 'sample-winning-4',
      name: 'Big red stompa',
      catalogueId: 'sample-orks',
      detachmentIds: ['sample-orks-detachment'],
      unitCount: 12,
      points: 2_000,
      placing: 3,
      record: '4–1',
      event: { name: 'Autumn Open', date: '2026-11-21', players: 48 },
    }),
    faction: { ...FACTIONS.orks, detachments: [{ id: 'sample-orks-detachment', name: 'War Horde' }] },
  },
]

/** One data update's changes to points: the army's, then an opponent's. */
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
        name: 'Eye of Abaddon',
        upgrade: false,
        from: '10',
        to: '15',
        link: null,
      },
    ],
  },
  {
    factions: [{ catalogueId: 'sample-necrons', faction: FACTIONS.necrons.displayName, slug: FACTIONS.necrons.slug }],
    changes: [
      {
        kind: 'datasheet-points',
        id: 'sample-wraiths',
        name: 'Canoptek Wraiths',
        rows: [{ models: '3', condition: null, from: '170', to: '180' }],
        link: null,
      },
      {
        kind: 'datasheet-points',
        id: 'sample-warriors',
        name: 'Necron Warriors',
        rows: [
          { models: '10', condition: null, from: '90', to: '85' },
          { models: '20', condition: null, from: '200', to: '190' },
        ],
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
  { name: LORD.name, owned: 1, built: 1, painted: 1 },
  { name: CULTISTS.name, owned: 20, built: 10, painted: 0 },
  { name: PREDATOR.name, owned: 1, built: 1, painted: 0 },
  { name: RHINO.name, owned: 2, built: 2, painted: 1 },
  { name: 'Possessed', owned: 5, built: 0, painted: 0 },
  { name: 'Chaos Bikers', owned: 3, built: 3, painted: 3 },
]

/** The alerts the army's abilities raise at the start of its command phase: names and units only, no rules text. */
/**
 * The alerts due as the shooting phase starts, each with the VS Data ability record a battle freezes with it
 * (`fieldedReminders`), so the demo reads the same summaries a battle's reminders read. `summaryLength` is about how many
 * characters that summary runs to, so the demo holds its space while it loads.
 */
export const REMINDERS: (Omit<ReminderRow, 'rule'> & { vsDataId: string; summaryLength: number })[] = [
  {
    key: 'sample-dark-pacts',
    ability: 'Dark Pacts',
    units: `${LEGIONARIES.name}, ${TERMINATORS.name}, ${HAVOCS.name}`,
    vsDataId: 'chaos-space-marines.dark-pacts',
    summaryLength: 390,
  },
  {
    key: 'sample-despoilers',
    ability: 'Despoilers',
    units: TERMINATORS.name,
    vsDataId: 'chaos-space-marines.chaos-terminator-squad.despoilers',
    summaryLength: 108,
  },
  {
    key: 'sample-chaos-icon',
    ability: 'Chaos Icon',
    units: LEGIONARIES.name,
    vsDataId: 'chaos-space-marines.legionaries.chaos-icon',
    summaryLength: 98,
  },
  {
    key: 'sample-stabilisation-talons',
    ability: 'Stabilisation Talons',
    units: HAVOCS.name,
    vsDataId: 'chaos-space-marines.havocs.stabilisation-talons',
    summaryLength: 118,
  },
]

/** The people the battle demos seat. */
export const PLAYERS = {
  you: { id: 'sample-you', name: 'You' },
  aurelia: { id: 'sample-aurelia', name: 'Aurelia' },
  brutus: { id: 'sample-brutus', name: 'Brutus' },
  cassia: { id: 'sample-cassia', name: 'Cassia' },
  decimus: { id: 'sample-decimus', name: 'Decimus' },
}
export const VIEWER = PLAYERS.you.id
export type Player = (typeof PLAYERS)[keyof typeof PLAYERS]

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

/** One game of each shape: a finished duel, a 2v1 under way, a 2v2 still setting up, and a duel lost. */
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
  battle({
    token: 'sample-1v1-lost',
    status: 'finished',
    round: 5,
    limit: 2_000,
    battlefield: 'Sweeping Engagement',
    at: LATELY - 5 * DAY,
    seats: [
      { player: PLAYERS.you, ...IRON, side: 0, score: 58 },
      { player: PLAYERS.cassia, ...SWARM, side: 1, score: 71 },
    ],
  }),
]

/** A weapon's profile, as the sheet prints it. */
const melee = (id: string, name: string, stats: Record<'A' | 'WS' | 'S' | 'AP' | 'D', string>) => ({
  id: `sample-${id}`,
  name,
  type: 'Melee Weapons',
  values: [value('Range', 'Melee'), ...Object.entries(stats).map(([characteristic, text]) => value(characteristic, text))],
})
const statline = (id: string, name: string, stats: Record<'M' | 'T' | 'SV' | 'W' | 'LD' | 'OC', string>) => ({
  id: `sample-${id}`,
  name,
  type: 'Unit',
  values: Object.entries(stats).map(([characteristic, text]) => value(characteristic, text)),
})

const LORD_WEAPONS = {
  boltPistol: ranged('bolt-pistol', 'Bolt pistol', { Range: '12"', A: '1', BS: '2+', S: '4', AP: '0', D: '1' }),
  plasmaPistol: ranged('plasma-pistol', 'Plasma pistol', { Range: '12"', A: '1', BS: '2+', S: '7', AP: '-2', D: '1' }),
  accursed: melee('lord-accursed-weapon', 'Accursed weapon', { A: '6', WS: '2+', S: '5', AP: '-2', D: '1' }),
  powerFist: melee('power-fist', 'Power fist', { A: '5', WS: '2+', S: '8', AP: '-2', D: '2' }),
}
const LORD_PROFILE = statline('chaos-lord', LORD.name, { M: '6"', T: '4', SV: '3+', W: '5', LD: '6+', OC: '1' })

/** One of a choice's options, taken or not. */
const pick = (id: string, name: string, taken: boolean, points = 0) => ({
  id: `sample-${id}`,
  name,
  points,
  count: taken ? 1 : 0,
  min: 0,
  max: 1,
})
const choice = (key: string, name: string, options: ReturnType<typeof pick>[], extra: Partial<LoadoutChoice> = {}): LoadoutChoice => ({
  key: `sample-${key}`,
  name,
  chosen: options.find((option) => option.count)?.id ?? '',
  optional: false,
  carried: false,
  room: 1,
  uniform: false,
  owner: null,
  options,
  ...extra,
})

/** The Chaos Lord as the unit pane opens it: what it carries, its swaps and its Enhancement. */
export const LORD_LOADOUT: LoadoutUnit = {
  entryId: LORD.entryId,
  name: LORD.name,
  points: LORD.points,
  size: { min: 1, max: 1, models: 1, resizable: false },
  toggles: [],
  models: [],
  choices: [
    choice('lord-pistol', 'Pistol', [pick('bolt-pistol', 'Bolt pistol', false), pick('plasma-pistol', 'Plasma pistol', true)]),
    choice('lord-melee', 'Melee weapon', [pick('accursed-weapon', 'Accursed weapon', true), pick('power-fist', 'Power fist', false)]),
    choice(
      'lord-enhancement',
      'Enhancement',
      [
        pick('warmasters-gift', 'Warmaster’s Gift', false, 15),
        pick('eager-for-vengeance', 'Eager for Vengeance', false, 20),
        pick('eye-of-abaddon', 'Eye of Abaddon', true, 15),
        pick('mark-of-legend', 'Mark of Legend', false, 10),
      ],
      { kind: 'enhancement', optional: true },
    ),
  ],
}

const sheet = (profiles: Datasheet['profiles']) => ({
  id: LORD.entryId,
  slug: LORD.entryId,
  referenceRoute: null,
  name: LORD.name,
  points: LORD.points,
  keywords: ['Infantry', 'Character', 'Chaos Lord'],
  profiles,
  abilities: [],
  composition: [],
  loadout: null,
  wargearOptions: [],
  baseSize: null,
  transport: null,
  costs: [],
  attachments: [],
  leaders: [],
  supporters: [],
  keywordRules: [],
  detachments: [],
  attribution: null,
})

/** The Chaos Lord's sheet as the pane reads it: what it carries, and every weapon it could swap to. */
export const LORD_SHEETS: NonNullable<ComponentProps<typeof Loadout>['sheets']> = {
  carriers: [],
  selected: sheet([LORD_PROFILE, LORD_WEAPONS.plasmaPistol, LORD_WEAPONS.accursed]),
  available: sheet([LORD_PROFILE, ...Object.values(LORD_WEAPONS)]),
}

const rule = (id: string, name: string, source: string, scope: CombatRule['scope']): CombatRule => ({
  id: `sample-${id}`,
  name,
  source,
  description: '',
  scope,
})
const ACTIVE = [{ label: 'Active', value: 1 }]

/** Each side's rules and buffs as the simulator lists them for this fight, and which are switched on. */
export const BUFFS: {
  side: string
  detachmentNames: string[]
  rules: BuffRule[]
  selections: Record<string, number>
}[] = [
  {
    side: 'Attacker',
    detachmentNames: [ARMY.detachment],
    rules: [
      {
        rule: rule('dark-pacts', 'Dark Pacts', 'Chaos Space Marines', 'unit'),
        picks: null,
        choices: [
          { label: 'Lethal Hits', value: 1 },
          { label: 'Sustained Hits 1', value: 2 },
        ],
      },
      { rule: rule('despoilers', 'Despoilers', TERMINATORS.name, 'unit'), picks: null, choices: ACTIVE },
      { rule: rule('let-the-galaxy-burn', 'Let the Galaxy Burn', ARMY.detachment, 'stratagem'), picks: null, choices: ACTIVE },
      { rule: rule('endless-ire', 'Endless Ire', ARMY.detachment, 'stratagem'), picks: null, choices: ACTIVE },
    ],
    selections: { 'sample-dark-pacts': 1, 'sample-despoilers': 1, 'sample-let-the-galaxy-burn': 1, 'sample-endless-ire': 0 },
  },
  {
    side: 'Defender',
    detachmentNames: ['Gladius Task Force'],
    rules: [
      { rule: rule('oath-of-moment', 'Oath of Moment', 'Space Marines', 'unit'), picks: null, choices: ACTIVE },
      { rule: rule('armour-of-contempt', 'Armour of Contempt', 'Gladius Task Force', 'stratagem'), picks: null, choices: ACTIVE },
    ],
    selections: { 'sample-oath-of-moment': 0, 'sample-armour-of-contempt': 1 },
  },
]

/** The Terminators' abilities by name, as the reference lists them; their words are the published rules', not the sample's. */
export const DATASHEET_ABILITIES: Datasheet['abilities'] = [
  { id: 'sample-deep-strike', name: 'Deep Strike', description: null, kind: 'core' },
  { id: 'sample-dark-pacts', name: 'Dark Pacts', description: null, kind: 'faction' },
]

/** What a Terminator may swap its weapons for. */
export const WARGEAR_OPTIONS = [
  ...LOADOUT_OPTIONS.filter((option) => option.id !== 'combi-bolter').map((option) => option.weapon),
  ranged('heavy-flamer', 'Heavy flamer', { Range: '12"', A: 'D6', BS: 'N/A', S: '5', AP: '-1', D: '1' }),
  melee('chainfist', 'Chainfist', { A: '3', WS: '4+', S: '8', AP: '-2', D: '2' }),
  melee('terminator-power-fist', 'Power fist', { A: '3', WS: '3+', S: '8', AP: '-2', D: '2' }),
]

/** Who the optimizer weighs the options against, and what the best one does to them. */
export const OPTIMIZED = {
  defender: statline('intercessor', 'Intercessor', { M: '6"', T: '4', SV: '3+', W: '2', LD: '6+', OC: '2' }),
  best: 'Reaper autocannon',
  ranged: result(2.3, 4.9, 0.12),
  melee: COMBAT.melee,
  combined: result(4.6, 9.1, 0.58),
}

/** The army's units against what the collection holds of them, as the builder checks a list. */
export const READINESS = rosterReadiness(
  SHELVES.flatMap((shelf) =>
    shelf.blocks.flatMap(({ bodyguard, joined }) =>
      [bodyguard, ...joined].map(({ unit: held }) => ({ entryId: held.entryId, name: held.name, models: held.modelCount ?? 1 })),
    ),
  ),
  {
    counts: Object.fromEntries(COLLECTION.map((entry) => [`sample-${entry.name.toLowerCase().replaceAll(' ', '-')}`, entry.owned])),
    progress: Object.fromEntries(
      COLLECTION.map((entry) => [
        `sample-${entry.name.toLowerCase().replaceAll(' ', '-')}`,
        { built: entry.built, painted: entry.painted },
      ]),
    ),
    wishes: {},
  },
)

const stratagemPlay = (name: string, cp: number) => ({ key: `sample-${name.toLowerCase().replaceAll(' ', '-')}`, name, cp })
const PLAYS: SeatPlay = {
  cpSpent: 7,
  stratagems: [stratagemPlay('Let the Galaxy Burn', 1), stratagemPlay('Command Re-roll', 1), stratagemPlay('Endless Ire', 2)],
  cards: [
    { key: 'sample-assassination', name: 'Assassination', points: 9 },
    { key: 'sample-bring-it-down', name: 'Bring It Down', points: 8 },
  ],
  primary: { key: 'sample-take-and-hold', name: 'Take and Hold' },
}
const THEIR_PLAYS: SeatPlay = { cpSpent: 6, stratagems: [], cards: [], primary: null }

/** A finished duel of the player's, for the record: their primary and secondary points, then the opponent's. */
function recorded(
  token: string,
  days: number,
  opponent: Player,
  army: Omit<Seat, 'player' | 'side' | 'score'>,
  you: [number, number],
  them: [number, number],
): RecordBattle {
  const game = battle({
    token,
    status: 'finished',
    round: 5,
    limit: 2_000,
    battlefield: 'Search and Destroy',
    at: LATELY - days * DAY,
    seats: [
      { player: PLAYERS.you, ...IRON, side: 0, score: you[0] + you[1] },
      { player: opponent, ...army, side: 1, score: them[0] + them[1] },
    ],
  })
  return { ...game, primaries: [you[0], them[0]], secondaries: [you[1], them[1]], plays: [PLAYS, THEIR_PLAYS] }
}

/** The player's finished duels, as their profile's record folds them. */
export const RECORD: RecordBattle[] = [
  recorded('sample-record-1', 0, PLAYERS.aurelia, TOMB, [45, 32], [40, 24]),
  recorded('sample-record-2', 5, PLAYERS.cassia, SWARM, [35, 23], [41, 30]),
  recorded('sample-record-3', 9, PLAYERS.brutus, STOMPA, [50, 31], [30, 22]),
  recorded('sample-record-4', 14, PLAYERS.aurelia, TOMB, [40, 28], [40, 28]),
  recorded('sample-record-5', 20, PLAYERS.cassia, SWARM, [45, 35], [35, 25]),
  recorded('sample-record-6', 27, PLAYERS.brutus, STOMPA, [38, 26], [44, 33]),
  recorded('sample-record-7', 33, PLAYERS.aurelia, TOMB, [42, 30], [36, 21]),
]

/** When the league is read: past its first round's deadline, before its second's. */
export const LEAGUE_NOW = LATELY
const fixture = (
  round: number,
  table: number,
  a: Player,
  b: Player | null,
  status: RoundsLeague['fixtures'][number]['status'],
  scores?: readonly [number, number],
) => ({
  key: `sample-r${round}-t${table}`,
  round,
  table,
  aId: a.id,
  bId: b?.id ?? null,
  status,
  battle: scores
    ? { token: `sample-league-${round}-${table}`, status: status === 'finished' ? ('finished' as const) : ('playing' as const), scores }
    : null,
})

/** A group's league of five in its second round: the first played out, the second under way, the third still to come. */
export const LEAGUE: RoundsLeague = {
  published: true,
  organizer: false,
  game: null,
  deadlines: [LATELY - 6 * DAY, LATELY + 1 * DAY, LATELY + 8 * DAY],
  players: Object.values(PLAYERS).map((player) => ({ userId: player.id, name: player.name, colour: null })),
  fixtures: [
    fixture(1, 1, PLAYERS.you, PLAYERS.aurelia, 'finished', [77, 64]),
    fixture(1, 2, PLAYERS.brutus, PLAYERS.cassia, 'finished', [58, 71]),
    fixture(1, 3, PLAYERS.decimus, null, 'bye'),
    fixture(2, 1, PLAYERS.you, PLAYERS.brutus, 'playing', [41, 33]),
    fixture(2, 2, PLAYERS.aurelia, PLAYERS.decimus, 'finished', [69, 62]),
    fixture(2, 3, PLAYERS.cassia, null, 'bye'),
    fixture(3, 1, PLAYERS.you, PLAYERS.cassia, 'open'),
    fixture(3, 2, PLAYERS.brutus, PLAYERS.decimus, 'open'),
    fixture(3, 3, PLAYERS.aurelia, null, 'bye'),
  ],
}

/** The Colosseum's 600-point format, its limits as the builder enforces them. */
export const COLOSSEUM_LIMIT = 600

/** The units the latest data update repriced, at their new points. */
export const REPRICED = [
  { ...TERMINATORS, points: 190 },
  { ...HAVOCS, points: 150 },
  { ...LORD, points: LORD.points + 5 },
]
