/** Today's release tag, before the fix: always the app's version, as release-changesets.yml names it by default. */
export const RELEASE_PACKAGES = [{ dir: '.', tagPrefix: 'v' }] as const

export function releaseTag(versionOf: (dir: string, revision: 'HEAD' | 'worktree') => string) {
  return `v${versionOf('.', 'worktree')}`
}
