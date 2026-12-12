import './client/polyfills'
import './client/translationGuard'
import { StrictMode, startTransition } from 'react'
import { StartClient } from '@tanstack/react-start/client'
import { guardTouchesUntilHydrated } from './client/hydrationTouchGuard'
import { readAppSnapshot } from './client/offline/appStorage'
import { hydrate } from './client/posthog'

guardTouchesUntilHydrated(window)

void readAppSnapshot()
  .catch(() => null)
  .then((snapshot) => {
    window.PraetoriumAppSnapshot = snapshot ?? undefined
    if (window.PraetoriumOffline) {
      void import('./client/offline/entry')
    } else {
      startTransition(() => {
        hydrate(
          document,
          <StrictMode>
            <StartClient />
          </StrictMode>,
        )
      })
    }
  })
