import type { Command } from '../../../src/core/battle'
import { routeSlug } from '../../../src/core/slug'
import { previewFaker } from '../previewPeople'
import { SEEDED_CROWD } from './accounts'
import { finished, generatedResult, type PreviewSeeder } from './seeder'

/** Created first, so they are the oldest public games; each player meets the next three round the circle, enough to be ranked. */
export async function seedCrowdBattles({ createBattle }: PreviewSeeder, accountId: (email: string) => string) {
  for (const [index, player] of SEEDED_CROWD.entries()) {
    for (const step of [1, 2, 3]) {
      const opponent = SEEDED_CROWD[(index + step) % SEEDED_CROWD.length]!
      const [playerId, opponentId] = [accountId(player.email), accountId(opponent.email)]
      const { winnerId, loserId, scores } = generatedResult(playerId, opponentId)
      await createBattle({
        id: `preview-crowd-${index + 1}-${step}`,
        sides: [
          [[playerId, previewFaker.helpers.arrayElement(player.rosters).id]],
          [[opponentId, previewFaker.helpers.arrayElement(opponent.rosters).id]],
        ],
        tail: finished(winnerId, loserId, scores),
      })
    }
  }
}

/** A run of finished games so the strangers' profiles and records have a history to read. */
export async function seedStrangerHistory({ createBattle, users }: PreviewSeeder) {
  const { stranger, wanderer } = users
  const history: [strangerScore: number, wandererScore: number, strangerSecondary: number, wandererSecondary: number][] = [
    [62, 48, 41, 55],
    [70, 66, 38, 30],
    [55, 71, 60, 64],
    [80, 45, 52, 58],
    [66, 60, 49, 61],
    [74, 59, 35, 42],
  ]
  for (const [index, [strangerScore, wandererScore, strangerSecondary, wandererSecondary]] of history.entries()) {
    const strangerFirst = index % 2 === 0
    const scored = (playerId: string, score: number, doubled: number): Command[] => {
      const secondary = Math.round(doubled / 2)
      return [
        { kind: 'score', category: 'primary', delta: score - secondary, playerId },
        { kind: 'score', category: 'secondary', delta: secondary, playerId },
      ]
    }
    await createBattle({
      id: `preview-public-history-${index + 1}`,
      sides: strangerFirst
        ? [
            [[stranger, index % 3 ? 'preview-stranger-necrons' : 'preview-stranger-aeldari']],
            [[wanderer, index % 2 ? 'preview-wanderer-astra-militarum' : 'preview-wanderer-orks']],
          ]
        : [
            [[wanderer, index % 3 ? 'preview-wanderer-orks' : 'preview-wanderer-astra-militarum']],
            [[stranger, index % 2 ? 'preview-stranger-aeldari' : 'preview-stranger-necrons']],
          ],
      tail: [
        { kind: 'begin-battle', firstPlayerId: strangerFirst ? stranger : wanderer },
        ...scored(stranger, strangerScore, strangerSecondary),
        ...scored(wanderer, wandererScore, wandererSecondary),
        { kind: 'end-battle', reason: 'conceded', concededBy: strangerScore > wandererScore ? wanderer : stranger },
      ],
    })
  }
}

type RecordedBattle = { cards: string[]; won: boolean; points: number[]; used: string[] }

/**
 * Enough cards to fill more than the table's ten rows and rank, with core stratagems under both older catalogues' slug keys and
 * newer source ids.
 */
const SERVICE_RECORD: readonly RecordedBattle[] = [
  {
    cards: ['Assassination', 'Behind Enemy Lines'],
    won: true,
    points: [6, 4],
    used: ['Command Re-roll', 'Fire Overwatch', 'Insane Bravery'],
  },
  { cards: ['Assassination', 'Cleanse'], won: true, points: [8, 5], used: ['Command Re-roll', 'Smokescreen', 'Counter-Offensive'] },
  { cards: ['Assassination', 'Bring It Down'], won: false, points: [5, 2], used: ['Smokescreen', 'Explosives', 'Crushing Impact'] },
  {
    cards: ['Behind Enemy Lines', 'Engage on All Fronts'],
    won: true,
    points: [3, 6],
    used: ['Command Re-roll', 'Fire Overwatch', 'Grenade'],
  },
  { cards: ['Behind Enemy Lines', 'Centre Ground'], won: false, points: [2, 4], used: ['Smokescreen', 'Rapid Ingress', 'Tank Shock'] },
  { cards: ['Cleanse', 'Display of Might'], won: true, points: [4, 3], used: ['Command Re-roll', 'Fire Overwatch', 'Grenade'] },
  { cards: ['Cleanse', 'Forward Position'], won: false, points: [1, 5], used: ['Smokescreen', 'Explosives', 'Counter-Offensive'] },
  {
    cards: ['No Prisoners', 'Overwhelming Force'],
    won: true,
    points: [5, 7],
    used: ['Command Re-roll', 'Heroic Intervention', 'Tank Shock'],
  },
  { cards: ['Plunder', 'A Tempting Target'], won: false, points: [3, 0], used: ['Epic Challenge', 'Smokescreen', 'Insane Bravery'] },
]

