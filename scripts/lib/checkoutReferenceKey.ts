import { runtimeCacheKey } from './catalogueRuntimeCache'
import { compilerFingerprint } from './compilerSources'
import { referenceBundleKey } from './offlineReferenceCache'

/** For build tools only, since it bundles the compiler. */
export async function checkoutReferenceKey(directory: string) {
  return referenceBundleKey(directory, runtimeCacheKey(directory, await compilerFingerprint()))
}
