import { expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'

/** Runs the check as PR CI does, on a checkout whose only pending changeset names `releases`. */
function checkChangeset(releases: string, summary = 'The app opens faster.') {
  const checkout = mkdtempSync('/tmp/praetorium-changesets-')
  try {
    for (const dir of ['.', 'mobile']) {
      mkdirSync(path.join(checkout, dir), { recursive: true })
      writeFileSync(path.join(checkout, dir, 'package.json'), readFileSync(path.join(dir, 'package.json')))
    }
    mkdirSync(path.join(checkout, '.changeset'))
    writeFileSync(path.join(checkout, '.changeset', 'change.md'), `---\n${releases}\n---\n\n${summary}\n`)
    symlinkSync(path.resolve('node_modules'), path.join(checkout, 'node_modules'))
    execFileSync(process.execPath, ['--import', 'tsx', path.join(import.meta.dirname, 'checkChangesets.ts')], {
      cwd: checkout,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    return ''
  } catch (error) {
    return String((error as { stderr: Buffer }).stderr)
  } finally {
    rmSync(checkout, { recursive: true })
  }
}

it('accepts a changeset for the mobile app alone, which the release tags on its own', () => {
  expect(checkChangeset("'@praetorium/mobile': patch")).toBe('')
})

it('refuses a changeset for a package the release cannot tag', () => {
  expect(checkChangeset("'@praetorium/watch': patch")).toContain('unknown package "@praetorium/watch"')
})

it('refuses an app changeset too long to be one line on What’s new', () => {
  const release = "'praetorium.gg': minor"
  expect(checkChangeset(release, '[rosters] Undo a deleted unit')).toBe('')
  expect(checkChangeset(release, `[rosters] ${'word '.repeat(23)}`)).toContain('from 23 words to 22 at most')
})
