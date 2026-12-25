import fs from 'node:fs'

/** Yields to another process that published there first. */
export function publishDirectory(staging: string, target: string) {
  fs.rmSync(target, { recursive: true, force: true })
  try {
    fs.renameSync(staging, target)
  } catch (error) {
    if (!['EEXIST', 'ENOTEMPTY'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error
  }
}
