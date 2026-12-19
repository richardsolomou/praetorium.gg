import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { isEntryPoint } from './lib/entryPoint.ts'

/**
 * The packages a changeset may name, and the tag a release takes from each. The app's tag wins when its version moved;
 * a release of only the mobile app takes the mobile tag, since the app's version, and so its tag, stays where it was.
 */
export const RELEASE_PACKAGES = [
  { dir: '.', tagPrefix: 'v' },
  { dir: 'mobile', tagPrefix: 'mobile-v' },
] as const

/** The tag for the versions `pnpm version-packages` just wrote, against the commit being released. */
export function releaseTag(versionOf: (dir: string, revision: 'HEAD' | 'worktree') => string) {
  for (const { dir, tagPrefix } of RELEASE_PACKAGES) {
    const version = versionOf(dir, 'worktree')
    if (version !== versionOf(dir, 'HEAD')) return `${tagPrefix}${version}`
  }
  throw new Error('No released package changed its version')
}

if (isEntryPoint(import.meta.url)) {
  console.log(
    releaseTag((dir, revision) => {
      const manifest = path.posix.join(dir, 'package.json')
      const text =
        revision === 'HEAD' ? execFileSync('git', ['show', `HEAD:${manifest}`], { encoding: 'utf8' }) : readFileSync(manifest, 'utf8')
      return (JSON.parse(text) as { version: string }).version
    }),
  )
}
