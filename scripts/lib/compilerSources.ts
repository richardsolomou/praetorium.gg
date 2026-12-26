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

/**
 * A published live catalogue is reused while this fingerprint matches, so a change to how a release is compacted would otherwise
 * never reach it.
 */
const materializeFiles = [
  'scripts/lib/catalogueMaterialize.ts',
  'scripts/lib/catalogueComposition.ts',
  'src/server/catalogueComposition.ts',
  'src/server/vsDataRelease.ts',
  'src/core/vsDataConstruction.ts',
  'src/shared/frozenNames.ts',
  'src/shared/vsData.ts',
  'src/shared/vsDataCombat.ts',
  'src/shared/vsDataEffectBlocks.ts',
  'src/shared/vsDataEffectTimings.ts',
  'src/shared/vsDataEffects.ts',
  'src/shared/vsDataStatChanges.ts',
  // Each served option's taker and limits are worded here at compaction.
  'src/shared/vsDataOptionLimits.ts',
  'src/shared/vsDataServedOptions.ts',
]

/** The installed joins compact a release, so a new version compacts anew. */
const vsDataPackage = 'node_modules/vs-data/dist'

export function catalogueAuthoring() {
  const root = process.cwd()
  // `treeFingerprint` skips a missing input, which here would leave every later package version out without a sign of it.
  if (!fs.existsSync(path.join(root, vsDataPackage))) throw new Error(`${vsDataPackage} is missing, so a change to it would go unseen`)
  return treeFingerprint(root, ['catalogue', ...materializeFiles, vsDataPackage])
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

/** Hashes the compiler's bundle, so comments, formatting, unused exports and unrelated modules invalidate nothing. */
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
