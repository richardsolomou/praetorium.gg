import { writeStoredValue } from './storedValue'

/** Nothing reads these any more; they are left by devices that loaded rules text from community sources. */
export function forgetRulesTextSources() {
  writeStoredValue('praetorium-text-sources', null)
  if (typeof caches !== 'undefined') void caches.delete('praetorium-rules-text-v1').catch(() => {})
}
