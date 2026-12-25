import { execFileSync } from 'node:child_process'

/**
 * On a case-insensitive disk `./deploymentPlanner` opens either `DeploymentPlanner.tsx` or `deploymentPlanner.ts`, which Linux
 * CI never sees (#3766); tests are exempt because nothing imports them.
 */
const SOURCE = /\.(?:ts|tsx|js|jsx|mts)$/
const TEST_ENTRY = /\.(?:test|spec)$/

const groups = new Map<string, string[]>()
for (const file of execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' }).split('\n')) {
  if (!SOURCE.test(file)) continue
  const specifier = file.replace(SOURCE, '')
  if (TEST_ENTRY.test(specifier)) continue
  const key = specifier.toLowerCase()
  groups.set(key, [...(groups.get(key) ?? []), file])
}

const collisions = [...groups.values()].filter((files) => files.length > 1)
if (collisions.length) {
  console.error('These files answer the same extensionless import on a case-insensitive disk such as macOS. Rename one of each:')
  for (const files of collisions) console.error(`  ${files.join('  ')}`)
  process.exit(1)
}
