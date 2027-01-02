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
 * Ungrouped, each shared module gets its own file and a page loads up to 280. What every page loads goes into two files, since a
 * release changes the app's code far more often than its packages.
 */
export const clientChunkGroups: ChunkGroup[] = [
  { name: 'telemetry', test: /[\\/]node_modules[\\/](?:posthog-js|@posthog[\\/]core)[\\/]/, priority: 4 },
  { name: 'icons', test: /[\\/]node_modules[\\/]lucide-react[\\/]/, priority: 3 },
  { name: (id, modules) => (onlyPackages(id, modules) ? 'packages' : null), test: PACKAGES, tags: ['$initial'], priority: 2 },
  { name: 'app', test: /\.[cm]?[jt]sx?$/, tags: ['$initial'], priority: 1 },
]
