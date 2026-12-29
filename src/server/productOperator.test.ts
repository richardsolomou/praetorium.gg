import { describe, expect, it, vi } from 'vitest'
import type { Command } from '../core/battle'
import type { AppDatabase } from '../db/database'
import { callProduct } from './product/dispatch'
import { ProductOperator } from './productOperator'
import { offlineContext } from './offlineContext'

vi.mock('./product/dispatch', () => ({ callProduct: vi.fn() }))

/** An operator whose procedure calls reach `request`, which answers with the procedure's result. */
function operatorFor(request: (name: string, args: unknown[]) => Promise<unknown>) {
  vi.mocked(callProduct).mockImplementation((_database, _publish, name, args) => request(name, args))
  // A stand-in the operator only hands to `callProduct`, which is mocked above, so no database method is ever reached.
  // eslint-disable-next-line typescript/no-unsafe-class-instance-assignment
  return new ProductOperator({} as AppDatabase)
}

/** A roster as the database stores it, before the archived column. */
const storedRoster = {
  id: 'roster',
  userId: 'user',
  name: 'Army',
  automaticName: false,
  catalogueId: 'cat',
  detachmentId: '[]',
  disposition: null,
  limit: 1000,
  pointsBudget: null,
  picks: '[]',
  prep: null,
  tags: '[]',
  waivedRules: '[]',
  optionalRules: '[]',
  borrowedDetachmentId: null,
  baseRosterId: null,
  locked: false,
  copiedFromRosterId: null,
  visibility: 'private',
  source: 'editable',
  createdAt: 1,
  updatedAt: 2,
}

it.each([true, false])('retains whether this transaction applied the saved action (%s)', async (applied) => {
  const defaults = { rosterVisibility: 'private', battleSize: 1000 } as const
  const request = vi.fn(async (_name: string, _args: unknown[]) => ({ result: defaults, applied }))
  const operator = operatorFor(request)
  const context = { id: crypto.randomUUID(), owner: 'player', fingerprint: 'a'.repeat(64), createdAt: 1, identifiers: {}, wrote: false }
  const result = await offlineContext.run(context, () => operator.setPlayerDefaults('player', defaults, 1))
  expect({ result, applied: offlineContext.run(context, () => offlineContext.getStore()?.applied) }).toEqual({ result: defaults, applied })
})

it.each<[string, (operator: ProductOperator) => Promise<unknown>, unknown[], unknown]>([
  ['account deletion', (operator) => operator.deleteUserData('user-1'), ['delete_user_data', ['user-1']], undefined],
  ['a home roster page', (operator) => operator.homeRostersByUser('user-1'), ['home_rosters_by_user', ['user-1']], { count: 0, rows: [] }],
  [
    'the requested roster IDs of an owner',
    (operator) => operator.rostersByIds('user-1', ['first', 'second']),
    ['rosters_by_ids', ['user-1', ['first', 'second']]],
    [],
  ],
])('asks the database for %s through one procedure', async (_, ask, called, answer) => {
  const request = vi.fn(async (_name: string, _args: unknown[]) => answer)
  expect(await ask(operatorFor(request))).toEqual(answer)
  expect(request.mock.calls).toEqual([called])
})

it('reads compact roster summaries without requiring picks or preparation data', async () => {
  const summary = {
    id: 'roster-1',
    name: 'Army',
    automaticName: true,
    catalogueId: 'faction',
    detachmentId: '[]',
    disposition: null,
    limit: 2000,
    pointsBudget: null,
    waivedRules: '[]',
    optionalRules: '[]',
    borrowedDetachmentId: null,
    baseRosterId: 'roster-0',
    locked: false,
    visibility: 'private',
    source: 'editable',
    createdAt: 1,
    updatedAt: 2,
    unitCount: 2,
  }
  const request = vi.fn(async (_name: string, _args: unknown[]) => [summary])
  const operator = operatorFor(request)
  expect(await operator.rosterSummariesByUser('user-1')).toEqual([
    { ...summary, archived: false, sharingDeclined: false, printedDefaults: false },
  ])
  expect(request.mock.calls[0]).toEqual(['roster_summaries_by_user', ['user-1']])
})

it.each([
  [null, false],
  [false, false],
  [true, true],
])('reads a stored archived value of %s as %s', async (stored, archived) => {
  const operator = operatorFor(async () => ({ ...storedRoster, archived: stored }))
  expect((await operator.roster('roster'))?.archived).toBe(archived)
})

