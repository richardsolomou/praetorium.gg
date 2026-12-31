import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'

it('collects only complete evidence for the checked-out head', () => {
  const directory = mkdtempSync(join(tmpdir(), 'mutation-sweep-'))
  try {
    const head = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
    const write = (name: string, commit: string, result: object) => {
      const file = join(directory, `${name}.json`)
      writeFileSync(file, JSON.stringify({ head: commit, total: 2, results: [result] }))
      return file
    }
    const killed = write('killed', head, {
      index: 0,
      file: 'src/clock.ts',
      line: 42,
      status: 'killed',
      by: 'src/clock.test.ts > times a turn',
    })
    const inconclusive = { index: 1, file: 'src/clock.ts', line: 50, status: 'inconclusive' }
    const current = write('current', head, inconclusive)
    const stale = write('stale', '0'.repeat(40), inconclusive)
    const collect = (...files: string[]) =>
      spawnSync(process.execPath, [join(import.meta.dirname, 'mutationSweep.ts'), 'collect', ...files], { encoding: 'utf8' })

    expect(collect(current, killed)).toMatchObject({
      status: 0,
      stdout: 'killed src/clock.ts:42 by src/clock.test.ts > times a turn\ninconclusive src/clock.ts:50\n',
    })
    for (const reports of [[killed], [killed, killed], [killed, stale]]) {
      expect(collect(...reports)).toMatchObject({
        status: 1,
        stdout: '',
        stderr: expect.stringContaining('Expected every mutation sweep result'),
      })
    }
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})
