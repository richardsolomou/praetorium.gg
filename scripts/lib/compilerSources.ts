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

/** Hashes every file under `inputs`, byte for byte. */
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

/**
 * Code that decides what a materialized catalogue holds, beside its configuration: a published live catalogue is reused
 * while this fingerprint matches, so a change to how a VS Data release is compacted would otherwise never reach it.
 */
const materializeFiles = [
  'scripts/lib/catalogueMaterialize.ts',
  'scripts/lib/catalogueComposition.ts',
  'src/server/catalogueComposition.ts',
  'src/server/vsDataRelease.ts',
  'src/core/vsDataConstruction.ts',
  'src/shared/frozenNames.ts',
  'src/shared/vsData.ts',
  'src/shared/vsDataEffects.ts',
  // Each served option's taker and limits are worded here at compaction.
  'src/shared/vsDataOptionLimits.ts',
  'src/shared/vsDataServedOptions.ts',
]

/** The installed `vs-data` package, whose joins compact a release: a new version of it compacts anew as a change above does. */
const vsDataPackage = 'node_modules/vs-data/dist'

/** Identifies the catalogue configuration a compiler materializes with, and the code that materializes it. */
export function catalogueAuthoring() {
  const root = process.cwd()
  // `treeFingerprint` skips a missing input, which here would leave every later package version out without a sign of it.
  if (!fs.existsSync(path.join(root, vsDataPackage))) throw new Error(`${vsDataPackage} is missing, so a change to it would go unseen`)
  return treeFingerprint(root, ['catalogue', ...materializeFiles, vsDataPackage])
}

/**
 * package.json holds release metadata and tooling, none of which changes what the compiler produces, and the bundle
 * is only hashed. The release bumps its version on every merge and scripts change often, so it would otherwise
 * invalidate every prepared catalogue.
 */
const withoutPackageJson = (root: string): Plugin => ({
  name: 'without-package-json',
  enforce: 'pre',
  load(id) {
    if (path.basename(id) !== 'package.json' || path.dirname(fs.realpathSync(id)) !== fs.realpathSync(root)) return null
    return '{}'
  },
})

/** The compiler's entry points bundled with every dependency they reach. */
async function compilerBundle(root: string) {
  const result = (await build({
    configFile: false,
    envDir: false,
    // No variable carries this prefix, so the image build's PostHog settings never reach the hash.
    envPrefix: 'PRAETORIUM_COMPILER_FINGERPRINT_',
    plugins: [withoutPackageJson(root)],
    logLevel: 'silent',
    mode: 'production',
    root,
    ssr: { noExternal: true },
    build: {
      ssr: true,
      write: false,
      minify: false,
      reportCompressedSize: false,
      rolldownOptions: {
        input: compilerEntries.map((entry) => path.join(root, entry)),
        // Module markers name each module's path, which depends on where dependencies are installed.
        experimental: { attachDebugInfo: 'none' },
        output: { entryFileNames: '[name].mjs', chunkFileNames: '[name].mjs', comments: false },
      },
    },
  })) as Rolldown.RolldownOutput | Rolldown.RolldownOutput[]
  return [result].flat().flatMap(({ output }) => output)
}

/**
 * Identifies the catalogue compiler by its bundle, so only a change to code the compiler runs
 * invalidates prepared catalogues. Comments, formatting, unused exports and unrelated modules or
 * packages never reach the bundle.
 */
export async function compilerFingerprint(root = process.cwd()) {
  const hash = createHash('sha256')
  const outputs = await compilerBundle(root)
  for (const output of outputs.toSorted((left, right) => left.fileName.localeCompare(right.fileName)))
    hash
      .update(output.fileName)
      .update('\0')
      .update(output.type === 'chunk' ? output.code : output.source)
      .update('\0')
  return hash.update(treeFingerprint(root, compilerFiles)).digest('hex')
}
