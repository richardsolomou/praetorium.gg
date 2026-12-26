import fs from 'node:fs'
import path from 'node:path'

export const TEST_STACK_NAME = /^praetorium-(e2e|native-auth-ios)-[a-zA-Z0-9-]+$/

/**
 * A stack symlinks its owner's `node_modules`, so one linking to this worktree, or to one that no longer exists, is ours to take
 * down.
 */
export function abandonedTestStacks(worktree: string, temporaryRoot = '/tmp') {
  const owned = path.join(worktree, 'node_modules')
  return fs
    .readdirSync(temporaryRoot)
    .filter((name) => TEST_STACK_NAME.test(name))
    .map((name) => path.join(temporaryRoot, name))
    .filter((directory) => {
      let link: string
      try {
        link = fs.readlinkSync(path.join(directory, 'node_modules'))
      } catch {
        return true
      }
      return link === owned || !fs.existsSync(link)
    })
}
