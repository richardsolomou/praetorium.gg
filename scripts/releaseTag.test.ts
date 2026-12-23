import { expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { parse } from 'yaml'
import { RELEASE_PACKAGES } from './releaseTag'

/** Runs the script as Release does: in a checkout whose working tree holds the versions `version-packages` just wrote. */
function tagAfter(versions: Record<'.' | 'mobile', [committed: string, written: string]>) {
  const checkout = mkdtempSync('/tmp/praetorium-release-tag-')
  const write = (side: 0 | 1) => {
    for (const [dir, pair] of Object.entries(versions)) {
      mkdirSync(path.join(checkout, dir), { recursive: true })
      writeFileSync(path.join(checkout, dir, 'package.json'), JSON.stringify({ version: pair[side] }))
    }
  }
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.com', ...args], { cwd: checkout })
  try {
    write(0)
    git('init', '--quiet')
    git('add', '.')
    git('commit', '--quiet', '--message', 'release base')
    write(1)
    symlinkSync(path.resolve('node_modules'), path.join(checkout, 'node_modules'))
    return execFileSync(process.execPath, ['--import', 'tsx', path.join(import.meta.dirname, 'releaseTag.ts')], {
      cwd: checkout,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    })
  } finally {
    rmSync(checkout, { recursive: true })
  }
}

it('names the release after the app when its version moved', () => {
  expect(tagAfter({ '.': ['0.345.6', '0.345.7'], mobile: ['1.4.4', '1.5.0'] })).toBe('v0.345.7\n')
})

it('gives a release of the mobile app alone its own tag', () => {
  expect(tagAfter({ '.': ['0.345.6', '0.345.6'], mobile: ['1.4.4', '1.5.0'] })).toBe('mobile-v1.5.0\n')
})

it('refuses a release that moved no version', () => {
  expect(() => tagAfter({ '.': ['0.345.6', '0.345.6'], mobile: ['1.4.4', '1.4.4'] })).toThrow('No released package changed its version')
})

it('tags every workspace package, so a changeset can name only a package the release tags', () => {
  const workspace = parse(readFileSync('pnpm-workspace.yaml', 'utf8')) as { packages: string[] }
  expect(RELEASE_PACKAGES.map(({ dir }) => dir).toSorted()).toEqual(workspace.packages.toSorted())
})

it('tags each release through this script', () => {
  const workflow = parse(readFileSync('.github/workflows/release.yml', 'utf8'))
  expect(workflow.jobs.release.with).toMatchObject({ 'tag-command': 'pnpm exec tsx scripts/releaseTag.ts' })
})
