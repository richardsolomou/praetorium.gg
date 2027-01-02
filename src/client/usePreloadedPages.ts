import { useRouter } from '@tanstack/react-router'
import { useEffect } from 'react'
import { afterInitialScreen, usableConnection } from './offline/background'

type Page = { roster: string } | { battle: string } | { group: string } | { friend: string }

/** How many of a list's rows are worth loading, as the first few are the likeliest to be pressed. */
const PAGES_PRELOADED = 3
/** Long enough that a press made as the list appears has the connection to itself. */
const PRELOADED_AFTER_MS = 1_000

/** Loads the first of these pages, their code and what they read, once the one on screen has settled, so they open at once. */
export function usePreloadedPages(pages: readonly Page[]) {
  const router = useRouter()
  const first = JSON.stringify(pages.slice(0, PAGES_PRELOADED))
  useEffect(() => {
    const preload = (page: Page) => {
      if ('roster' in page) return router.preloadRoute({ to: '/rosters/$id', params: { id: page.roster } })
      if ('battle' in page) return router.preloadRoute({ to: '/battles/$token', params: { token: page.battle } })
      if ('group' in page) return router.preloadRoute({ to: '/groups/$token', params: { token: page.group } })
      return router.preloadRoute({ to: '/friends/$userId', params: { userId: page.friend } })
    }
    return afterInitialScreen(
      router,
      () => {
        if (!usableConnection()) return
        for (const page of JSON.parse(first) as Page[]) void preload(page).catch(() => undefined)
      },
      PRELOADED_AFTER_MS,
    )
  }, [first, router])
}
