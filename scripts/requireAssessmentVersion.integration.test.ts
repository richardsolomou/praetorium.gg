import { execFile, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const checkout = path.resolve(import.meta.dirname, '..')
const CHECK = 'scripts/checkAssessmentVersion.ts'

/** A check whose one list costs what `src/price.ts` says, and which compares as the real one does. */
const check = `import fs from 'node:fs'
import { price } from '../src/price'
const [command, ...files] = process.argv.slice(2)
if (command === 'lists') fs.writeFileSync(files[0]!, '["list"]')
else if (command === 'price') fs.writeFileSync(files[1]!, JSON.stringify({ list: { points: price } }))
else await import(${JSON.stringify(path.join(checkout, CHECK))})
`
/** The check edited to report one price whatever the code says, and no difference. */
const blindCheck = `import fs from 'node:fs'
const [command, ...files] = process.argv.slice(2)
if (command !== 'compare') fs.writeFileSync(files.at(-1)!, JSON.stringify({ list: { points: 80 } }))
`
const base: Record<string, string> = {
  '.gitignore': 'node_modules\n',
  'package.json': '{"type":"module"}',
  'catalogue.json': '{}',
  'src/price.ts': 'export const price = 80\n',
  'src/server/pricingFingerprint.ts': 'export const ASSESSMENT_VERSION = 1\n',
  [CHECK]: check,
}
const dearer = { 'src/price.ts': 'export const price = 90\n' }

/** Runs the CI step on a change of `files` to the base. */
async function required(files: Record<string, string>) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'praetorium-assessment-version-'))
  try {
    const root = path.join(work, 'checkout')
    fs.mkdirSync(root)
    const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()
    const commit = (contents: Record<string, string>) => {
      for (const [name, content] of Object.entries(contents)) {
        fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true })
        fs.writeFileSync(path.join(root, name), content)
      }
      git('add', '.')
      git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', 'commit', '--quiet', '-m', 'fixture')
    }
    git('init', '--quiet')
    commit(base)
    commit(files)
    fs.symlinkSync(path.join(checkout, 'node_modules'), path.join(root, 'node_modules'))
    const env = { ...process.env, GITHUB_SHA: git('rev-parse', 'HEAD'), RUNNER_TEMP: work }
    return await new Promise<{ passed: boolean; output: string }>((resolve) => {
      execFile('bash', [path.join(checkout, 'scripts/requireAssessmentVersion.sh')], { cwd: root, env }, (error, stdout, stderr) =>
        resolve({ passed: !error, output: `${stdout}${stderr}` }),
      )
    })
  } finally {
    fs.rmSync(work, { recursive: true, force: true })
  }
}

describe.concurrent('the ASSESSMENT_VERSION check', () => {
  it.each([
    ['prices a list differently', dearer, ''],
    ['prices a list differently and edits the check so it sees none', { ...dearer, [CHECK]: blindCheck }, "the base's copy decides"],
    [
      'prices a list differently by a name the base’s check does not know',
      { 'src/price.ts': 'export const cost = 90\n', [CHECK]: check.replace('{ price }', '{ cost as price }') },
      '::warning file=scripts/checkAssessmentVersion.ts::',
    ],
  ])('fails a change that %s', { timeout: 60_000 }, async (_, files, said) => {
    const { passed, output } = await required(files)
    // The error names the lists; what the step prints about an edited check asks for a bump too.
    expect({ passed, output }).toEqual({ passed: false, output: expect.stringContaining('are judged differently than on the base') })
    expect(output).toContain(said)
  })

  it.each([
    ['prices each list the same', { 'src/other.ts': 'export {}\n' }, 'price and are judged as on the base'],
    [
      'bumps the version',
      { ...dearer, 'src/server/pricingFingerprint.ts': 'export const ASSESSMENT_VERSION = 2\n' },
      'ASSESSMENT_VERSION moves',
    ],
    ['moves the catalogue pin', { ...dearer, 'catalogue.json': '{"id":"next"}' }, 'The catalogue changes'],
    ['moves an ID map', { ...dearer, 'catalogue/legacy-ids/units.json': '{}' }, 'The catalogue changes'],
  ])('passes a change that %s', { timeout: 60_000 }, async (_, files, reason) => {
    const { passed, output } = await required(files)
    expect({ passed, output }).toEqual({ passed: true, output: expect.stringContaining(reason) })
  })
})
