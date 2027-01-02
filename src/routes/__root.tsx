import { offlineData } from '../client/offline/runtime'
import { faviconUrl } from '../client/brand'
import { chunkRecoveryScript } from '../client/chunkRecovery'
import { FIRST_PAGE_SCRIPT } from '../client/firstPage'
import type { QueryClient } from '@tanstack/react-query'
import { createRootRouteWithContext } from '@tanstack/react-router'
import sofiaSans from '@fontsource-variable/sofia-sans-semi-condensed/files/sofia-sans-semi-condensed-latin-wght-normal.woff2?url'
import barlow from '@fontsource/barlow/files/barlow-latin-700-normal.woff2?url'
import { NotFoundPage } from '../client/components/NotFoundPage'
import { siteMeta } from '../client/linkPreview'
import { AppShell } from '../client/features/shell/AppShell'
import { warnIfSlow } from '../client/features/shell/slowLoader'
import { livePositions } from '../client/functions'
import { meQuery } from '../client/queries'
import { livePositionsKey } from '../client/queries/queryKeys'
import { RAIL_SCRIPT } from '../client/features/shell/railState'
import { APP_STORE_ID } from '../client/projectLinks'
import { APPS_SCRIPT } from '../client/features/home/appsBand'
import appCss from '../styles.css?url'

export const Route = createRootRouteWithContext<{ queryClient: QueryClient; origin: string }>()({
  // Before any loader reads, so a change the page's data lacks is always after these positions (`liveUpdates.ts`).
  beforeLoad: async ({ context }) => {
    if (typeof window !== 'undefined') return
    const positions = await livePositions().catch(() => null)
    if (positions) context.queryClient.setQueryData(livePositionsKey(), positions)
  },
  loader: async ({ context }) => {
    const startedAt = performance.now()
    await context.queryClient.query({ ...meQuery(), staleTime: 'static' })
    warnIfSlow('slow_root_loader', startedAt)
  },
  head: ({ match }) => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      // Safari on a phone turns long numbers into call links before React reads the page, which then no longer matches.
      { name: 'format-detection', content: 'telephone=no' },
      { name: 'theme-color', content: '#0f1113' },
      // Safari's own install banner.
      { name: 'apple-itunes-app', content: `app-id=${APP_STORE_ID}` },
      ...siteMeta(match.context.origin),
    ],
    scripts: [{ children: chunkRecoveryScript }, { children: FIRST_PAGE_SCRIPT }, { children: RAIL_SCRIPT }, { children: APPS_SCRIPT }],
    links: offlineData()
      ? []
      : [
          { rel: 'icon', href: faviconUrl, type: 'image/svg+xml' },
          { rel: 'stylesheet', href: appCss },
          ...[sofiaSans, barlow].map((href) => ({
            rel: 'preload' as const,
            href,
            as: 'font' as const,
            type: 'font/woff2',
            crossOrigin: 'anonymous' as const,
          })),
        ],
  }),
  component: AppShell,
  notFoundComponent: NotFoundPage,
})
