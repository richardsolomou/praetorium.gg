import { useEffect, useState } from 'react'
import { afterPaint } from '../../afterPaint'
import { withoutRecoveryKeys } from '../../routeErrors'
import { useHydrated } from '../../useClientValue'
import { returnsToScroll } from './nativeTabs'
import { compactChrome } from './useCompactChrome'

/**
 * Only a screen opened in the browser stages: one the server drew hydrates whole, and one opened at a fragment or returned to
 * partway down needs its full height.
 */
export function useLightFirstPaint() {
  const hydrated = useHydrated()
  const [staging, setStaging] = useState(
    () =>
      hydrated &&
      compactChrome() &&
      !window.location.hash &&
      !returnsToScroll(withoutRecoveryKeys(window.location.pathname + window.location.search + window.location.hash)),
  )
  useEffect(() => {
    if (!staging) return
    let current = true
    void afterPaint().then(() => {
      if (current) setStaging(false)
    })
    return () => {
      current = false
    }
  }, [staging])
  return staging
}
