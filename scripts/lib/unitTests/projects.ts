import { globSync, readFileSync } from 'node:fs'
import path from 'node:path'
import type { TestProjectInlineConfiguration } from 'vitest/config'
import { stubServerAppPlugin } from '../stubServerAppPlugin.ts'

const testFiles = ['src/**/*.test.{ts,tsx}', 'scripts/**/*.test.ts', 'mobile/src/**/*.test.ts']
const integration = /\.integration\.test\.ts$/
const client = /^src\/(?:client|routes)\//
const needsDom = /@vitest-environment/
/** Anything in a test file that can outlast it, for the whole process or in a module other files import. */
const changesItsWorker = /\bvi\.(?!fn\b|mocked\b|waitFor\b)|\bprocess\.(?:env|chdir|exit|on)\b|\bglobalThis\b|\bdefineProperty\(/

/** Vitest reads a file's name as a pattern, and a route's can hold brackets, such as `openapi[.]json`. */
const literally = (file: string) => file.replace(/[()[\]{}!*?+@|]/g, '\\$&')

const setup = (name: string) => path.join(import.meta.dirname, `${name}.ts`)

/**
 * The unit tests, grouped by what their source says they change, so that files can share worker processes: loading its
 * modules again costs a file far more than its tests do. A `plain` file reuses every module the last one loaded. A file
 * that mocks, stubs or needs a DOM loads our modules again, and keeps only the packages.
 */
export function unitProjects(root: string): TestProjectInlineConfiguration[] {
  const groups = new Map<string, string[]>()
  for (const found of globSync(testFiles, { cwd: root })) {
    const file = found.replaceAll(path.sep, '/')
    if (integration.test(file)) continue
    const source = readFileSync(path.join(root, file), 'utf8')
    const side = client.test(file) ? 'client' : 'server'
    const name = needsDom.test(source) ? `dom-${side}` : `${changesItsWorker.test(source) ? 'mocked' : 'plain'}-${side}`
    groups.set(name, [...(groups.get(name) ?? []), literally(file)])
  }
  return [...groups].map(([name, include]) => ({
    extends: true,
    plugins: name.endsWith('client') ? [stubServerAppPlugin()] : [],
    test: {
      name,
      include,
      isolate: false,
      setupFiles: [
        setup('restoreProcess'),
        ...(name.startsWith('plain') ? [] : [setup('resetModules')]),
        ...(name === 'mocked-client' ? [setup('loadPackages')] : []),
      ],
    },
  }))
}