describe('battle submission refusals', () => {
  const snapshot = {
    battle: { id: 'battle-1', token: 'token-1', createdAt: 0 },
    seats: [
      { id: 'alice', side: 0, automated: false },
      { id: 'bob', side: 1, automated: false },
    ],
    log: [],
  }
  const product = (reason: string) => {
    const request = vi.fn(async (name: string, _args: unknown[]) =>
      name === 'battle_for_operator' ? snapshot : { result: { outcome: 'refused', reason }, log: snapshot.log },
    )
    return { request, operator: operatorFor(request) }
  }
  const input = (command: Command) => ({ battleId: 'battle-1', userId: 'alice', expectedSeq: 0, command, now: 0 })

  it('appends against a battle the caller already read without reading it again', async () => {
    const { operator, request } = product('the battle is not running')
    await operator.submit({ ...input({ kind: 'advance' }), snapshot })
    expect(request.mock.calls.map(([name]) => name)).toEqual(['submit_battle'])
  })

  it('codes a domain refusal from the log the product database refused it against', async () => {
    const { operator } = product('the battle is not running')
    expect((await operator.submit(input({ kind: 'advance' }))).result).toEqual({
      outcome: 'refused',
      code: 'battle-not-running',
      reason: 'the battle is not running',
    })
  })

  it('sends a rules refusal message to the product database and keeps its code', async () => {
    const { operator, request } = product('choose a deployment')
    const { result } = await operator.submit(input({ kind: 'set-setup-step', step: 1 }), () => ({
      code: 'missing-deployment',
      message: 'choose a deployment',
    }))
    expect([request.mock.calls[1]![1].at(-1), result]).toEqual([
      'choose a deployment',
      { outcome: 'refused', code: 'missing-deployment', reason: 'choose a deployment' },
    ])
  })

  it('marks a refusal this release cannot reproduce as unclassified', async () => {
    const { operator } = product('a rule from another release')
    expect((await operator.submit(input({ kind: 'set-setup-step', step: 1 }))).result).toEqual({
      outcome: 'refused',
      code: 'unclassified',
      reason: 'a rule from another release',
    })
  })
})

describe('an answer carrying fields added after this build', () => {
  const later = { fieldFromALaterRelease: 1 }
  const discovery = {
    audience: 'public',
    viewerId: null,
    sort: 'updated-desc',
    catalogueIds: null,
    detachmentIds: null,
    before: null,
    limit: 24,
  } as const

  it.each<[string, unknown, (operator: ProductOperator) => Promise<unknown>, unknown]>([
    ['a roster', { ...storedRoster, ...later }, async (operator) => (await operator.roster('roster'))?.name, 'Army'],
    [
      'a battle',
      {
        battle: { id: 'battle-1', token: 'token-1', createdAt: 0, ...later },
        seats: [{ id: 'alice', side: 0, automated: false, ...later }],
        log: [{ seq: 1, by: 'alice', at: 0, command: { kind: 'advance' }, ...later }],
        ...later,
      },
      async (operator) => (await operator.battleForOperator('battle-1')).log[0]?.seq,
      1,
    ],
    [
      'product stats',
      [{ userId: 'user', rosterCount: 1, battleCount: 0, friendCount: 0, ...later }],
      async (operator) => (await operator.productStats(['user'])).get('user')?.rosterCount,
      1,
    ],
    [
      'onboarding',
      { tasks: [], facts: { roster: true, friend: false, battle: false, ...later } },
      async (operator) => (await operator.onboardingProgress('user')).completedTasks,
      ['roster'],
    ],
    [
      'player defaults',
      { rosterVisibility: 'private', battleSize: 1000, ...later },
      async (operator) => (await operator.playerDefaults('user')).battleSize,
      1000,
    ],
    [
      'a roster discovery cursor',
      { rows: [], total: 0, nextCursor: { at: 1, id: 'roster', ...later } },
      async (operator) => (await operator.discoverRosters(discovery)).nextCursor?.id,
      'roster',
    ],
  ])('still reads as %s', async (_, answer, read, expected) => {
    expect(await read(operatorFor(async () => answer))).toEqual(expected)
  })
})

it.each([true, undefined])('passes on whether a save starts each choice on its printed default (%s)', async (printedDefaults) => {
  const request = vi.fn(async (_name: string, _args: unknown[]) => ({ outcome: 'inserted', revision: 'roster-1:1', updatedAt: 1 }))
  const operator = operatorFor(request)
  await operator.saveRoster({
    id: 'roster-1',
    userId: 'user-1',
    name: 'Army',
    catalogueId: 'necrons',
    detachmentId: null,
    disposition: null,
    limit: 2000,
    picks: '[]',
    prep: null,
    tags: '[]',
    waivedRules: '[]',
    visibility: 'private',
    source: 'editable',
    now: 1,
    printedDefaults,
  })
  expect(JSON.parse(request.mock.calls[0]![1][0] as string).printedDefaults).toBe(printedDefaults)
})
