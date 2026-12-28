import { expect, test as base, type Page, type Response } from '@playwright/test'

/**
 * A click before hydration reaches no handler. A load stopping at `commit` or `domcontentloaded` gets the server's frame, and a
 * resize resolves a frame later, once its media queries apply.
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
  const goBack = page.goBack.bind(page)
  const goForward = page.goForward.bind(page)
  page.goto = async (url, options) => {
    const response = await goto(url, options)
    return early(options?.waitUntil) ? response : hydrated(response)
  }
  page.reload = async (options) => {
    const response = await reload(options)
    return early(options?.waitUntil) ? response : hydrated(response)
  }
  page.goBack = async (options) => {
    const response = await goBack(options)
    return early(options?.waitUntil) ? response : hydrated(response)
  }
  page.goForward = async (options) => {
    const response = await goForward(options)
    return early(options?.waitUntil) ? response : hydrated(response)
  }
  const setViewportSize = page.setViewportSize.bind(page)
  page.setViewportSize = async (size) => {
    await setViewportSize(size)
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
  }
}

/** What React reports, in a production build, when the browser's first render differs from the page the server drew. */
const HYDRATION_ERROR = /Minified React error #(?:418|423|425);/

/** Resolves once React holds the screen's own elements, later than the shell's `data-hydrated`, whether it hydrated them or drew them again. */
export const screenHydrated = (page: Page) =>
  page.waitForFunction(() => Object.keys(document.querySelector('main') ?? {}).some((key) => key.startsWith('__reactFiber$')))

export const roundSummary = (page: Page) => page.locator('[data-round-summary]')

/**
 * The round summary would cover every spec that plays across a round; one about it sets `showRoundSummaries` on the window
 * first.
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
 * Without a graphics card a blur is redrawn every frame. `will-change` keeps its effect on fixed descendants; the battle's bar
 * has no blur on wide screens, so there it gets neither.
 */
const NO_BACKDROP_BLUR = `(() => {
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(\`
    [class*="backdrop-blur"] { backdrop-filter: none !important; will-change: backdrop-filter }
    @media (width >= 64rem) { [class~="lg:backdrop-filter-none"] { will-change: auto } }
  \`)
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]
})()`

export const test = base.extend<{ closeOpenedContexts: void }>({
  context: async ({ context, javaScriptEnabled }, use) => {
    // Playwright opens this context through `browser.newContext`, which attaches the wait before this option is known.
    context.off('page', awaitSettled)
    if (javaScriptEnabled) context.on('page', awaitSettled)
    await use(context)
  },
  /**
   * Playwright closes only the contexts its fixtures create; React drawing a page again flashes and drops any press on it, so
   * that fails any test.
   */
  closeOpenedContexts: [
    async ({ browser }, use) => {
      const existing = new Set(browser.contexts())
      const newContext = browser.newContext.bind(browser)
      const redrawn: string[] = []
      browser.newContext = async (options) => {
        const context = await newContext(options)
        context.on('weberror', (error) => {
          const { message } = error.error()
          if (HYDRATION_ERROR.test(message)) redrawn.push(`${error.page()?.url()}: ${message}`)
        })
        if (options?.javaScriptEnabled !== false) context.on('page', awaitSettled)
        await context.addInitScript({ content: SEEN_ROUND_SUMMARIES })
        if (!process.env.DOCS_SCREENSHOTS) await context.addInitScript({ content: NO_BACKDROP_BLUR })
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
      expect(redrawn, 'pages drawn again because they did not match what the server drew').toEqual([])
    },
    { auto: true },
  ],
})

export { devices, expect } from '@playwright/test'
export type { Browser, Locator, Page, Route } from '@playwright/test'
