import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Command } from '../core/battle'
import { builtRoster } from '../core/battle.fixtures'
import { user } from '../db/authSchema'
import { freshDatabase } from '../db/testDatabase'
import type { LoadedRules } from '../shared/rules'
import { AccountRepository } from './accountRepository'
import { ProductOperator } from './productOperator'
import { ProductRepository } from './productRepository'
import { PraetoriumService } from './service'

/** The status and words of a refusal the service throws as a `Response`. */
const refusal = (pending: Promise<unknown>) =>
  pending.then(
    () => null,
    async (thrown: Response) => ({ status: thrown.status, text: await thrown.text() }),
  )

/**
 * One matchup between two reconnaissance armies paying 15 VP a round of each kind, and a pack that deals no secondaries.
 * It prints no cards, deployments or terrain, so a battle checked against it can't begin.
 */
const rules = {
  missions: new Map([
    [
      'reconnaissance|reconnaissance',
      {
        id: 'mission',
        name: 'Mission',
        roundCap: 15,
        gameCap: 45,
        secondaryRoundCap: 15,
        secondaryGameCap: 45,
        source: 'Test',
        packId: null,
        deploymentIds: [],
      },
    ],
  ]),
  fixedSecondaryCaps: new Map<string, number>(),
  deployments: [],
  terrainLayouts: [],
  primaries: [],
  secondaries: [],
  detachmentPacks: [{ id: 'patrol', name: 'Combat Patrol', primaries: [{ key: 'patrol-primary', name: 'Patrol primary' }] }],
} as unknown as LoadedRules

const card = (key: string) => ({ key, name: key.toUpperCase() })
const award = {
  vp: 5,
  per: null,
  max: null,
  mode: null,
  group: null,
  criteria: 'Held.',
  trigger: { timing: 'end-of-turn', phase: null, playerTurn: null, roundMin: null, roundMax: null },
}
const configure = (settings: Partial<Extract<Command, { kind: 'configure-battle' }>> = {}): Command => ({
  kind: 'configure-battle',
  limit: 2000,
  missionPackId: null,
  terrainLayoutId: null,
  twistId: null,
  teamBattle: false,
  playerCount: 2,
  clockLimitMinutes: null,
  ...settings,
})
/** A tactical hand repaired mid-battle onto a deck, which a player who began without one may do once. */
const deck = (...keys: string[]): Command => ({
  kind: 'set-prep',
  primary: null,
  stratagems: [],
  secondaries: [],
  secondaryMode: 'tactical',
  secondaryDeck: keys.map(card),
})

