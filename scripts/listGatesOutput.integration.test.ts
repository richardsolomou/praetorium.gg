import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { keptTables, seatedTables, writeListCopy } from './lib/productionListCopy'

// `vs-data-verdicts.yml` prints both list gates' stdout to a public log, and only a gate's `--gate` form keeps players' lists
// and production's counts out of it. These run the scripts themselves, as the workflow does, on lists whose IDs carry digits.
const catalogue = path.resolve(process.env.CATALOGUE_DIR ?? 'catalogue-data')
const ids = ['list-4242', 'list-1717', 'list-9090']
const scripts = ['listVerdicts.ts', 'frozenUnitsParity.ts']

let directory: string
beforeAll(async () => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), 'list-gates-'))
  // Two copies: the base holds the first two lists, the head drops one and adds the third, which every gate must fail.
  await copy('base', ids.slice(0, 2))
  await copy('changed', [ids[0]!, ids[2]!])
}, 30_000)
afterAll(() => fs.rmSync(directory, { recursive: true, force: true }))

/** A list copy as `fetchProductionCopy.ts --rows` writes it, of saved rosters with these IDs. */
async function copy(name: string, rosters: string[], rows: Partial<Record<string, unknown[]>> = {}, tables = keptTables()) {
  const roster = (id: string) => ({
    id,
    catalogue_id: 'necrons',
    detachment_id: null,
    disposition: null,
    limit: 2000,
    picks: '[]',
    waived_rules: '[]',
    optional_rules: '[]',
    created_at: '1',
    updated_at: '1',
  })
  const lines = [
    { capturedAt: '2026-12-23T10:00:00+00:00' },
    ...tables.flatMap((table) => [{ table }, ...(table === 'rosters' ? rosters.map(roster) : (rows[table] ?? []))]),
  ]
  const printed = path.join(directory, `${name}.rows`)
  fs.writeFileSync(printed, lines.map((line) => JSON.stringify(line)).join('\n'))
  await writeListCopy(printed, path.join(directory, `${name}.ndjson.gz`), tables)
}

/** One `--gate` run's stdout and exit code; stderr is dropped, as the workflow sends it to /dev/null. */
function gate(script: string, list: string, out: string, against?: string) {
  const args = ['exec', 'tsx', `scripts/${script}`, catalogue, path.join(directory, `${list}.ndjson.gz`)]
  args.push('--out', path.join(directory, out), ...(against ? ['--against', path.join(directory, against)] : []), '--gate')
  return new Promise<{ stdout: string; code: number | null }>((resolve, reject) => {
    const child = spawn('pnpm', args, { stdio: ['ignore', 'pipe', 'ignore'] })
    let stdout = ''
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString()
    })
    child.once('error', reject)
    child.once('close', (code) => resolve({ stdout, code }))
  })
}

/** Nothing a public log must not hold: no digit, so no count, list ID or list key, and no list ID by name. */
const expectPublic = (stdout: string) => {
  expect(stdout).not.toMatch(/\d/)
  for (const id of ids) expect(stdout).not.toContain(id)
}

describe.each(scripts)('%s --gate', (script) => {
  const stem = script.replace('.ts', '')

  it('prints nothing on the base run, then only labels when the head keeps or changes the lists', async () => {
    const base = await gate(script, 'base', `${stem}-base.json`)
    expect(base).toEqual({ stdout: '', code: 0 })

    const [same, changed] = await Promise.all([
      gate(script, 'base', `${stem}-same.json`, `${stem}-base.json`),
      gate(script, 'changed', `${stem}-changed.json`, `${stem}-base.json`),
    ])
    expect(same.code).toBe(0)
    expect(same.stdout).not.toBe('')
    expectPublic(same.stdout)
    expect(changed.code).toBe(1)
    expect(changed.stdout).not.toBe('')
    expectPublic(changed.stdout)
  }, 180_000)
})

it('savedBattlefields.ts --gate prints nothing on the base run, then only what the head newly loses', async () => {
  // A battle on a battlefield no catalogue holds, against a base that is made to have found it.
  await copy(
    'battles',
    [],
    {
      commands: [
        {
          key: 'k',
          battle_id: ids[0],
          seq: 1,
          user_id: ids[1],
          at: 1,
          body: JSON.stringify({ kind: 'set-battlefield', patternId: 'gone', terrainLayoutId: 'gone-layout' }),
        },
      ],
      battle_users: [{ battle_id: ids[0], user_id: ids[1], side: 0, joined_at: 1, claimed_seat: null }],
    },
    seatedTables(),
  )
  expect(await gate('savedBattlefields.ts', 'battles', 'battlefields.json')).toEqual({ stdout: '', code: 0 })
  const base = JSON.parse(fs.readFileSync(path.join(directory, 'battlefields.json'), 'utf8')) as Record<string, string[]>
  const found = Object.fromEntries(Object.keys(base).map((key) => [key, []]))
  fs.writeFileSync(path.join(directory, 'battlefields-found.json'), JSON.stringify(found))

  const [same, changed] = await Promise.all([
    gate('savedBattlefields.ts', 'battles', 'battlefields-same.json', 'battlefields.json'),
    gate('savedBattlefields.ts', 'battles', 'battlefields-changed.json', 'battlefields-found.json'),
  ])
  expect(same.code).toBe(0)
  expectPublic(same.stdout)
  expect(changed.code).toBe(1)
  expect(changed.stdout).toContain('layout gone-layout on gone')
  expectPublic(changed.stdout)
}, 180_000)
