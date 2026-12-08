import { randomUUID } from 'node:crypto'
import { eq, like } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { BCP_40K } from '../core/bcpBattle'
import { externalPlayerKey } from '../core/importSources'
import { user } from '../db/authSchema'
import { externalAccounts, publicRevisions } from '../db/schema'
import { freshDatabase } from '../db/testDatabase'
import { AccountRepository } from './accountRepository'
import { app } from './app'
import { clearBcpChallenges, issueBcpChallenge } from './bcp'
import { bcpChallenge, importBcpHistory } from './bcpAccountImport'
import { ProductOperator } from './productOperator'
import { ProductRepository } from './productRepository'
import { PraetoriumService } from './service'
import { foldHistory } from './services/battleHistory'

vi.mock('./app', () => ({ app: vi.fn() }))

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const PAIRED_AT = '2026-04-11T13:00:00.000Z'
/** The link state of an account nobody ever linked, shown to a player holding no account either. */
const UNLINKED = { revision: '0', owner: null, userPlayerId: null, userRevision: '0' }

/** One table of a one-round 40k event, `seats[0]` on Space Marines and `seats[1]` on Necrons. */
type Table = { id: string; seats: [string, string]; points: [number, number] }

/** Whether a round's query asks for the pairings of event `id`'s one round, as BCP's web app does, and nothing else. */
const pairingQuery = (url: URL, id: string) =>
  [...url.searchParams.keys()].toSorted().join() === 'eventId,pairingType,round' &&
  url.searchParams.get('eventId') === id &&
  url.searchParams.get('round') === '1' &&
  url.searchParams.get('pairingType') === 'Pairing'

/**
 * BCP's web-app API as an import reads it: each account in `bios` with that bio, and each table in
 * an event of its own. A request off its contract is refused, as is reading the history of an
 * account in `unproven`, which fails the import. Reading a history waits on `gate` while one is
 * set, so a test can hold a run mid-way.
 */
function serveBcp(bios: Record<string, string>, tables: Table[]) {
  const control: { unproven: Set<string>; gate: Promise<void> | null; reached: () => void } = {
    unproven: new Set(),
    gate: null,
    reached: () => {},
  }
  vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input))
    const headers = new Headers(init?.headers)
    if (
      url.origin !== 'https://newprod-api.bestcoastpairings.com' ||
      headers.get('client-id') !== 'web-app' ||
      headers.get('env') !== 'bcp'
    )
      return new Response(null, { status: 403 })
    const [, version, kind, id, sub, ...rest] = url.pathname.split('/')
    const query = [...url.searchParams.keys()]
    if (version !== 'v1' || rest.length) return new Response(null, { status: 400 })
    if (kind === 'users') {
      if (!id || sub !== undefined || query.length) return new Response(null, { status: 400 })
      return Object.hasOwn(bios, id) ? json({ id, nickname: `Nick ${id}`, bio: bios[id] }) : new Response(null, { status: 404 })
    }
    if (kind === 'players') {
      if (id !== undefined) return new Response(null, { status: 400 })
      const userId = url.searchParams.get('userId') ?? ''
      if (control.unproven.has(userId)) return new Response(null, { status: 500 })
      control.reached()
      await control.gate
      return json({ data: tables.filter((table) => table.seats.includes(userId)).map((table) => ({ eventId: `event-${table.id}` })) })
    }
    if (kind !== 'events' || !id) return new Response(null, { status: 400 })
    // `/events/<id>` takes no query; its one round is asked for as `/events/<id>/pairings?eventId=<id>&round=1&pairingType=Pairing`.
    if (sub === undefined ? query.length > 0 : sub !== 'pairings' || !pairingQuery(url, id)) return new Response(null, { status: 400 })
    const table = tables.find((candidate) => `event-${candidate.id}` === id)
    if (!table) return new Response(null, { status: 404 })
    if (!sub) return json({ id, eventDate: '2026-04-11T09:00:00.000Z', pointsValue: 2000, numberOfRounds: 1, gameSystemId: BCP_40K })
    return json({
      active: [
        {
          id: table.id,
          isDone: true,
          created_at: PAIRED_AT,
          updated_at: '2026-04-20T10:00:00.000Z',
          player1: { faction: 'Space Marines', user: { id: table.seats[0] } },
          player2: { faction: 'Necrons', user: { id: table.seats[1] } },
          player1Game: { points: table.points[0] },
          player2Game: { points: table.points[1] },
        },
      ],
    })
  })
  return control
}

