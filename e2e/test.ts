import { test as base, type Page, type Response } from '@playwright/test'

/**
 * Resolves a page load once the app has hydrated, as `AppShell` marks the document,
 * because a click before hydration reaches no handler and the test then waits out its timeout.
 * A load that asks to stop at `commit` or `domcontentloaded` gets the server's frame instead.
 * A resize resolves once its media queries apply, a frame later, so a measurement reads the new layout.
 */
function awaitSettled(page: Page) {
  const hydrated = async (response: Response | null) => {
    if (response?.headers()['content-type']?.includes('text/html'))
      await page.waitForFunction(() => document.documentElement.hasAttribute('data-hydrated'), null, { timeout: 30_000 })
    return response
  }
  const early = (waitUntil?: string) => waitUntil === 'commit' || waitUntil === 'domcontentloaded'
  const goto = page.goto.bind(page)
  const reload = page.reload.bind(page)
  page.goto = async (url, options) => {
    const response = await goto(url, options)
    return early(options?.waitUntil) ? response : hydrated(response)
  }
  page.reload = async (options) => {
    const response = await reload(options)
    return early(options?.waitUntil) ? response : hydrated(response)
  }
  const setViewportSize = page.setViewportSize.bind(page)
  page.setViewportSize = async (size) => {
    await setViewportSize(size)
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
  }
}

export const roundSummary = (page: Page) => page.locator('[data-round-summary]')

/**
 * A battle covers itself with its scores whenever a round ends, which would stand in front of every
 * spec that plays across one. Each battle reads as having had every summary seen, unless a spec sets
 * `showRoundSummaries` on the page's window first, as one about the summary does.
 */
const SEEN_ROUND_SUMMARIES = `(() => {
  const getItem = Storage.prototype.getItem
  Storage.prototype.getItem = function (key) {
    if (!window.showRoundSummaries && typeof key === 'string' && key.startsWith('praetorium.round-summary.'))
      return '{"round":99,"finished":true}'
    return getItem.call(this, key)
  }
})()`

/**
 * A page saves the whole application and its rules for offline use ten seconds after it settles, some 900 files that the
 * browser fetches, unpacks and stores beside whatever the test is doing. No test needs that unless it is about the saved
 * copy or the rules on the device, and those ask for it with `downloadOfflineAppAtOnce` or `downloadOfflineAppAfterPause`.
 */
const HELD_OFFLINE_DOWNLOAD = 'window.PraetoriumOfflineDownloadDelayMs = 3_600_000'

export const test = base.extend<{ closeOpenedContexts: void }>({
  context: async ({ context, javaScriptEnabled }, use) => {
    // Playwright opens this context through `browser.newContext`, which attaches the wait before this option is known.
    context.off('page', awaitSettled)
    if (javaScriptEnabled) context.on('page', awaitSettled)
    await use(context)
  },
  /** Closes the contexts a test opens with `browser.newContext()`; Playwright closes only those its fixtures create. */
  closeOpenedContexts: [
    async ({ browser }, use) => {
      const existing = new Set(browser.contexts())
      const newContext = browser.newContext.bind(browser)
      browser.newContext = async (options) => {
        const context = await newContext(options)
        if (options?.javaScriptEnabled !== false) context.on('page', awaitSettled)
        await context.addInitScript({ content: SEEN_ROUND_SUMMARIES })
        await context.addInitScript({ content: HELD_OFFLINE_DOWNLOAD })
        return context
      }
      await use()
      browser.newContext = newContext
      await Promise.all(
        browser
          .contexts()
          .filter((context) => !existing.has(context))
          .map((context) => context.close()),
      )
    },
    { auto: true },
  ],
})

export { devices, expect } from '@playwright/test'
export type { Browser, Locator, Page } from '@playwright/test'
