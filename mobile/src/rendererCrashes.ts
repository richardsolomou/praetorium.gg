const CRASH_WINDOW_MS = 30_000
const CRASH_LIMIT = 3

/** Counts the web view's lost pages, so one that dies as soon as it loads stops being loaded again. */
export function rendererCrashes(now: () => number = Date.now) {
  let times: number[] = []
  return {
    /** Records a lost page and says whether to stop loading it. */
    lost() {
      const time = now()
      times = [...times.filter((earlier) => time - earlier < CRASH_WINDOW_MS), time]
      return times.length >= CRASH_LIMIT
    },
    forget() {
      times = []
    },
  }
}

/** The error report for a lost page, or null for one the system closed to free memory while the app was away. */
export function rendererCrashReport({ away, stopped, didCrash }: { away: boolean; stopped: boolean; didCrash?: boolean }) {
  // Only Android says whether the page crashed, so an iPhone's loss in the background counts as the system's doing.
  if (away && !didCrash && !stopped) return null
  return {
    recovery: stopped ? 'stopped' : 'reloaded',
    did_crash: didCrash ?? null,
    // The stack only shows the bundled event handler, which moves with each build and would open a new issue for each.
    $exception_fingerprint: 'web-renderer',
  }
}
