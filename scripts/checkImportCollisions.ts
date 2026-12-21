import { execFileSync } from 'node:child_process'

/**
 * Fails when two source files answer the same extensionless import on a case-insensitive disk, the default on macOS.
 * `DeploymentPlanner.tsx` and `deploymentPlanner.ts` are different files to Linux CI, but on a Mac `./deploymentPlanner`
 * can open either, and the web and iOS builds broke while CI stayed green (#3766).
 *
 * The rule: drop the source extension, fold case, and no two tracked paths may then match. Vitest and Playwright entry
 * files (`*.test.*`, `*.spec.*`) are exempt: they are found by glob and nothing imports them, so `ArmyLoadout.test.ts`
 * beside `ArmyLoadout.test.tsx` opens fine anywhere.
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