describe.skipIf(!process.env.DATABASE_URL)('appending a command through the service', () => {
  let fresh: Awaited<ReturnType<typeof freshDatabase>>
  beforeAll(async () => {
    fresh = await freshDatabase()
  })
  afterAll(() => fresh?.close())

  /** Alice and Bob hold accounts; the service draws the last card still in a deck. */
  async function accounts() {
    const operator = new ProductOperator(fresh.database)
    const repository = new ProductRepository(new AccountRepository(fresh.database), operator)
    const service = new PraetoriumService(
      repository,
      () => Date.now(),
      (limit) => limit - 1,
    )
    const ids = { Alice: randomUUID(), Bob: randomUUID() }
    const now = new Date()
    await fresh.database.insert(user).values(
      Object.entries(ids).map(([name, id]) => ({
        id,
        name,
        email: `${id}@example.com`,
        emailVerified: true,
        createdAt: now,
        updatedAt: now,
      })),
    )
    const table = async (first: Command = configure(), draft = false) =>
      (
        await operator.createBattle({
          id: randomUUID(),
          token: randomUUID(),
          userId: ids.Alice,
          initialCommands: [first],
          now: Date.now(),
          ...(draft ? { draft } : { opponentIds: [ids.Bob] }),
        })
      ).battle
    const log = async (battleId: string) => (await operator.battleForOperator(battleId)).log
    type Battle = Awaited<ReturnType<typeof table>>
    const send = async (battle: Battle, by: string, command: Command, loaded: LoadedRules | null = rules) =>
      service.submit(battle.token, by, (await log(battle.id)).length, command, loaded)
    /** The last command the battle logged. */
    const last = async (battle: Battle) => (await log(battle.id)).at(-1)!.command
    /** Alice's battle against Bob with both armies chosen; `begin` starts it, unchecked by rules, with Alice first. */
    const armies = async (first?: Command) => {
      const battle = await table(first)
      await send(battle, ids.Alice, builtRoster('Necrons', ['Warriors']), null)
      await send(battle, ids.Bob, builtRoster('Orks', ['Boyz']), null)
      return battle
    }
    const begun = async () => {
      const battle = await armies()
      expect((await send(battle, ids.Alice, { kind: 'begin-battle', firstPlayerId: ids.Alice }, null)).result.outcome).toBe('appended')
      return battle
    }
    return { service, operator, repository, ids, table, log, send, last, armies, begun }
  }

  it('refuses a command the loaded rules refuse, leaving the log as it was, and lets it through with no rules loaded', async () => {
    const { ids, log, send, armies, begun } = await accounts()
    const refusedThenAppended = async (battle: Awaited<ReturnType<typeof begun>>, command: Command) => {
      const before = await log(battle.id)
      const refused = (await send(battle, ids.Alice, command)).result
      expect(await log(battle.id)).toEqual(before)
      const appended = (await send(battle, ids.Alice, command, null)).result.outcome
      return { refused: refused.outcome === 'refused' ? refused.code : refused.outcome, appended }
    }
    const setup = await armies()
    const patrol = await armies(configure({ missionPackId: 'patrol' }))
    const repaired = await begun()
    expect({
      // The rules print no deployment, so the battle can't begin against them.
      begin: await refusedThenAppended(setup, { kind: 'begin-battle', firstPlayerId: ids.Alice }),
      // Combat Patrol deals no secondaries, so a hand sent during its setup is refused.
      setupPrep: await refusedThenAppended(patrol, deck('a')),
      // The rules print no primary for the matchup, so a repaired hand can't match it.
      repairPrep: await refusedThenAppended(repaired, deck('a')),
    }).toEqual({
      begin: { refused: 'missing-deployment', appended: 'appended' },
      setupPrep: { refused: 'pack-format', appended: 'appended' },
      repairPrep: { refused: 'mission-cards-mismatch', appended: 'appended' },
    })
  })

  it('refuses each kind of score past the round’s cap only while rules are loaded', async () => {
    const { ids, log, send, begun } = await accounts()
    const battle = await begun()
    await send(battle, ids.Alice, { kind: 'draw-secondary', secondary: card('held') })
    const before = await log(battle.id)
    const scores: Command[] = [
      { kind: 'score', category: 'primary', delta: 16 },
      { kind: 'score-secondary', key: 'held', delta: 16 },
      { kind: 'score-settlement', scores: [{ category: 'primary', delta: 16 }] },
    ]
    const refused = []
    for (const command of scores) refused.push((await send(battle, ids.Alice, command)).result)
    expect(refused.map((result) => result.outcome === 'refused' && result.code)).toEqual(Array(3).fill('score-cap-round'))
    expect(await log(battle.id)).toEqual(before)
    for (const command of scores) expect((await send(battle, ids.Alice, command, null)).result.outcome).toBe('appended')
  })

  it('answers filled on the command that chooses a draft’s last army, on both submit paths, and not on the next', async () => {
    const { service, operator, ids, table, log } = await accounts()
    for (const path of ['submit', 'submitWithWorkspace'] as const) {
      const battle = await table(configure({ limit: null, places: [1, 1] }), true)
      const { invite } = (await operator.battleInvite(battle.id, ids.Alice, randomUUID()))!
      await operator.seatBattlePlayer({ battleId: battle.id, userId: ids.Bob, side: 1, by: ids.Bob, invite, now: Date.now() })
      const send = async (by: string, command: Command) =>
        (await service[path](battle.token, by, (await log(battle.id)).length, command, null)).filled
      expect([
        await send(ids.Alice, builtRoster('Necrons', ['Warriors'])),
        await send(ids.Bob, builtRoster('Orks', ['Boyz'])),
        await send(ids.Alice, { kind: 'begin-battle', firstPlayerId: ids.Alice }),
      ]).toEqual([undefined, true, undefined])
    }
  })

  it('draws each card from the acting player’s own remaining deck, whatever card the device named', async () => {
    const { ids, send, last, begun } = await accounts()
    const battle = await begun()
    await send(battle, ids.Alice, deck('a', 'b', 'c'), null)
    await send(battle, ids.Bob, deck('p', 'q'), null)
    const drawn = []
    // Bob draws from his deck, not the first player's; Alice draws `c`, then `b` although she named the card she holds.
    for (const [by, command] of [
      [ids.Bob, { kind: 'draw-secondary', secondary: card('a') }],
      [ids.Alice, { kind: 'draw-secondary', secondary: card('a') }],
      [ids.Alice, { kind: 'draw-secondary', secondary: card('c') }],
      [ids.Alice, { kind: 'use-new-orders', secondaryKey: 'c', secondary: card('c') }],
    ] as [string, Command][]) {
      expect((await send(battle, by, command)).result.outcome).toBe('appended')
      drawn.push(await last(battle))
    }
    expect(drawn.map((command) => 'secondary' in command && command.secondary.key)).toEqual(['q', 'c', 'b', 'a'])
  })

  it('draws a hand from the remaining deck, but keeps a hand the player selected or a device drew offline', async () => {
    const { service, ids, log, send, last, begun } = await accounts()
    const battle = await begun()
    await send(battle, ids.Alice, deck('a', 'b', 'c', 'd'), null)
    await send(battle, ids.Bob, deck('p', 'q', 'r'), null)
    const hand = async () => {
      const command = await last(battle)
      return command.kind === 'draw-secondaries' ? command.secondaries.map((secondary) => secondary.key) : null
    }
    await send(battle, ids.Alice, { kind: 'draw-secondaries', secondaries: [card('a'), card('b')] })
    const random = await hand()
    await send(battle, ids.Bob, { kind: 'draw-secondaries', secondaries: [card('p'), card('q')], selected: true })
    const selected = await hand()
    const offline = await begun()
    await send(offline, ids.Alice, deck('a', 'b'), null)
    const sync = { operationId: randomUUID(), fingerprint: 'c'.repeat(64), recordedAt: Date.now() }
    const draw: Command = { kind: 'draw-secondary', secondary: card('a') }
    const synced = await service.submit(offline.token, ids.Alice, (await log(offline.id)).length, draw, rules, sync)
    const kept = await last(offline)
    expect({
      random,
      selected,
      synced: synced.result.outcome,
      kept: kept.kind === 'draw-secondary' && kept.secondary.key,
    }).toEqual({ random: ['d', 'c'], selected: ['p', 'q'], synced: 'appended', kept: 'a' })
  })

  it('logs a drawn card as the loaded rules print it, though its deck was stored without them', async () => {
    const { ids, send, last, begun } = await accounts()
    const battle = await begun()
    // Stored with no rules loaded, the deck's cards carry only the names the device gave them and no awards.
    await send(battle, ids.Alice, deck('a', 'b', 'c'), null)
    const printed = { ...rules, secondaries: [{ key: 'c', name: 'Area Denial', awards: [award] }] } as LoadedRules
    const drawn = []
    for (const loaded of [printed, null]) {
      expect((await send(battle, ids.Alice, { kind: 'draw-secondary', secondary: card('a') }, loaded)).result.outcome).toBe('appended')
      drawn.push(await last(battle))
    }
    expect(drawn.map((command) => command.kind === 'draw-secondary' && command.secondary)).toEqual([
      { key: 'c', name: 'Area Denial', awards: [award] },
      { key: 'b', name: 'B' },
    ])
  })

  it('appends a draw or a list chosen before the opponent’s unrelated command, and nothing whose reads changed', async () => {
    const { service, ids, log, send, last, armies, begun } = await accounts()
    type Battle = Awaited<ReturnType<typeof begun>>
    /** Alice's command as she worked it out at `seq`, whatever the battle logged since. */
    const at = async (battle: Battle, seq: number, command: Command, loaded: LoadedRules | null = rules, rebase?: boolean) =>
      (await service.submit(battle.token, ids.Alice, seq, command, loaded, undefined, rebase)).result
    const draw: Command = { kind: 'draw-secondaries', secondaries: [card('a'), card('b')] }
    const dealt = async () => {
      const battle = await begun()
      await send(battle, ids.Alice, deck('a', 'b', 'c', 'd'), null)
      const seen = (await log(battle.id)).length
      // Bob repairs his own deck, which the draw from Alice's never reads.
      await send(battle, ids.Bob, deck('p', 'q'), null)
      return { battle, seen }
    }
    const drew = await dealt()
    const rebased = await at(drew.battle, drew.seen, draw)
    const hand = await last(drew.battle)
    // A second device sending the same draw from the same moment meets the hand the first one drew.
    const again = await at(drew.battle, drew.seen, draw)
    const held = await dealt()
    const before = await log(held.battle.id)
    const unrebased = await at(held.battle, held.seen, draw, rules, false)
    const sync = { operationId: randomUUID(), fingerprint: 'd'.repeat(64), recordedAt: Date.now() }
    const synced = (await service.submit(held.battle.token, ids.Alice, held.seen, draw, rules, sync)).result
    const setup = await armies()
    const chose = (await log(setup.id)).length
    await send(setup, ids.Bob, { kind: 'set-painted', painted: false }, null)
    const attached = await at(setup, chose, builtRoster('Necrons', ['Immortals']), null)
    const listed = await last(setup)
    const changed = (await log(setup.id)).length
    await send(setup, ids.Bob, builtRoster('Orks', ['Nobz']), null)
    // Alice chose against Bob's earlier list, so her choice no longer means what she saw.
    const unseen = await at(setup, changed, builtRoster('Necrons', ['Lychguard']), null)
    expect({
      rebased,
      hand: hand.kind === 'draw-secondaries' && hand.secondaries.map((secondary) => secondary.key),
      again,
      unrebased,
      synced,
      held: (await log(held.battle.id)).length - before.length,
      attached,
      listed: listed.kind === 'attach-roster' && listed.roster.text,
      unseen,
    }).toEqual({
      rebased: { outcome: 'appended', seq: drew.seen + 2 },
      hand: ['d', 'c'],
      again: { outcome: 'stale', seq: drew.seen + 2 },
      unrebased: { outcome: 'stale', seq: held.seen + 1 },
      synced: { outcome: 'stale', seq: held.seen + 1 },
      held: 0,
      attached: { outcome: 'appended', seq: chose + 2 },
      listed: 'Immortals',
      unseen: { outcome: 'stale', seq: changed + 1 },
    })
  })

  it('refuses a group some player is not in, and the commands only the server writes, before appending', async () => {
    const { service, repository, ids, log, send, armies } = await accounts()
    // A battle joins a group only during setup.
    const battle = await armies()
    const { token } = await service.groupService.createGroup(ids.Alice, {
      name: 'Tuesday games',
      description: '',
      visibility: 'public',
      admission: 'automatic',
    })
    const groupId = (await repository.groupByToken(token))!.id
    const before = await log(battle.id)
    const refused = (await send(battle, ids.Alice, { kind: 'set-battle-group', groupId })).result
    const serverOnly = async (command: Command) => refusal(send(battle, ids.Alice, command))
    expect({
      group: refused.outcome === 'refused' && refused.code,
      lock: await serverOnly({ kind: 'lock-sealed-event-rosters', sealedEventToken: randomUUID() }),
      referee: await serverOnly({ kind: 'appoint-referee', refereeId: ids.Bob }),
      log: await log(battle.id),
    }).toEqual({
      group: 'group-members-only',
      lock: { status: 403, text: 'sealed roster locks are created by the server' },
      referee: { status: 403, text: 'a referee is appointed as the battle is created' },
      log: before,
    })
    await service.groupService.joinGroup(token, ids.Bob)
    expect((await send(battle, ids.Alice, { kind: 'set-battle-group', groupId })).result.outcome).toBe('appended')
  })
})
