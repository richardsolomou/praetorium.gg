import type { Rolldown } from 'vite'

type CodeSplitting = Exclude<NonNullable<Rolldown.OutputOptions['codeSplitting']>, boolean>
type ChunkGroup = NonNullable<CodeSplitting['groups']>[number]
type Modules = Parameters<Exclude<ChunkGroup['name'], string>>[1]

const PACKAGES = /[\\/]node_modules[\\/]/

/** Whether `from` and everything it imports come from packages. TanStack Start's own modules import the whole app. */
function onlyPackages(from: string, modules: Modules) {
  const seen = new Set([from])
  for (const id of seen) {
    if (/\.[cm]?[jt]sx?$/.test(id) && !PACKAGES.test(id)) return false
    for (const imported of modules.getModuleInfo(id)?.importedIds ?? []) seen.add(imported)
  }
  return true
}

/**
 * How the client build groups modules into files. Left to itself it gives each shared module, down to a single icon, a
 * file of its own, and a page then loads up to 280 of them. What every page loads goes into two files, apart because a
 * release changes the app's code far more often than its packages.
 */
export const clientChunkGroups: ChunkGroup[] = [
  { name: 'telemetry', test: (id) => id.includes('posthog-js') || id.includes('@posthog'), priority: 4 },
  { name: 'icons', test: /[\\/]node_modules[\\/]lucide-react[\\/]/, priority: 3 },
  { name: (id, modules) => (onlyPackages(id, modules) ? 'packages' : null), test: PACKAGES, tags: ['$initial'], priority: 2 },
  { name: 'app', test: /\.[cm]?[jt]sx?$/, tags: ['$initial'], priority: 1 },
]