export async function seedStrangerRecord({ createBattle, users }: PreviewSeeder) {
  const playerId = users.stranger
  const card = (name: string) => ({ key: routeSlug(name), name })
  for (const [index, battle] of SERVICE_RECORD.entries()) {
    const opponentId = index % 3 ? users.wanderer : users.rival
    const core = (name: string) => ({
      key: index >= 4 ? `core-${routeSlug(name)}` : routeSlug(name),
      name,
      cp: 1,
      limit: 'phase' as const,
    })
    await createBattle({
      id: `preview-kieran-record-${index}`,
      sides: [
        [[playerId, index % 2 ? 'preview-stranger-necrons' : 'preview-stranger-aeldari']],
        [[opponentId, index % 3 ? 'preview-wanderer-orks' : 'preview-rival-orks']],
      ],
      tail: [
        {
          kind: 'set-prep',
          playerId,
          stratagems: battle.used.map(core),
          secondaries: battle.cards.map(card),
          primary: null,
          secondaryMode: 'fixed',
        },
        { kind: 'begin-battle', firstPlayerId: index % 2 ? opponentId : playerId },
        { kind: 'correct-player', playerId, resource: 'cp', delta: battle.used.length },
        ...battle.used.map((name) => ({ kind: 'use-stratagem' as const, key: core(name).key, playerId })),
        { kind: 'score', category: 'primary', delta: battle.won ? 40 : 25, playerId },
        ...battle.cards.flatMap((name, at) =>
          battle.points[at] ? [{ kind: 'score-secondary' as const, key: card(name).key, delta: battle.points[at], playerId }] : [],
        ),
        { kind: 'score', category: 'primary', delta: battle.won ? 30 : 45, playerId: opponentId },
        { kind: 'end-battle', reason: 'conceded', concededBy: battle.won ? opponentId : playerId },
      ],
    })
  }
}

export async function seedStrangerBattles({ createBattle, users }: PreviewSeeder) {
  const { stranger, wanderer } = users
  await createBattle({
    id: 'preview-public-finished',
    sides: [[[stranger, 'preview-stranger-aeldari']], [[wanderer, 'preview-wanderer-orks']]],
    tail: [
      { kind: 'begin-battle', firstPlayerId: stranger },
      { kind: 'score', category: 'primary', delta: 45, playerId: stranger },
      { kind: 'score', category: 'secondary', delta: 27, playerId: stranger },
      { kind: 'score', category: 'primary', delta: 40, playerId: wanderer },
      { kind: 'score', category: 'secondary', delta: 21, playerId: wanderer },
      { kind: 'end-battle', reason: 'conceded', concededBy: wanderer },
    ],
  })
  await createBattle({
    id: 'preview-public-live',
    sides: [[[wanderer, 'preview-wanderer-astra-militarum']], [[stranger, 'preview-stranger-necrons']]],
    tail: [
      { kind: 'begin-battle', firstPlayerId: wanderer },
      { kind: 'score', category: 'primary', delta: 15, playerId: wanderer },
      { kind: 'score', category: 'primary', delta: 10, playerId: stranger },
      { kind: 'score', category: 'secondary', delta: 8, playerId: stranger },
    ],
  })
  await createBattle({
    id: 'preview-public-setup',
    sides: [[[stranger, 'preview-stranger-necrons']], [[wanderer, 'preview-wanderer-orks']]],
    tail: [{ kind: 'set-setup-step', step: 2 }],
  })
}

export async function seedCasualBattles({ createBattle, users }: PreviewSeeder) {
  const { preview, opponent, ally, rival } = users
  await createBattle({
    id: 'preview-casual-incursion',
    limit: 1_000,
    sides: [[[preview, 'preview-space-marines-gladius']], [[opponent, 'preview-opponent-tyranids']]],
    tail: [{ kind: 'set-setup-step', step: 3 }],
  })
  await createBattle({
    id: 'preview-casual-strike-force',
    sides: [[[preview, 'preview-necrons-cursed-skyshroud']], [[opponent, 'preview-opponent-orks']]],
    tail: [{ kind: 'begin-battle', firstPlayerId: preview }],
  })
  await createBattle({
    id: 'preview-casual-solo-pair',
    sides: [
      [[preview, 'preview-astra-militarum-combined-arms']],
      [
        [opponent, 'preview-opponent-tyranids'],
        [ally, 'preview-ally-death-guard'],
      ],
    ],
    tail: [{ kind: 'begin-battle', firstPlayerId: opponent }],
  })
  // Four factions, since a screen naming only a side's first army looks right while allies share one.
  await createBattle({
    id: 'preview-casual-doubles',
    sides: [
      [
        [preview, 'preview-space-marines-gladius'],
        [ally, 'preview-ally-death-guard'],
      ],
      [
        [opponent, 'preview-opponent-tyranids'],
        [rival, 'preview-rival-world-eaters'],
      ],
    ],
    tail: [{ kind: 'set-setup-step', step: 2 }],
  })
  // All five rounds, turn by turn, for the replay.
  await createBattle({
    id: 'preview-casual-finished',
    sides: [[[preview, 'preview-necrons-cursed-skyshroud']], [[opponent, 'preview-opponent-orks']]],
    tail: [
      { kind: 'begin-battle', firstPlayerId: preview },
      ...Array.from({ length: 5 }, (_, round) => [
        ...(round ? [{ kind: 'settle-opponent-turn' as const }] : []),
        ...(round < 4 ? [{ kind: 'score' as const, category: 'primary' as const, delta: 5 }] : []),
        ...Array.from({ length: 6 }, () => ({ kind: 'advance' as const, playerId: preview })),
        { kind: 'settle-opponent-turn' as const },
        ...Array.from({ length: 6 }, () => ({ kind: 'advance' as const, playerId: opponent })),
      ]).flat(),
      { kind: 'score-settlement', round: 5, scores: [{ category: 'primary', delta: 5 }] },
      { kind: 'settle-opponent-turn' },
    ],
  })
}
