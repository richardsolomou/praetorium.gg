import { expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { parse } from 'yaml'
import { RELEASE_PACKAGES, releaseTag } from './releaseTag'

const versions = (moved: Record<string, [string, string]>) => (dir: string, revision: 'HEAD' | 'worktree') =>
  (moved[dir] ?? ['1.0.0', '1.0.0'])[revision === 'HEAD' ? 0 : 1]

it('names the release after the app when its version moved', () => {
  expect(releaseTag(versions({ '.': ['0.345.6', '0.345.7'], mobile: ['1.4.4', '1.5.0'] }))).toBe('v0.345.7')
})

it('gives a release of the mobile app alone its own tag', () => {
  expect(releaseTag(versions({ '.': ['0.345.6', '0.345.6'], mobile: ['1.4.4', '1.5.0'] }))).toBe('mobile-v1.5.0')
})

it('refuses a release that moved no version', () => {
  expect(() => releaseTag(versions({}))).toThrow('No released package changed its version')
})

it('tags every workspace package, so a changeset can name only a package the release tags', () => {
  const workspace = parse(readFileSync('pnpm-workspace.yaml', 'utf8')) as { packages: string[] }
  expect(RELEASE_PACKAGES.map(({ dir }) => dir).toSorted()).toEqual(workspace.packages.toSorted())
})

it('tags each release through this script', () => {
  const workflow = parse(readFileSync('.github/workflows/release.yml', 'utf8'))
  expect(workflow.jobs.release.with).toEqual({ 'tag-command': 'pnpm exec tsx scripts/releaseTag.ts' })
})
