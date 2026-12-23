import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { freshDatabase } from '../db/testDatabase'
import { ProductOperator } from './productOperator'
import { offlineContext } from './offlineContext'
import { DEFAULT_PLAYER_DEFAULTS, type PlayerDefaults } from '../core/playerDefaults'
import { builtRoster } from '../core/battle.fixtures'
import { type Command, reduceBattle } from '../core/battle'
import { battleFoldArgs } from '../core/offlineBattle'
import { z } from 'zod'
import { eq } from 'drizzle-orm'
import { user } from '../db/authSchema'
import { commands } from '../db/schema'
import { AccountRepository } from './accountRepository'
import { ProductRepository } from './productRepository'
import { PraetoriumService } from './service'

describe.skipIf(!process.env.DATABASE_URL)('offline sync', () => {
  let fresh: Awaited<ReturnType<typeof freshDatabase>>
  beforeAll(async () => {
    fresh = await freshDatabase()
  })
  afterAll(() => fresh?.close())
  const store = () => new ProductOperator(fresh.database)
  const rowFor = (owner: string, id = randomUUID()) => ({
    id,
    userId: owner,
    name: 'Plane army',
    catalogueId: 'offline-proof',
    detachmentId: '[]',
    disposition: null,
    limit: 1_000,
    picks: '[]',
    prep: null,
    tags: '[]',
    waivedRules: '[]',
    optionalRules: '[]',
    borrowedDetachmentId: null,
    baseRosterId: null,
    visibility: 'private' as const,
    source: 'editable' as const,
    now: Date.now(),
  })
  const fingerprint = 'a'.repeat(64)
  const LARGER_GAMES: PlayerDefaults = { rosterVisibility: 'public', battleSize: 3000 }
  /** A battle the two have fielded lists for and begun, and the length of its log. */
  const begunBattle = async (operator: ProductOperator, owner: string, opponent: string) => {
    const battleId = randomUUID()
    const now = Date.now()
    await operator.createBattle({ id: battleId, token: randomUUID(), userId: owner, opponentIds: [opponent], now })
    for (const [by, command] of [
      [owner, builtRoster('Ultramarines', ['Intercessors'])],
      [opponent, builtRoster('Death Guard', ['Plague Marines'])],
      [owner, { kind: 'begin-battle', firstPlayerId: opponent }],
    ] as [string, Command][]) {
      const expectedSeq = (await operator.battleForOperator(battleId)).log.length
      expect((await operator.submit({ battleId, userId: by, expectedSeq, command, now })).result.outcome).toBe('appended')
    }
    return { battleId, begun: (await operator.battleForOperator(battleId)).log.length }
  }

  it('reports one newly applied transaction across concurrent saved-action retries', async () => {
    const operator = store()
    const owner = randomUUID()
    const id = randomUUID()
    const contexts = Array.from({ length: 2 }, () => ({ id, owner, fingerprint, createdAt: Date.now(), identifiers: {}, wrote: false }))
    await Promise.all(
      contexts.map((context) => offlineContext.run(context, () => operator.setPlayerDefaults(owner, LARGER_GAMES, Date.now()))),
    )
    expect(contexts.map((context) => offlineContext.run(context, () => offlineContext.getStore()?.applied))).toEqual(
      expect.arrayContaining([false, true]),
    )
  })

  it('acknowledges and replays a successfully sealed offline sealed event roster', async () => {
    const operator = store()
    const owner = randomUUID()
    const sealedEventToken = randomUUID()
    const row = { ...rowFor(owner), limit: 2000 }
    const id = randomUUID()
    const context = () => ({ id, owner, fingerprint, createdAt: Date.now(), identifiers: {}, wrote: false })
    await operator.saveRoster(row)
    await operator.sealedEventCommand(
      {
        op: 'create',
        id: randomUUID(),
        token: sealedEventToken,
        eventId: randomUUID(),
        eventToken: sealedEventToken,
        ownerId: owner,
        ownerPlays: true,
        name: 'Offline sealed event',
        description: '',
        visibility: 'private',
        admission: 'automatic',
        playerLimit: 2,
        format: '1v1',
        rosterLimit: 2000,
        now: row.now,
      },
      z.null(),
    )
    const command = {
      op: 'submit',
      token: sealedEventToken,
      eventToken: sealedEventToken,
      ownerId: owner,
      userId: owner,
      rosterId: row.id,
      rosterName: row.name,
      rosterLimit: row.limit,
      rosterUpdatedAt: row.now,
      now: row.now,
      snapshot: JSON.stringify({
        name: row.name,
        text: row.name,
        built: {
          catalogueId: 'test',
          revision: 'test',
          limit: 2000,
          detachment: null,
          disposition: null,
          detachmentIds: [],
          waivedRules: [],
          picks: [],
          units: [{ key: 'lord', name: 'Lord', points: 80, models: 1, group: 'character', warlord: true }],
        },
      }),
    }
    const result = await offlineContext.run(context(), () =>
      operator.sealedEventCommand(command, z.object({ outcome: z.literal('sealed') })),
    )
    const retry = await offlineContext.run(context(), () =>
      operator.sealedEventCommand(command, z.object({ outcome: z.literal('sealed') })),
    )
    expect({
      result,
      retry,
      receipt: (await operator.syncReceipt(id, owner, fingerprint))?.outcome,
      snapshot: (await operator.sealedEventRosters(sealedEventToken, owner))?.entry.rosterSnapshot,
    }).toEqual({ result: { outcome: 'sealed' }, retry: { outcome: 'sealed' }, receipt: 'applied', snapshot: command.snapshot })
  })

  it('acknowledges a notification opt-out and retains its saved value on retry', async () => {
    const operator = store()
    const owner = randomUUID()
    const id = randomUUID()
    const context = () => ({ id, owner, fingerprint, createdAt: Date.now(), identifiers: {}, wrote: false })
    await operator.setPushEnabled(owner, true, Date.now())
    const first = await offlineContext.run(context(), () => operator.setPushEnabled(owner, false, Date.now()))
    const retry = await offlineContext.run(context(), () => operator.setPushEnabled(owner, false, Date.now()))
    expect({
      first,
      retry,
      enabled: await operator.pushEnabled(owner),
      receipt: (await operator.syncReceipt(id, owner, fingerprint))?.outcome,
    }).toEqual({ first: false, retry: false, enabled: false, receipt: 'applied' })
  })

  it('commits offline battle creation and its receipt together', async () => {
    const operator = store()
    const owner = randomUUID()
    const id = randomUUID()
    const battleId = randomUUID()
    await offlineContext.run({ id, owner, fingerprint, createdAt: Date.now(), identifiers: {}, wrote: false }, () =>
      operator.createBattle({
        id: battleId,
        token: randomUUID(),
        userId: owner,
        opponentIds: [randomUUID()],
        now: Date.now(),
        initialCommands: [
          {
            kind: 'configure-battle',
            limit: null,
            missionPackId: null,
            terrainLayoutId: null,
            twistId: null,
            clockLimitMinutes: null,
          },
        ],
      }),
    )
    expect((await operator.syncReceipt(id, owner, fingerprint))?.outcome).toBe('applied')
  })

  it('replays a roster save after a lost response without changing its version', async () => {
    const operator = store()
    const owner = randomUUID()
    const row = rowFor(owner)
    const input = { row: JSON.stringify(row), operationId: randomUUID(), fingerprint, expectedVersion: null, deleted: false }
    const first = await operator.syncRoster(input)
    expect({ first, retry: await operator.syncRoster(input) }).toEqual({
      first: { outcome: 'applied', version: row.now, deleted: false, lifecycle: 'created' },
      retry: { outcome: 'applied', version: row.now, deleted: false, lifecycle: null },
    })
  })
  it('reports one lifecycle change for concurrent roster creation retries', async () => {
    const operator = store()
    const owner = randomUUID()
    const row = rowFor(owner)
    const input = { row: JSON.stringify(row), operationId: randomUUID(), fingerprint, expectedVersion: null, deleted: false }
    const results = await Promise.all([operator.syncRoster(input), operator.syncRoster(input)])
    expect({
      created: results.filter((result) => result.outcome === 'applied' && result.lifecycle === 'created').length,
      retried: results.filter((result) => result.outcome === 'applied' && result.lifecycle === null).length,
    }).toEqual({ created: 1, retried: 1 })
  })
  it('does not count ordinary synced edits as new rosters', async () => {
    const operator = store()
    const owner = randomUUID()
    const row = rowFor(owner)
    await operator.saveRoster(row)
    expect(
      await operator.syncRoster({
        row: JSON.stringify({ ...row, name: 'Edited army', now: row.now + 1 }),
        operationId: randomUUID(),
        fingerprint,
        expectedVersion: row.now,
        deleted: false,
      }),
    ).toEqual({ outcome: 'applied', version: row.now + 1, deleted: false, lifecycle: null })
  })
  it('counts a synced deletion once and retains its version on retry', async () => {
    const operator = store()
    const owner = randomUUID()
    const row = rowFor(owner)
    const input = {
      row: JSON.stringify({ ...row, now: row.now + 1 }),
      operationId: randomUUID(),
      fingerprint,
      expectedVersion: row.now,
      deleted: true,
    }
    await operator.saveRoster(row)
    const first = await operator.syncRoster(input)
    expect({ first, retry: await operator.syncRoster(input), roster: await operator.roster(row.id) }).toEqual({
      first: { outcome: 'applied', version: row.now + 1, deleted: true, lifecycle: 'deleted' },
      retry: { outcome: 'applied', version: row.now + 1, deleted: true, lifecycle: null },
      roster: undefined,
    })
  })
  it('does not count deletion of a roster that was never synced', async () => {
    const operator = store()
    const owner = randomUUID()
    const row = rowFor(owner)
    expect(
      await operator.syncRoster({ row: JSON.stringify(row), operationId: randomUUID(), fingerprint, expectedVersion: null, deleted: true }),
    ).toEqual({ outcome: 'applied', version: row.now, deleted: true, lifecycle: null })
  })
  it('refuses competing roster versions and preserves the accepted edit', async () => {
    const operator = store()
    const owner = randomUUID()
    const row = rowFor(owner)
    await operator.saveRoster(row)
    const input = {
      row: JSON.stringify({ ...row, name: 'First device', now: row.now + 1 }),
      operationId: randomUUID(),
      fingerprint,
      expectedVersion: row.now,
      deleted: false,
    }
    await operator.syncRoster(input)
    const stale = await operator.syncRoster({ ...input, row: JSON.stringify({ ...row, name: 'Other device' }), operationId: randomUUID() })
    expect({ stale, name: (await operator.roster(row.id))?.name }).toEqual({
      stale: { outcome: 'conflict', cause: 'stale', message: 'This roster changed on another device.' },
      name: 'First device',
    })
  })
  it('retains a roster deletion tombstone against an offline recreation', async () => {
    const operator = store()
    const owner = randomUUID()
    const row = rowFor(owner)
    await operator.saveRoster(row)
    const input = { row: JSON.stringify(row), operationId: randomUUID(), fingerprint, expectedVersion: row.now, deleted: true }
    await operator.syncRoster(input)
    expect(await operator.syncRoster({ ...input, operationId: randomUUID(), expectedVersion: null, deleted: false })).toMatchObject({
      outcome: 'conflict',
      cause: 'deleted',
    })
  })
  it('rejects reuse of a roster operation identity for different contents', async () => {
    const operator = store()
    const owner = randomUUID()
    const row = rowFor(owner)
    const input = { row: JSON.stringify(row), operationId: randomUUID(), fingerprint, expectedVersion: null, deleted: false }
    await operator.syncRoster(input)
    await expect(operator.syncRoster({ ...input, fingerprint: 'b'.repeat(64) })).rejects.toThrow('Operation ID reused')
  })
  it('keeps deferred friendship writes and their retry receipts in one transaction', async () => {
    const operator = store()
    const owner = randomUUID()
    const friend = randomUUID()
    const id = randomUUID()
    const context = () => ({ id, owner, fingerprint, createdAt: Date.now(), identifiers: {}, wrote: false })
    const first = await offlineContext.run(context(), () => operator.requestFriend(owner, friend, Date.now()))
    const retry = await offlineContext.run(context(), () => operator.requestFriend(owner, friend, Date.now() + 1))
    expect({
      first,
      retry,
      receipt: (await operator.syncReceipt(id, owner, fingerprint))?.outcome,
      rows: (await operator.friendshipsByUser(owner)).length,
    }).toEqual({ first: true, retry: true, receipt: 'applied', rows: 1 })
  })
  it('records expired deferred actions as a definite failure without a product write', async () => {
    const operator = store()
    const owner = randomUUID()
    await expect(
      offlineContext.run(
        { id: randomUUID(), owner, fingerprint, createdAt: Date.now() - 91 * 24 * 60 * 60_000, identifiers: {}, wrote: false },
        () => operator.setPlayerDefaults(owner, LARGER_GAMES, Date.now()),
      ),
    ).rejects.toThrow('expired')
    expect(await operator.playerDefaults(owner)).toEqual(DEFAULT_PLAYER_DEFAULTS)
  })
  it('replays an offline battle command after another device advances the log', async () => {
    const operator = store()
    const owner = randomUUID()
    const opponent = randomUUID()
    const battleId = randomUUID()
    const battleToken = randomUUID()
    const now = Date.now()
    await operator.createBattle({ id: battleId, token: battleToken, userId: owner, opponentIds: [opponent], now })
    const input = {
      battleId,
      userId: owner,
      expectedSeq: 0,
      command: { kind: 'set-setup-step' as const, step: 1 },
      now,
      operationId: randomUUID(),
      fingerprint,
      recordedAt: now - 1_000,
    }
    const first = await operator.submit(input)
    await operator.submit({ battleId, userId: opponent, expectedSeq: 1, command: { kind: 'set-setup-step', step: 2 }, now })
    const retry = await operator.submit(input)
    expect({ first: first.result, retry: retry.result, applied: [first.applied, retry.applied], length: retry.log.length }).toEqual({
      first: { outcome: 'appended', seq: 1 },
      retry: { outcome: 'appended', seq: 1 },
      applied: [true, false],
      length: 2,
    })
  })
  it('appends an offline exempt command point gain once and acknowledges its retry without gaining it again', async () => {
    const operator = store()
    const owner = randomUUID()
    const opponent = randomUUID()
    const now = Date.now()
    const { battleId, begun } = await begunBattle(operator, owner, opponent)
    const input = {
      battleId,
      userId: owner,
      expectedSeq: begun,
      command: { kind: 'adjust-cp' as const, delta: 2, exempt: true as const },
      now,
      operationId: randomUUID(),
      fingerprint,
      recordedAt: now,
    }
    const first = await operator.submit(input)
    const retry = await operator.submit(input)
    const { log } = await operator.battleForOperator(battleId)
    expect({
      first: first.result,
      retry: retry.result,
      applied: [first.applied, retry.applied],
      appended: log.slice(begun).map(({ seq, by, command, operationId }) => ({ seq, by, command, operationId })),
    }).toEqual({
      first: { outcome: 'appended', seq: begun + 1 },
      retry: { outcome: 'appended', seq: begun + 1 },
      applied: [true, false],
      appended: [{ seq: begun + 1, by: owner, command: { kind: 'adjust-cp', delta: 2, exempt: true }, operationId: input.operationId }],
    })
    // A new offline gain that arrives without its fingerprint is refused before it appends, rather than stored unmatchable.
    await expect(operator.submit({ ...input, expectedSeq: begun + 1, operationId: randomUUID(), fingerprint: undefined })).rejects.toThrow(
      'Invalid battle command',
    )
    expect((await operator.battleForOperator(battleId)).log).toEqual(log)
  })
  it('acknowledges a retry that a rolled-back server parses without an optional field the newer one stored', async () => {
    const operator = store()
    const [owner, opponent] = [randomUUID(), randomUUID()]
    const now = Date.now()
    const { battleId, begun } = await begunBattle(operator, owner, opponent)
    const input = {
      battleId,
      userId: owner,
      expectedSeq: begun,
      command: { kind: 'adjust-cp' as const, delta: 1 },
      now,
      operationId: randomUUID(),
      fingerprint,
      recordedAt: now,
    }
    await operator.submit(input)
    // A newer release stored the command with an optional field this server's schema strips, as `claim` was to the release
    // before it, and fingerprinted the input with that field in it. Its acknowledgement was lost, and production rolled back.
    const key = JSON.stringify([battleId, begun + 1])
    const [row] = await fresh.database.select().from(commands).where(eq(commands.key, key))
    await fresh.database
      .update(commands)
      .set({ body: JSON.stringify({ ...JSON.parse(row!.body), claimedRule: 'Rule a later release knows' }) })
      .where(eq(commands.key, key))
    // So this server's schema strips the field from the device's retry too, and fingerprints what is left.
    const retry = await operator.submit({ ...input, fingerprint: 'b'.repeat(64) })
    const { log } = await operator.battleForOperator(battleId)
    expect({ retry: retry.result, applied: retry.applied, length: log.length }).toEqual({
      retry: { outcome: 'appended', seq: begun + 1 },
      applied: false,
      length: begun + 1,
    })
    // An operation ID the device reuses for another command is still refused.
    await expect(operator.submit({ ...input, command: { kind: 'adjust-cp', delta: 2 }, fingerprint: 'c'.repeat(64) })).rejects.toThrow(
      'Operation ID reused',
    )
  })
  it('reports one new application across concurrent battle-command retries', async () => {
    const operator = store()
    const owner = randomUUID()
    const opponent = randomUUID()
    const battleId = randomUUID()
    const now = Date.now()
    await operator.createBattle({ id: battleId, token: randomUUID(), userId: owner, opponentIds: [opponent], now })
    const input = {
      battleId,
      userId: owner,
      expectedSeq: 0,
      command: { kind: 'set-setup-step' as const, step: 1 },
      now,
      operationId: randomUUID(),
      fingerprint,
      recordedAt: now,
    }
    const results = await Promise.all([operator.submit(input), operator.submit(input)])
    expect(results.map(({ applied }) => applied).sort((left, right) => Number(left) - Number(right))).toEqual([false, true])
  })
  it('acknowledges the queued replay of a connected command whose answer was lost, unless the device resolved it differently or another device got in first', async () => {
    const operator = store()
    const service = new PraetoriumService(
      new ProductRepository(new AccountRepository(fresh.database), operator),
      () => Date.now(),
      () => 0,
    )
    const [owner, opponent] = [randomUUID(), randomUUID()]
    const now = new Date()
    await fresh.database
      .insert(user)
      .values(
        [owner, opponent].map((id) => ({ id, name: id, email: `${id}@example.com`, emailVerified: true, createdAt: now, updatedAt: now })),
      )
    const { battle } = await operator.createBattle({
      id: randomUUID(),
      token: randomUUID(),
      userId: owner,
      opponentIds: [opponent],
      now: Date.now(),
    })
    for (const [by, command] of [
      [owner, builtRoster('Necrons', ['Warriors'])],
      [opponent, builtRoster('Orks', ['Boyz'])],
    ] as [string, Command][])
      await operator.submit({
        battleId: battle.id,
        userId: by,
        expectedSeq: (await operator.battleForOperator(battle.id)).log.length,
        command,
        now: Date.now(),
      })
    const prep = (
      playerId: string,
      primary: Extract<Command, { kind: 'set-prep' }>['primary'] = { key: 'punishment', name: 'Punishment', selection: 'punishment' },
    ): Command => ({
      kind: 'set-prep',
      playerId,
      primary,
      secondaries: [],
      stratagems: [],
      secondaryMode: 'fixed',
    })
    // The device sends its mission cards connected; the service takes them, but the answer never reaches the device.
    const operationId = randomUUID()
    const connected = await service.submitWithWorkspace(battle.token, owner, 2, prep(owner), null, undefined, true, operationId)
    // So the device queued its own copy under the same ID, and replays it once the player is back.
    const replay = (expectedSeq: number, id: string, command = prep(owner)) =>
      service.submitWithWorkspace(battle.token, owner, expectedSeq, command, null, {
        operationId: id,
        fingerprint: 'c'.repeat(64),
        recordedAt: Date.now(),
      })
    const replayed = await replay(2, operationId)
    // A copy the device resolved to other cards is not the command the log holds, so the player reviews it.
    const diverged = await replay(2, operationId, prep(owner, { key: 'scorched-earth', name: 'Scorched Earth' }))
    // Another device's command lands first, so a queued command it never saw is a conflict to review.
    await operator.submit({ battleId: battle.id, userId: opponent, expectedSeq: 3, command: prep(opponent), now: Date.now() })
    const competing = await replay(3, randomUUID())
    const { log } = await operator.battleForOperator(battle.id)
    expect({
      connected: connected.result,
      replayed: replayed.result,
      applied: replayed.applied,
      diverged: diverged.result,
      competing: competing.result,
      preps: log.filter((entry) => entry.command.kind === 'set-prep').map((entry) => entry.by),
    }).toEqual({
      connected: { outcome: 'appended', seq: 3 },
      replayed: { outcome: 'appended', seq: 3 },
      applied: false,
      diverged: { outcome: 'stale', seq: 3 },
      competing: { outcome: 'stale', seq: 4 },
      preps: [owner, opponent],
    })
  })
  it('acknowledges the queued replay of a connected army attach whose answer was lost', async () => {
    const operator = store()
    const service = new PraetoriumService(
      new ProductRepository(new AccountRepository(fresh.database), operator),
      () => Date.now(),
      () => 0,
    )
    const [owner, opponent] = [randomUUID(), randomUUID()]
    const now = new Date()
    await fresh.database
      .insert(user)
      .values(
        [owner, opponent].map((id) => ({ id, name: id, email: `${id}@example.com`, emailVerified: true, createdAt: now, updatedAt: now })),
      )
    const { battle } = await operator.createBattle({
      id: randomUUID(),
      token: randomUUID(),
      userId: owner,
      opponentIds: [opponent],
      now: Date.now(),
    })
    // The device's copy of the list, fielded from what it saved and without what only the service freezes.
    const army = builtRoster('Necrons', ['Warriors']) as Extract<Command, { kind: 'attach-roster' }>
    const onDevice: Command = {
      ...army,
      roster: {
        ...army.roster,
        reminders: [],
        built: { ...army.roster.built!, units: army.roster.built!.units.map((unit) => ({ ...unit, note: 'Hold the left flank' })) },
      },
    }
    // The service fields it connected with what it froze from its own reads: the simulator's freeze, the pick limits, the
    // player's alerts as it holds them, the saved list's waivers and, for a referee's list, no notes. The answer never
    // reaches the device.
    const fielded: Command = {
      ...army,
      roster: {
        ...army.roster,
        frozenCombat: { table: [], units: { u0: '{}' } },
        reminders: [
          {
            key: 'reanimation',
            ability: 'Reanimation Protocols',
            description: 'Reanimate',
            unit: { index: 0, name: 'Warriors' },
            timings: [{ moment: 'phase-start', phase: 'command', turn: 'your-turn' }],
          },
        ],
        remindersEnabled: false,
        // Pick limits, which a device on a bundle from before them never freezes.
        built: {
          ...army.roster.built!,
          waivedRules: ['warlord'],
          choiceLimits: [{ rule: 'Command Protocols', allActive: 'Dynastic Agents' }],
        },
      },
    }
    const operationId = randomUUID()
    const connected = await service.submitWithWorkspace(battle.token, owner, 0, fielded, null, undefined, true, operationId)
    // So the device queued its own copy under the same ID, and replays it once the player is back.
    const replayed = await service.submitWithWorkspace(battle.token, owner, 0, onDevice, null, {
      operationId,
      fingerprint: 'c'.repeat(64),
      recordedAt: Date.now(),
    })
    // A copy that fields other units is another list, so the player reviews it.
    const other = builtRoster('Necrons', ['Immortals']) as Extract<Command, { kind: 'attach-roster' }>
    const changed = await service.submitWithWorkspace(battle.token, owner, 0, other, null, {
      operationId,
      fingerprint: 'd'.repeat(64),
      recordedAt: Date.now(),
    })
    const { log } = await operator.battleForOperator(battle.id)
    expect({
      connected: connected.result,
      replayed: replayed.result,
      applied: replayed.applied,
      changed: changed.result,
      length: log.length,
    }).toEqual({
      connected: { outcome: 'appended', seq: 1 },
      replayed: { outcome: 'appended', seq: 1 },
      applied: false,
      changed: { outcome: 'stale', seq: 1 },
      length: 1,
    })
  })
  it('refuses a pick past its frozen limit pressed live or connected, and appends and marks it synced from a queue', async () => {
    const operator = store()
    const service = new PraetoriumService(
      new ProductRepository(new AccountRepository(fresh.database), operator),
      () => Date.now(),
      () => 0,
    )
    const [owner, opponent] = [randomUUID(), randomUUID()]
    const now = new Date()
    await fresh.database
      .insert(user)
      .values(
        [owner, opponent].map((id) => ({ id, name: id, email: `${id}@example.com`, emailVerified: true, createdAt: now, updatedAt: now })),
      )
    const { battle } = await operator.createBattle({
      id: randomUUID(),
      token: randomUUID(),
      userId: owner,
      opponentIds: [opponent],
      now: Date.now(),
    })
    // Blessings of Khorne, two options as each battle round begins, frozen as the service freezes them.
    const army = builtRoster('World Eaters', ['Berzerkers']) as Extract<Command, { kind: 'attach-roster' }>
    const blessings = {
      rule: 'Blessings of Khorne',
      selection: {
        choose: 2,
        at: [{ moment: 'round-start' as const, phase: null, turn: 'either' as const }],
        repeat: 'free' as const,
        lasts: 'battle-round' as const,
      },
    }
    const press = (option: string, alongside?: string[]): Command => ({
      kind: 'use-army-choice',
      rule: 'Blessings of Khorne',
      option,
      ...(alongside ? { alongside } : {}),
    })
    for (const [by, command] of [
      [owner, { ...army, roster: { ...army.roster, built: { ...army.roster.built!, choiceLimits: [blessings] } } }],
      [opponent, builtRoster('Orks', ['Boyz'])],
      [owner, { kind: 'begin-battle', firstPlayerId: owner }],
      [owner, press('Rage')],
      [owner, press('Fury', ['Rage'])],
    ] as [string, Command][])
      expect(
        (
          await operator.submit({
            battleId: battle.id,
            userId: by,
            expectedSeq: (await operator.battleForOperator(battle.id)).log.length,
            command,
            now: Date.now(),
          })
        ).result.outcome,
      ).toBe('appended')
    // A third at once, which the limit refuses where the player presses it and accepts from a device's queue.
    const third = press('Wrath', ['Rage', 'Fury'])
    const live = await service.submit(battle.token, owner, 5, third)
    const connected = await service.submit(battle.token, owner, 5, third, null, undefined, true, randomUUID())
    const operated = await operator.submit({ battleId: battle.id, userId: owner, expectedSeq: 5, command: third, now: Date.now() })
    const refusedLength = (await operator.battleForOperator(battle.id)).log.length
    const queued = await service.submit(battle.token, owner, 5, third, null, {
      operationId: randomUUID(),
      fingerprint: 'c'.repeat(64),
      recordedAt: Date.now(),
    })
    const { seats, log } = await operator.battleForOperator(battle.id)
    const folded = reduceBattle(...battleFoldArgs(seats, log)).players.find((player) => player.id === owner)!
    const refused = {
      outcome: 'refused',
      code: 'pick-limit',
      reason: 'Blessings of Khorne can’t pick that many options at once. Update Praetorium if it still offers this pick',
    }
    expect({
      live: live.result,
      connected: connected.result,
      operated: operated.result,
      refusedLength,
      queued: queued.result,
      marks: folded.choiceUses.map((use) => [use.option, use.overLimit]),
    }).toEqual({
      live: refused,
      connected: refused,
      operated: refused,
      refusedLength: 5,
      queued: { outcome: 'appended', seq: 6 },
      marks: [
        ['Rage', undefined],
        ['Fury', undefined],
        ['Wrath', 'at-once'],
      ],
    })
  })
  it('does not rebase an offline battle command onto an opponent’s newer turn', async () => {
    const operator = store()
    const owner = randomUUID()
    const opponent = randomUUID()
    const battleId = randomUUID()
    const now = Date.now()
    await operator.createBattle({ id: battleId, token: randomUUID(), userId: owner, opponentIds: [opponent], now })
    await operator.submit({ battleId, userId: opponent, expectedSeq: 0, command: { kind: 'set-setup-step', step: 1 }, now })
    const answer = await operator.submit({
      battleId,
      userId: owner,
      expectedSeq: 0,
      command: { kind: 'set-setup-step', step: 2 },
      now,
      operationId: randomUUID(),
      fingerprint,
      recordedAt: now,
    })
    expect(answer.result).toEqual({ outcome: 'stale', seq: 1 })
  })
})
