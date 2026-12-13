import { useEffect, useState } from 'react'
import { afterPaint } from '../../afterPaint'
import { withoutRecoveryKeys } from '../../routeErrors'
import { useHydrated } from '../../useClientValue'
import { returnsToScroll } from './nativeTabs'
import { compactChrome } from './useCompactChrome'

/**
 * Whether a phone screen opening now should draw only its first rows, adding the rest once it has painted: a long
 * list takes a phone most of a tab switch to draw.
 *
 * Only a screen opened in the browser stages, decided as it mounts. One the server drew hydrates whole, as the server
 * sent it. One opened at a fragment, or one its tab returns to partway down, draws whole, so the part it lands on is
 * there and the scroll it restores has the page's height.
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
