import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { build, type Plugin, type Rolldown } from 'vite'

const compilerEntries = ['scripts/catalogueRefresh.ts', 'scripts/compileCatalogueRuntime.ts']
// The compiler reads catalogue configuration from disk; the seed build config bundles the production worker.
const compilerFiles = ['catalogue', 'vite.seed.config.ts']
export const testFile = /\.(?:integration\.)?test\.[^.]+$/

function* sourceFiles(root: string, relative: string): Generator<string> {
  const target = path.join(root, relative)
  if (!fs.existsSync(target)) return
  if (fs.statSync(target).isFile()) {
    if (!testFile.test(relative)) yield relative
    return
  }
  for (const entry of fs.readdirSync(target).sort()) yield* sourceFiles(root, path.join(relative, entry))
}

export function treeFingerprint(root: string, inputs: readonly string[]) {
  const hash = createHash('sha256')
  for (const file of new Set(inputs.flatMap((input) => [...sourceFiles(root, input)])))
    hash
      .update(file)
      .update('\0')
      .update(fs.readFileSync(path.join(root, file)))
      .update('\0')
  return hash.digest('hex')
}

/** The release bumps the version on every merge and scripts change often, which would invalidate every prepared catalogue. */
const withoutPackageJson = (root: string): Plugin => ({
  name: 'without-package-json',
  enforce: 'pre',
  load(id) {
    if (path.basename(id) !== 'package.json' || path.dirname(fs.realpathSync(id)) !== fs.realpathSync(root)) return null
    return '{}'
  },
})

/** Hashes the bundle of `entries`, so comments, formatting, unused exports and unrelated modules change nothing. */
async function bundleHash(
  root: string,
  entries: readonly string[],
  plugins: Plugin[] = [],
  rolldownOptions: Pick<Rolldown.InputOptions, 'external' | 'shimMissingExports'> = {},
) {
  const result = (await build({
    configFile: false,
    envDir: false,
    // No variable carries this prefix, so the image build's PostHog settings never reach the hash.
    envPrefix: 'PRAETORIUM_COMPILER_FINGERPRINT_',
    plugins: [withoutPackageJson(root), ...plugins],
    logLevel: 'silent',
    mode: 'production',
    root,
    ssr: { noExternal: rolldownOptions.external ? undefined : true },
    build: {
      ssr: true,
      write: false,
      minify: false,
      reportCompressedSize: false,
      rolldownOptions: {
        ...rolldownOptions,
        input: entries.map((entry) => path.join(root, entry)),
        // Module markers name each module's path, which depends on where dependencies are installed.
        experimental: { attachDebugInfo: 'none' },
        output: { entryFileNames: '[name].mjs', chunkFileNames: '[name].mjs', comments: false },
      },
    },
  })) as Rolldown.RolldownOutput | Rolldown.RolldownOutput[]
  const hash = createHash('sha256')
  const outputs = [result].flat().flatMap(({ output }) => output)
  for (const output of outputs.toSorted((left, right) => left.fileName.localeCompare(right.fileName)))
    hash
      .update(output.fileName)
      .update('\0')
      .update(output.type === 'chunk' ? output.code : output.source)
      .update('\0')
  return hash
}

export async function compilerFingerprint(root = process.cwd()) {
  return (await bundleHash(root, compilerEntries)).update(treeFingerprint(root, compilerFiles)).digest('hex')
}

/** Retries, telemetry and the name of a finished snapshot decide nothing about what is made of the sources. */
const leftOut = /\/(?:catalogue\.json|src\/server\/(?:fetch|serverTelemetry)\.ts)$/
const withoutTransport: Plugin = {
  name: 'without-transport',
  enforce: 'pre',
  load: (id) => (leftOut.test(id) ? '{}' : null),
}

/** The installed joins compact a release, so a new version compacts anew. */
const vsDataPackage = 'node_modules/vs-data/dist'

/**
 * Names the catalogue configuration and the code that turns the pinned sources into a catalogue. A published live catalogue is
 * reused while this matches, so code it misses would never reach production.
 */
export async function catalogueAuthoring(root = process.cwd()) {
  // `treeFingerprint` skips a missing input, which here would leave every later package version out without a sign of it.
  if (!fs.existsSync(path.join(root, vsDataPackage))) throw new Error(`${vsDataPackage} is missing, so a change to it would go unseen`)
  const code = await bundleHash(root, ['scripts/lib/catalogueMaterialize.ts'], [withoutTransport], {
    // Packages, but not the repository's own `@/` alias, which then fails the build instead of going unseen.
    external: /^(?!@\/)[^./\0]/,
    shimMissingExports: true,
  })
  return code.update(treeFingerprint(root, ['catalogue', vsDataPackage])).digest('hex')
}
