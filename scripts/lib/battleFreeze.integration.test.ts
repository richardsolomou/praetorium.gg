import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, expect, it } from 'vitest'
import type { Command } from '../../src/core/battle'
import { builtRoster } from '../../src/core/battle.fixtures'
import { commands, sealedEventEntries } from '../../src/db/schema'
import { freshDatabase } from '../../src/db/testDatabase'
import { replacedRulesVersionIn } from './battleFreeze'

let fresh: Awaited<ReturnType<typeof freshDatabase>>
beforeAll(async () => {
  fresh = await freshDatabase()
})
afterAll(async () => {
  await fresh.close()
})

const army = (revision: string) => {
  const command = builtRoster('Army', ['Plague Marines']) as Extract<Command, { kind: 'attach-roster' }>
  return { ...command, roster: { ...command.roster, built: { ...command.roster.built!, revision } } }
}

// The freeze reads the replaced version's revisions from every battle's armies and every submitted sealed list.
it('reads the revisions the replaced version was served on from recorded armies and sealed lists', async () => {
  const battleId = randomUUID()
  const command = (seq: number, at: number, body: unknown) => ({
    key: `${battleId}/${seq}`,
    battleId,
    seq,
    userId: 'alice',
    at: BigInt(at),
    body: JSON.stringify(body),
  })
  await fresh.database
    .insert(commands)
    .values([command(1, 99, army('fielded')), command(2, 100, army('new-base')), command(3, 1, { kind: 'advance' })])
  const entry = (snapshot: string | null, submittedAt: number | null) => ({
    key: randomUUID(),
    eventId: 'event',
    userId: 'bob',
    status: 'accepted',
    joinedAt: 1n,
    rosterSnapshot: snapshot,
    submittedAt: submittedAt === null ? null : BigInt(submittedAt),
  })
  await fresh.database
    .insert(sealedEventEntries)
    .values([entry(JSON.stringify(army('sealed').roster), 99), entry(JSON.stringify(army('unsubmitted').roster), null)])
  const editions = [
    { base: true, edition: { id: 'new', status: 'released', releases: [{ at: 100, status: 'released' }] } },
    {
      edition: {
        id: 'old',
        status: 'retired',
        releases: [
          { at: 10, status: 'released' },
          { at: 100, status: 'retired' },
        ],
      },
    },
  ]
  expect(await replacedRulesVersionIn(fresh.database, editions)).toEqual({
    edition: 'old',
    until: 100,
    revisions: new Set(['fielded', 'sealed']),
  })
})
