import { describe, expect, it, vi } from 'vitest'
import type { Command } from '../core/battle'
import type { AppDatabase } from '../db/database'
import { callProduct } from './product/dispatch'
import { ProductOperator } from './productOperator'
import { offlineContext } from './offlineContext'

vi.mock('./product/dispatch', () => ({ callProduct: vi.fn() }))

/** An operator whose procedure calls reach `request` as `/call/<name>` with the arguments as the JSON body. */
function operatorFor(request: (url: URL, init: RequestInit) => Promise<Response>) {
  vi.mocked(callProduct).mockImplementation((_database, _publish, name, args) =>
    request(new URL(`https://product.test/call/${name}`), { body: JSON.stringify(args) }),
  )
  return new ProductOperator({} as AppDatabase)
}

it.each([true, false])('retains whether this transaction applied the saved action (%s)', async (applied) => {
  const defaults = { rosterVisibility: 'private', battleSize: 1000 } as const
  const request = vi.fn(async () => Response.json(JSON.stringify({ result: JSON.stringify(JSON.stringify(defaults)), applied })))
  const operator = operatorFor(request)
  const context = { id: crypto.randomUUID(), owner: 'player', fingerprint: 'a'.repeat(64), createdAt: 1, identifiers: {}, wrote: false }
  const result = await offlineContext.run(context, () => operator.setPlayerDefaults('player', defaults, 1))
  expect({ result, applied: offlineContext.run(context, () => offlineContext.getStore()?.applied) }).toEqual({ result: defaults, applied })
})

it('sends account deletion to the selected database', async () => {
  const request = vi.fn(async () => new Response(null, { status: 200 }))
  const operator = operatorFor(request)
  await operator.deleteUserData('user-1')
  const [url, init] = request.mock.calls[0] as unknown as [URL, RequestInit]
  expect(url.pathname).toBe('/call/delete_user_data')
  expect(init.body).toBe('["user-1"]')
})

it('reads a bounded home roster page through the operator procedure', async () => {
  const request = vi.fn(async () => Response.json(JSON.stringify({ count: 0, rows: [] })))
  const operator = operatorFor(request)
  expect(await operator.homeRostersByUser('user-1')).toEqual({ count: 0, rows: [] })
  const [url, init] = request.mock.calls[0] as unknown as [URL, RequestInit]
  expect(url.pathname).toBe('/call/home_rosters_by_user')
  expect(init.body).toBe('["user-1"]')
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
  const request = vi.fn(async () => Response.json(JSON.stringify([summary])))
  const operator = operatorFor(request)
  expect(await operator.rosterSummariesByUser('user-1')).toEqual([
    { ...summary, archived: false, sharingDeclined: false, printedDefaults: false },
  ])
  const [url, init] = request.mock.calls[0] as unknown as [URL, RequestInit]
  expect([url.pathname, init.body]).toEqual(['/call/roster_summaries_by_user', '["user-1"]'])
})

it.each([
  [null, false],
  [false, false],
  [true, true],
])('reads a stored archived value of %s as %s', async (stored, archived) => {
  const row = {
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
    archived: stored,
    copiedFromRosterId: null,
    visibility: 'private',
    source: 'editable',
    createdAt: 1,
    updatedAt: 2,
  }
  const request = vi.fn(async () => Response.json(JSON.stringify(row)))
  const operator = operatorFor(request)
  expect((await operator.roster('roster'))?.archived).toBe(archived)
})

