import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Command } from '../src/core/battle'
import { ALICE, BOB, builtRoster } from '../src/core/battle.fixtures'
import { battleCombatFreezes } from '../src/db/schema'
import { freshDatabase } from '../src/db/testDatabase'
import type { AccountRepository } from '../src/server/accountRepository'
import { ProductOperator } from '../src/server/productOperator'
import { ProductRepository } from '../src/server/productRepository'
import { PraetoriumService } from '../src/server/service'

const directory = path.resolve(process.env.CATALOGUE_DIR ?? 'catalogue-data')
const script = path.join(import.meta.dirname, 'backfillCombatFreezes.ts')
/** Necron Tomb Blades, which today's catalogue freezes alike. */
const NECRONS = 'b654-a18a-ea1-3bf2'
const TOMB_BLADES = '77cf-f4ac-7e36-6464'

// The catalogue cut waits for a clean exit of `scripts/backfillCombatFreezes.ts`, so every run that leaves an army reading
// the catalogue, or checks only some of them, must exit 1. Each case runs the script as the owner does, against its own
// database, and reads the summary line too: a crash also exits 1.
describe.skipIf(!process.env.DATABASE_URL || !fs.existsSync(path.join(directory, 'definitions')))(
  'the combat freeze backfill’s exit status',
  () => {
    let fresh: Awaited<ReturnType<typeof freshDatabase>>
    let cwd: string
    beforeEach(async () => {
      fresh = await freshDatabase()
      // The script writes its plan, its backup and reads its kill switch under `data-dev/` where it runs.
      cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'combat-freeze-backfill-cli-'))
    })
    afterEach(async () => {
      await fresh?.close()
      if (cwd) fs.rmSync(cwd, { recursive: true, force: true })
    })

    /** A battle whose army is fielded without a freeze: its cache row stays `pending`, or is dropped as before the cache. */
    const field = async (entryId: string, { pending = false } = {}) => {
      const operator = new ProductOperator(fresh.database)
      const accounts = {
        profilesByIds: async (ids: readonly string[]) => new Map(ids.map((id) => [id, { id, name: id, image: null }])),
        userById: async () => undefined,
      } as unknown as AccountRepository
      const service = new PraetoriumService(
        new ProductRepository(accounts, operator),
        () => Date.now(),
        () => 0,
      )
      const id = randomUUID()
      const token = randomUUID()
      await operator.createBattle({ id, token, userId: ALICE, opponentIds: [BOB], now: Date.now() })
      const command = builtRoster('Army', ['Unit']) as Extract<Command, { kind: 'attach-roster' }>
      const built = {
        ...command.roster.built!,
        catalogueId: NECRONS,
        revision: 'an older revision',
        detachmentIds: [],
        picks: [{ entryId }],
        printedDefaults: true as const,
      }
      expect((await service.submit(token, ALICE, 0, { ...command, roster: { ...command.roster, built } })).result.outcome).toBe('appended')
      const key = JSON.stringify([id, 1])
      if (!pending) await fresh.database.delete(battleCombatFreezes).where(eq(battleCombatFreezes.key, key))
      return key
    }
    /** Sets the kill switch the script checks before each batch. */
    const stop = () => {
      fs.mkdirSync(path.join(cwd, 'data-dev'))
      fs.writeFileSync(path.join(cwd, 'data-dev/stop-combat-freeze-backfill'), '')
    }
    const backfill = (...args: string[]) =>
      new Promise<{ status: number; stdout: string }>((resolve, reject) =>
        execFile(
          process.execPath,
          // A test database's battles are in no published battle translation.
          ['--import', import.meta.resolve('tsx'), script, directory, '--without-battle-translations', ...args],
          { cwd, env: { ...process.env, DATABASE_URL: fresh.url } },
          (error, stdout, stderr) => {
            if (error && typeof error.code !== 'number') reject(error)
            else resolve({ status: error ? Number(error.code) : 0, stdout: `${stdout}${stderr}` })
          },
        ),
      )

    it('exits 0 once a full send freezes every army it found', async () => {
      await field(TOMB_BLADES)
      await field(TOMB_BLADES)
      const run = await backfill('--send')
      expect(run.stdout).toContain('reread after the send: 2 read as before, 0 read otherwise, 0 not stored')
      expect(run.stdout).not.toContain('left on the catalogue')
      expect(run.status).toBe(0)
    }, 120_000)

    // The send stores the freeze with its `unavailable` key, or its reread would read the army from the catalogue.
    it('freezes an army whose only pick today’s catalogue builds no unit for, as no unit, and exits 0', async () => {
      await field('no such unit')
      const run = await backfill('--send')
      expect(run.stdout).toContain('reread after the send: 1 read as before, 0 read otherwise, 0 not stored')
      expect(run.status).toBe(0)
    }, 120_000)

    it('exits 1 while an army waits on its background freeze', async () => {
      await field(TOMB_BLADES, { pending: true })
      const run = await backfill()
      expect(run.stdout).toContain('armies: 0;')
      expect(run.stdout).toContain('pending: 1 armies still wait on the background freeze')
      expect(run.status).toBe(1)
    }, 120_000)

    it('exits 1 when --limit 1 holds armies back', async () => {
      await field(TOMB_BLADES)
      await field(TOMB_BLADES)
      const run = await backfill('--send', '--limit', '1')
      expect(run.stdout).toContain('left on the catalogue: 1 of 2 armies found, 0 not freezable and 1 not sent by this run')
      expect(run.status).toBe(1)
    }, 120_000)

    it('exits 1 after a --keys run, even one that freezes every army it checked', async () => {
      const key = await field(TOMB_BLADES)
      await field(TOMB_BLADES)
      const keys = path.join(cwd, 'keys.txt')
      fs.writeFileSync(keys, `${key}\n`)
      const run = await backfill('--send', '--keys', keys)
      expect(run.stdout).toContain('reread after the send: 1 read as before, 0 read otherwise, 0 not stored')
      expect(run.stdout).toContain('narrowed by --keys')
      expect(run.status).toBe(1)
    }, 120_000)

    it('exits 1 when a dry run finds an army to freeze', async () => {
      await field(TOMB_BLADES)
      const run = await backfill()
      expect(run.stdout).toContain('left on the catalogue: 1 of 1 armies found, 0 not freezable and 1 not sent by this run')
      expect(run.status).toBe(1)
    }, 120_000)

    it('exits 1 when the kill switch stops a send before it writes', async () => {
      await field(TOMB_BLADES)
      stop()
      const run = await backfill('--send')
      expect(run.stdout).toContain('send stopped: stopped by data-dev/stop-combat-freeze-backfill')
      expect(run.status).toBe(1)
    }, 120_000)

    it('exits 1 when the kill switch stops a restore before it puts a row back', async () => {
      const key = await field(TOMB_BLADES)
      const [battleId, rosterSeq] = JSON.parse(key) as [string, number]
      const backup = path.join(cwd, 'backup.ndjson')
      fs.writeFileSync(backup, `${JSON.stringify({ key, battleId, rosterSeq, prior: null, sent: '0'.repeat(64) })}\n`)
      stop()
      const run = await backfill('--restore', backup)
      expect(run.stdout).toContain('restore stopped: stopped by data-dev/stop-combat-freeze-backfill')
      expect(run.status).toBe(1)
    }, 120_000)
  },
)