describe.skipIf(!process.env.DATABASE_URL)('importing from Best Coast Pairings', () => {
  let fresh: Awaited<ReturnType<typeof freshDatabase>>
  let repository: ProductRepository
  let operator: ProductOperator
  beforeAll(async () => {
    fresh = await freshDatabase()
    operator = new ProductOperator(fresh.database)
    repository = new ProductRepository(new AccountRepository(fresh.database), operator)
    const service = new PraetoriumService(repository, Date.now, () => 0)
    vi.mocked(app).mockReturnValue({
      repository,
      service,
      catalogue: () => ({ factions: [{ id: 'sm', name: 'Imperium - Space Marines', references: [] }], index: { revision: 'rev' } }),
      catalogueTranslations: () => new Map(),
    } as unknown as ReturnType<typeof app>)
  })
  afterAll(() => fresh?.close())
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
    clearBcpChallenges()
  })

  /** New accounts, and BCP ids of their own, so each test reads only its own players. */
  async function players(count: number) {
    const now = new Date()
    const accounts = Array.from({ length: count }, (_, at) => ({ id: randomUUID(), name: `Player ${at + 1}`, bcp: `bcp-${randomUUID()}` }))
    await fresh.database
      .insert(user)
      .values(
        accounts.map(({ id, name }) => ({ id, name, email: `${id}@example.com`, emailVerified: true, createdAt: now, updatedAt: now })),
      )
    return accounts
  }

  async function imported(userId: string, bcpUserId?: string) {
    const result = await importBcpHistory(userId, bcpUserId)
    if (result.outcome !== 'imported') return result
    return { ...result, outcomes: await Promise.all(result.outcomes), counts: await result.counts }
  }

  const links = async (userId: string) => (await repository.externalAccountsByUser(userId)).filter((link) => link.source === 'bcp')
  /** The link revisions kept for a player, by scope; every scope keyed by them names their id. */
  const revisionsOf = async (userId: string) =>
    (
      await fresh.database
        .select({ scope: publicRevisions.scope })
        .from(publicRevisions)
        .where(like(publicRevisions.scope, `%${userId}%`))
    ).map((row) => row.scope)

  /** Each of a player's battles: its date, and each seat's name, army and reported score. */
  async function battlesOf(userId: string) {
    const { battles } = await repository.battlesByUser(userId)
    return Promise.all(
      battles.map(async (card) => {
        const history = (await repository.battleHistoryByToken(card.battle.token))!
        const names = new Map(history.players.map((player) => [player.id, player.name]))
        return {
          createdAt: history.battle.createdAt,
          seats: foldHistory(history).players.map((player) => [names.get(player.id), player.roster?.name, player.primary]),
        }
      }),
    )
  }

  it('finds no account a profile names that BCP does not have', async () => {
    const [me] = await players(1)
    serveBcp({}, [])
    expect(await importBcpHistory(me!.id, me!.bcp)).toEqual({ outcome: 'not-found' })
  })

  it('leaves an account whose bio lacks this player’s code unlinked, and reads none of its games', async () => {
    const [me, other] = await players(2)
    // The bio carries a code, but one shown to someone else.
    const bcp = serveBcp({ [me!.bcp]: `GT regular ${await bcpChallenge(other!.id, me!.bcp)}` }, [
      { id: randomUUID(), seats: [me!.bcp, other!.bcp], points: [72, 60] },
    ])
    // Reading the history fails the import, so one that never reads it ends refused rather than failed.
    bcp.unproven.add(me!.bcp)
    await bcpChallenge(me!.id, me!.bcp)
    expect(await importBcpHistory(me!.id, me!.bcp)).toEqual({ outcome: 'unverified' })
    expect([await links(me!.id), await battlesOf(me!.id)]).toEqual([[], []])
  })

  it('leaves a proven account unlinked when BCP fails to answer its history', async () => {
    const [me, them] = await players(2)
    const bcp = serveBcp({ [me!.bcp]: `GT regular ${await bcpChallenge(me!.id, me!.bcp)}` }, [
      { id: randomUUID(), seats: [me!.bcp, them!.bcp], points: [72, 60] },
    ])
    bcp.unproven.add(me!.bcp)
    await expect(importBcpHistory(me!.id, me!.bcp)).rejects.toMatchObject({ status: 502 })
    expect([await links(me!.id), await battlesOf(me!.id)]).toEqual([[], []])
  })

  it('links a proven account, imports its games on the player’s seat, and brings nothing in twice', async () => {
    const [me, them] = await players(2)
    const bios = { [me!.bcp]: `GT regular ${await bcpChallenge(me!.id, me!.bcp)}` }
    serveBcp(bios, [{ id: randomUUID(), seats: [them!.bcp, me!.bcp], points: [60, 72] }])
    expect(await imported(me!.id, me!.bcp)).toMatchObject({
      accountName: `Nick ${me!.bcp}`,
      truncated: false,
      counts: { imported: 1, joined: 0, alreadyImported: 0, unfinished: 0, skipped: 0 },
    })
    expect(await links(me!.id)).toEqual([{ source: 'bcp', playerId: me!.bcp, name: `Nick ${me!.bcp}` }])
    const battle = {
      createdAt: Date.parse(PAIRED_AT),
      seats: [
        ['Player 1', 'Necrons', 72],
        ['BCP opponent', 'Space Marines', 60],
      ],
    }
    expect(await battlesOf(me!.id)).toEqual([battle])

    // Importing again reads the linked account, so a profile BCP no longer answers stops nothing.
    delete bios[me!.bcp]
    expect(await imported(me!.id)).toMatchObject({ counts: { imported: 0, alreadyImported: 1 } })
    expect(await battlesOf(me!.id)).toEqual([battle])
  })

  it('seats an opponent in the games already imported once they link their own account', async () => {
    const [me, them] = await players(2)
    const bios = { [me!.bcp]: await bcpChallenge(me!.id, me!.bcp), [them!.bcp]: await bcpChallenge(them!.id, them!.bcp) }
    serveBcp(bios, [{ id: randomUUID(), seats: [me!.bcp, them!.bcp], points: [72, 60] }])
    await imported(me!.id, me!.bcp)
    // Linking seats them; the table their own import reads is then the one they already sit in.
    expect(await imported(them!.id, them!.bcp)).toMatchObject({ counts: { imported: 0, joined: 1, alreadyImported: 0 } })
    const seats = [
      ['Player 1', 'Space Marines', 72],
      ['Player 2', 'Necrons', 60],
    ]
    expect((await battlesOf(me!.id)).map((battle) => battle.seats)).toEqual([seats])
    expect((await battlesOf(them!.id)).map((battle) => battle.seats)).toEqual([seats])
  })

  it('counts a game the player already had as already imported, though linking seats them in games this run never read', async () => {
    const [me, them] = await players(2)
    const hold = (playerId: string) => repository.linkExternalAccount({ source: 'bcp', playerId, userId: them!.id, name: playerId })
    const had = randomUUID()
    const older = randomUUID()
    const tables: Table[] = [{ id: had, seats: [them!.bcp, `bcp-${randomUUID()}`], points: [72, 60] }]
    const bios: Record<string, string> = {}
    serveBcp(bios, tables)
    // They held the account once and brought a game in, then moved to another account.
    await hold(them!.bcp)
    expect(await imported(them!.id)).toMatchObject({ counts: { imported: 1 } })
    await hold(`bcp-${randomUUID()}`)
    // Meanwhile an opponent brought in another of their games, which this run never reads, as one
    // further back than the history it reaches.
    bios[me!.bcp] = await bcpChallenge(me!.id, me!.bcp)
    tables.push({ id: older, seats: [me!.bcp, them!.bcp], points: [55, 70] })
    await imported(me!.id, me!.bcp)
    tables.pop()

    bios[them!.bcp] = await bcpChallenge(them!.id, them!.bcp)
    expect(await imported(them!.id, them!.bcp)).toMatchObject({
      outcomes: ['alreadyImported'],
      counts: { imported: 0, joined: 1, alreadyImported: 1, unfinished: 0, skipped: 0 },
    })
    expect((await battlesOf(them!.id)).length).toBe(2)
  })

  it.each([
    [
      'expires',
      async (_userId: string) => {
        vi.useFakeTimers({ toFake: ['Date'] })
        vi.setSystemTime(Date.now() + 30 * 60_000)
      },
    ],
    [
      'gives way to a code for another account',
      async (userId: string) => {
        await bcpChallenge(userId, `bcp-${randomUUID()}`)
      },
    ],
  ])('refuses to link once the code %s while the history is read', async (_case, change) => {
    const [me, them] = await players(2)
    const bcp = serveBcp({ [me!.bcp]: await bcpChallenge(me!.id, me!.bcp) }, [
      { id: randomUUID(), seats: [me!.bcp, them!.bcp], points: [72, 60] },
    ])
    let open = () => {}
    bcp.gate = new Promise<void>((resolve) => {
      open = () => resolve()
    })
    const reached = new Promise<void>((resolve) => {
      bcp.reached = () => resolve()
    })
    const proving = importBcpHistory(me!.id, me!.bcp)
    await reached
    await change(me!.id)
    open()
    expect(await proving).toEqual({ outcome: 'unverified' })
    expect([await links(me!.id), await battlesOf(me!.id), await revisionsOf(me!.id)]).toEqual([[], [], []])
  })

  it('keeps one Best Coast Pairings account linked for each player', async () => {
    const [me] = await players(1)
    const second = `bcp-${randomUUID()}`
    serveBcp({ [me!.bcp]: await bcpChallenge(me!.id, me!.bcp) }, [])
    await imported(me!.id, me!.bcp)
    serveBcp({ [second]: await bcpChallenge(me!.id, second) }, [])
    await imported(me!.id, second)
    expect(await links(me!.id)).toEqual([{ source: 'bcp', playerId: second, name: `Nick ${second}` }])
  })

  it('never lets a code left in the bio take the account back from whoever linked it since', async () => {
    const [first, second] = await players(2)
    const account = first!.bcp
    const firstCode = await bcpChallenge(first!.id, account)
    const bios = { [account]: firstCode }
    serveBcp(bios, [])
    await imported(first!.id, account)
    bios[account] = `${firstCode} ${await bcpChallenge(second!.id, account)}`
    await imported(second!.id, account)
    expect([await links(first!.id), (await links(second!.id)).map((link) => link.playerId)]).toEqual([[], [account]])

    // The first player's code is still in the bio, but it was spent when the account was first linked.
    expect(await importBcpHistory(first!.id, account)).toEqual({ outcome: 'unverified' })
    expect((await links(second!.id)).map((link) => link.playerId)).toEqual([account])
  })

  it('runs one import at a time for each player and each account', async () => {
    const [me, rival] = await players(2)
    const bios = { [me!.bcp]: await bcpChallenge(me!.id, me!.bcp) }
    const bcp = serveBcp(bios, [])
    await imported(me!.id, me!.bcp)

    // Hold the next run while it reads the history, once it holds both the player and the account.
    let open = () => {}
    bcp.gate = new Promise<void>((resolve) => {
      open = () => resolve()
    })
    const reached = new Promise<void>((resolve) => {
      bcp.reached = () => resolve()
    })
    const running = importBcpHistory(me!.id)
    await reached
    bios[me!.bcp] = await bcpChallenge(rival!.id, me!.bcp)
    // Turned away before BCP is asked anything.
    bcp.unproven.add(me!.bcp)
    const busy = { status: 409 }
    await expect(importBcpHistory(me!.id)).rejects.toMatchObject(busy)
    await expect(importBcpHistory(rival!.id, me!.bcp)).rejects.toMatchObject(busy)

    bcp.unproven.clear()
    open()
    const result = await running
    if (result.outcome !== 'imported') throw new Error(result.outcome)
    await result.counts
    // Once the run's last game is in, the next one goes ahead.
    bcp.gate = null
    expect(await imported(me!.id)).toMatchObject({ outcome: 'imported' })
  })

  it('refuses a proof shown before someone else linked the account, until the player proves it again', async () => {
    const [first, second] = await players(2)
    const account = first!.bcp
    const bios: Record<string, string> = {}
    serveBcp(bios, [{ id: randomUUID(), seats: [account, `bcp-${randomUUID()}`], points: [72, 60] }])
    bios[account] = `${await bcpChallenge(first!.id, account)} ${await bcpChallenge(second!.id, account)}`
    await imported(second!.id, account)

    // A replica draining in a deploy showed the first player a code before the second linked the
    // account, and never heard of the link, so its code was never dropped.
    bios[account] = issueBcpChallenge(first!.id, account, UNLINKED)
    expect(await importBcpHistory(first!.id, account)).toEqual({ outcome: 'unverified' })
    expect(await importBcpHistory(first!.id, account)).toEqual({ outcome: 'unverified' })
    expect([await links(first!.id), (await links(second!.id)).map((link) => link.playerId)]).toEqual([[], [account]])
    expect([(await battlesOf(first!.id)).length, (await battlesOf(second!.id)).length]).toEqual([0, 1])

    // A code shown now, while the second player holds the account, moves it as a proof should.
    bios[account] = await bcpChallenge(first!.id, account)
    expect(await imported(first!.id, account)).toMatchObject({ outcome: 'imported' })
    expect([(await links(first!.id)).map((link) => link.playerId), await links(second!.id)]).toEqual([[account], []])
  })

  it('refuses a proof shown before the account was linked and unlinked again, though nobody holds it, as then', async () => {
    const [first, second] = await players(2)
    const account = first!.bcp
    const other = second!.bcp
    const bios: Record<string, string> = {}
    serveBcp(bios, [{ id: randomUUID(), seats: [account, `bcp-${randomUUID()}`], points: [72, 60] }])
    bios[account] = await bcpChallenge(second!.id, account)
    await imported(second!.id, account)
    // The second player moves to another account, so nobody holds this one again, as when the code was shown.
    bios[other] = await bcpChallenge(second!.id, other)
    await imported(second!.id, other)
    expect([await links(first!.id), (await links(second!.id)).map((link) => link.playerId)]).toEqual([[], [other]])

    // A replica draining in a deploy showed the first player a code before either link, while
    // nobody held the account either, and never heard of the links, so its code was never dropped.
    bios[account] = issueBcpChallenge(first!.id, account, UNLINKED)
    expect(await importBcpHistory(first!.id, account)).toEqual({ outcome: 'unverified' })
    expect([await links(first!.id), (await battlesOf(first!.id)).length]).toEqual([[], 0])

    // A code shown now links it.
    bios[account] = await bcpChallenge(first!.id, account)
    expect(await imported(first!.id, account)).toMatchObject({ outcome: 'imported' })
    expect((await links(first!.id)).map((link) => link.playerId)).toEqual([account])
  })

  it('refuses a proof shown while someone held the account, once a replica that never bumps the revision unlinked it', async () => {
    const [first, second] = await players(2)
    const account = first!.bcp
    const bios: Record<string, string> = {}
    serveBcp(bios, [{ id: randomUUID(), seats: [account, `bcp-${randomUUID()}`], points: [72, 60] }])
    bios[account] = await bcpChallenge(second!.id, account)
    await imported(second!.id, account)
    bios[account] = await bcpChallenge(first!.id, account)
    // A replica draining in a deploy, from before link revisions, drops the second player's link and leaves the revision as it was.
    await fresh.database.delete(externalAccounts).where(eq(externalAccounts.key, externalPlayerKey('bcp', account)))

    expect(await importBcpHistory(first!.id, account)).toEqual({ outcome: 'unverified' })
    expect([await links(first!.id), (await battlesOf(first!.id)).length]).toEqual([[], 0])
  })

  it('refuses a proof of one account once the player linked another elsewhere since, keeping the newer link', async () => {
    const [me] = await players(1)
    const older = me!.bcp
    const newer = `bcp-${randomUUID()}`
    const bios: Record<string, string> = {}
    serveBcp(bios, [])
    // Another replica showed the player a code for `older` while they held no account, then they proved `newer` here.
    bios[newer] = await bcpChallenge(me!.id, newer)
    await imported(me!.id, newer)
    bios[older] = issueBcpChallenge(me!.id, older, UNLINKED)

    expect(await importBcpHistory(me!.id, older)).toEqual({ outcome: 'unverified' })
    expect((await links(me!.id)).map((link) => link.playerId)).toEqual([newer])
  })

  it('refuses a proof of one account once the player switched to another and back since', async () => {
    const [me] = await players(1)
    const held = me!.bcp
    const other = `bcp-${randomUUID()}`
    const proved = `bcp-${randomUUID()}`
    const hold = (playerId: string) => repository.linkExternalAccount({ source: 'bcp', playerId, userId: me!.id, name: playerId })
    const bios: Record<string, string> = {}
    serveBcp(bios, [])
    await hold(held)
    // The player was shown a code for `proved` while they held `held`; then, on another replica that
    // never drops it, they moved to `other` and back, so they hold the same account as when it was shown.
    bios[proved] = await bcpChallenge(me!.id, proved)
    await hold(other)
    await hold(held)

    expect(await importBcpHistory(me!.id, proved)).toEqual({ outcome: 'unverified' })
    expect((await links(me!.id)).map((link) => link.playerId)).toEqual([held])

    // A code shown now links it in place of the one they hold.
    bios[proved] = await bcpChallenge(me!.id, proved)
    expect(await imported(me!.id, proved)).toMatchObject({ outcome: 'imported' })
    expect((await links(me!.id)).map((link) => link.playerId)).toEqual([proved])
  })

  it('keeps no record of a deleted player’s links', async () => {
    const [me, them] = await players(2)
    serveBcp({ [me!.bcp]: await bcpChallenge(me!.id, me!.bcp) }, [{ id: randomUUID(), seats: [me!.bcp, them!.bcp], points: [72, 60] }])
    await imported(me!.id, me!.bcp)
    await repository.linkExternalAccount({ source: 'battlebase', playerId: `bb-${randomUUID()}`, userId: me!.id, name: 'Player 1' })
    expect((await revisionsOf(me!.id)).length).toBeGreaterThan(0)

    await operator.deleteUserData(me!.id)
    expect([await repository.externalAccountsByUser(me!.id), await revisionsOf(me!.id)]).toEqual([[], []])
    // The freed account is anyone's to prove again.
    serveBcp({ [me!.bcp]: await bcpChallenge(them!.id, me!.bcp) }, [])
    expect(await imported(them!.id, me!.bcp)).toMatchObject({ outcome: 'imported' })
  })

  it('refuses a proof that lands once the player’s account is being deleted, leaving nothing of theirs behind', async () => {
    const [me] = await players(1)
    const bcp = serveBcp({ [me!.bcp]: await bcpChallenge(me!.id, me!.bcp) }, [])
    let open = () => {}
    bcp.gate = new Promise<void>((resolve) => {
      open = () => resolve()
    })
    const reached = new Promise<void>((resolve) => {
      bcp.reached = () => resolve()
    })
    const proving = importBcpHistory(me!.id, me!.bcp)
    await reached
    // The account's data goes while the run reads the history; its sign-in row is removed only after that.
    await operator.deleteUserData(me!.id)
    open()
    await expect(proving).rejects.toThrow(/Invalid user ID$/)
    expect([await repository.externalAccountsByUser(me!.id), await revisionsOf(me!.id)]).toEqual([[], []])

    // Nor once the sign-in row is gone too.
    await fresh.database.delete(user).where(eq(user.id, me!.id))
    await expect(repository.linkExternalAccount({ source: 'bcp', playerId: me!.bcp, userId: me!.id, name: 'Gone' })).rejects.toThrow(
      /Invalid user ID$/,
    )
    expect(await revisionsOf(me!.id)).toEqual([])
  })

  it('keeps another player’s code for the account when a proof is refused for a change of the prover’s own', async () => {
    const [first, second] = await players(2)
    const account = `bcp-${randomUUID()}`
    const bios: Record<string, string> = {}
    serveBcp(bios, [])
    // Both players were shown a code for the account while nobody held it and neither held another.
    bios[account] = `${await bcpChallenge(first!.id, account)} ${await bcpChallenge(second!.id, account)}`
    // The first then linked their own account elsewhere, so their proof no longer holds; the second's still does.
    await repository.linkExternalAccount({ source: 'bcp', playerId: first!.bcp, userId: first!.id, name: 'First' })

    expect(await importBcpHistory(first!.id, account)).toEqual({ outcome: 'unverified' })
    expect(await imported(second!.id, account)).toMatchObject({ outcome: 'imported' })
    expect([(await links(first!.id)).map((link) => link.playerId), (await links(second!.id)).map((link) => link.playerId)]).toEqual([
      [first!.bcp],
      [account],
    ])
  })

  it('keeps a code shown while a refused proof was importing, and links the account with it', async () => {
    const [first, second] = await players(2)
    const account = first!.bcp
    const bios: Record<string, string> = {}
    const bcp = serveBcp(bios, [])
    bios[account] = await bcpChallenge(second!.id, account)
    await imported(second!.id, account)

    // A code a draining replica showed before the second player linked the account, refused once the run reaches the link.
    bios[account] = issueBcpChallenge(first!.id, account, UNLINKED)
    let open = () => {}
    bcp.gate = new Promise<void>((resolve) => {
      open = () => resolve()
    })
    const reached = new Promise<void>((resolve) => {
      bcp.reached = () => resolve()
    })
    const stale = importBcpHistory(first!.id, account)
    await reached
    // Meanwhile the player asks for a code here, bound to the account as it is now.
    const shownNow = await bcpChallenge(first!.id, account)
    open()
    expect(await stale).toEqual({ outcome: 'unverified' })

    bcp.gate = null
    bios[account] = shownNow
    expect(await imported(first!.id, account)).toMatchObject({ outcome: 'imported' })
    expect([(await links(first!.id)).map((link) => link.playerId), await links(second!.id)]).toEqual([[account], []])
  })

  it('seats only whoever holds an account now in the games imported with it', async () => {
    const [me, first, second] = await players(3)
    const account = first!.bcp
    const sourceId = randomUUID()
    serveBcp({ [me!.bcp]: await bcpChallenge(me!.id, me!.bcp) }, [{ id: sourceId, seats: [me!.bcp, account], points: [72, 60] }])
    await imported(me!.id, me!.bcp)
    const claim = (userId: string) => repository.claimImportedBattle({ source: 'bcp', sourceId, userId, playerId: account })
    const refused = { status: 400 }

    // Nobody linked the account yet, so its seat is nobody's to take.
    await expect(claim(first!.id)).rejects.toMatchObject(refused)
    await repository.linkExternalAccount({ source: 'bcp', playerId: account, userId: first!.id, name: 'First' })
    await repository.linkExternalAccount({ source: 'bcp', playerId: account, userId: second!.id, name: 'Second' })
    // Its earlier holder keeps the seat linking gave them, but claims nothing more through the account.
    await expect(claim(first!.id)).rejects.toMatchObject(refused)
    expect(await claim(second!.id)).toBe('unavailable')
    expect([(await battlesOf(first!.id)).length, (await battlesOf(second!.id)).length]).toEqual([1, 0])
  })
})