it('reads only the requested roster ids for an owner', async () => {
  const request = vi.fn(async () => Response.json(JSON.stringify([])))
  const operator = operatorFor(request)
  expect(await operator.rostersByIds('user-1', ['first', 'second'])).toEqual([])
  const [url, init] = request.mock.calls[0] as unknown as [URL, RequestInit]
  expect([url.pathname, init.body]).toEqual(['/call/rosters_by_ids', '["user-1",["first","second"]]'])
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
    const request = vi.fn(async (url: URL | RequestInfo, _init?: RequestInit) =>
      Response.json(
        JSON.stringify(
          (url as URL).pathname.endsWith('/battle_for_operator') ? snapshot : { result: { outcome: 'refused', reason }, log: snapshot.log },
        ),
      ),
    )
    return { request, operator: operatorFor(request) }
  }
  const input = (command: Command) => ({ battleId: 'battle-1', userId: 'alice', expectedSeq: 0, command, now: 0 })

  it('appends against a battle the caller already read without reading it again', async () => {
    const { operator, request } = product('the battle is not running')
    await operator.submit({ ...input({ kind: 'advance' }), snapshot })
    expect(request.mock.calls.map(([url]) => (url as URL).pathname.split('/').at(-1))).toEqual(['submit_battle'])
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
    const [, init] = request.mock.calls[1] as unknown as [URL, RequestInit]
    expect([JSON.parse(init.body as string).at(-1), result]).toEqual([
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

it('reads a roster row carrying a column added after this build', async () => {
  const row = {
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
    columnFromALaterRelease: 'value',
  }
  const request = vi.fn(async () => Response.json(JSON.stringify(row)))
  const operator = operatorFor(request)
  expect((await operator.roster('roster'))?.name).toBe('Army')
})

it('reads a battle carrying fields added after this build', async () => {
  const battle = {
    battle: { id: 'battle-1', token: 'token-1', createdAt: 0, fieldFromALaterRelease: 1 },
    seats: [{ id: 'alice', side: 0, automated: false, fieldFromALaterRelease: 1 }],
    log: [{ seq: 1, by: 'alice', at: 0, command: { kind: 'advance' }, fieldFromALaterRelease: 1 }],
    fieldFromALaterRelease: 1,
  }
  const request = vi.fn(async () => Response.json(JSON.stringify(battle)))
  const operator = operatorFor(request)
  expect((await operator.battleForOperator('battle-1')).log[0]?.seq).toBe(1)
})

it('reads product stats carrying a field added after this build', async () => {
  const stats = {
    userId: 'user',
    rosterCount: 1,
    battleCount: 0,
    tournamentCount: 0,
    friendCount: 0,
    practiceOpponent: false,
    fieldFromALaterRelease: 1,
  }
  const request = vi.fn(async () => Response.json(JSON.stringify([stats])))
  const operator = operatorFor(request)
  expect((await operator.productStats(['user'])).get('user')?.rosterCount).toBe(1)
})

it('reads onboarding carrying a fact added after this build', async () => {
  const stored = {
    tasks: [],
    facts: { roster: true, friend: false, battle: false, tournament: false, factFromALaterRelease: true },
  }
  const request = vi.fn(async () => Response.json(JSON.stringify(stored)))
  const operator = operatorFor(request)
  expect((await operator.onboardingProgress('user')).completedTasks).toEqual(['roster'])
})

it('reads player defaults carrying a field added after this build', async () => {
  const stored = { rosterVisibility: 'private', battleSize: 1000, fieldFromALaterRelease: true }
  const request = vi.fn(async () => Response.json(JSON.stringify(stored)))
  const operator = operatorFor(request)
  expect((await operator.playerDefaults('user')).battleSize).toBe(1000)
})

it('reads a roster discovery cursor carrying a field added after this build', async () => {
  const page = { rows: [], total: 0, nextCursor: { at: 1, id: 'roster', fieldFromALaterRelease: 1 } }
  const request = vi.fn(async () => Response.json(JSON.stringify(page)))
  const operator = operatorFor(request)
  expect(
    (
      await operator.discoverRosters({
        audience: 'public',
        viewerId: null,
        sort: 'updated-desc',
        catalogueIds: null,
        detachmentIds: null,
        before: null,
        limit: 24,
      })
    ).nextCursor?.id,
  ).toBe('roster')
})

it.each([true, undefined])('passes on whether a save starts each choice on its printed default (%s)', async (printedDefaults) => {
  const request = vi.fn(async () => Response.json('inserted'))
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
  const [, init] = request.mock.calls[0] as unknown as [URL, RequestInit]
  expect(JSON.parse((JSON.parse(init.body as string) as string[])[0]!).printedDefaults).toBe(printedDefaults)
})
