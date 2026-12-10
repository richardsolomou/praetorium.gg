import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, expect, it } from 'vitest'
import type { Command } from '../../src/core/battle'
import { builtRoster } from '../../src/core/battle.fixtures'
import { commands, sealedEventEntries } from '../../src/db/schema'
import { freshDatabase } from '../../src/db/testDatabase'
import { catalogueRevision } from '../../src/server/catalogueIndex'
import { replacedRulesVersionIn, servedRevisionsIn } from './battleFreeze'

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

// Each pin is the base its pinning commit's composition names: a later commit that only moves the base serves the old pin.
it('reads the base each pin and each refresh of one served', () => {
  const repository = fs.mkdtempSync(path.join(os.tmpdir(), 'served-revisions-'))
  const git = (...args: string[]) => execFileSync('git', ['-C', repository, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args])
  const commit = (lock: Record<string, string>, base?: string) => {
    fs.writeFileSync(path.join(repository, 'catalogue.json'), JSON.stringify({ revisions: lock }))
    fs.mkdirSync(path.join(repository, 'catalogue'), { recursive: true })
    if (base)
      fs.writeFileSync(
        path.join(repository, 'catalogue/composition.json'),
        JSON.stringify({ editions: [{ base: true, edition: { id: base } }] }),
      )
    git('add', '-A')
    git('commit', '-q', '-m', 'pin')
  }
  try {
    git('init', '-q')
    commit({ definitions: 'unnamed' })
    commit({ definitions: 'old', summaries: 'shared' }, 'old')
    commit({ definitions: 'old', summaries: 'shared' }, 'new')
    commit({ definitions: 'new', summaries: 'new' }, 'new')
    commit({ definitions: 'moved', summaries: 'shared' }, 'new')
    // A live refresh moves upstream sources and keeps the pin's release: one base places it, two leave it out.
    const refreshed = { definitions: 'upstream', summaries: 'new' }
    const ambiguous = { definitions: 'upstream', summaries: 'shared' }
    expect(servedRevisionsIn(repository, [refreshed, ambiguous])).toEqual(
      new Map([
        [catalogueRevision({ definitions: 'moved', summaries: 'shared' }), 'new'],
        [catalogueRevision({ definitions: 'new', summaries: 'new' }), 'new'],
        [catalogueRevision({ definitions: 'old', summaries: 'shared' }), 'old'],
        [catalogueRevision({ definitions: 'unnamed' }), null],
        [catalogueRevision(refreshed), 'new'],
      ]),
    )
  } finally {
    fs.rmSync(repository, { recursive: true })
  }
})
