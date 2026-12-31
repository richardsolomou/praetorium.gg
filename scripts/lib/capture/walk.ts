import { appendFileSync, readdirSync, rmSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import type { BrowserContext } from '@playwright/test'
import { expect, screenHydrated, test, type Browser, type Locator, type Page } from '../../../e2e/test'
import { baseURL } from '../../../e2e/stackEnv'
import { capture, FAILURES, INTERRUPTED } from './options'
import { viewers } from './viewers'

/** Run once per screen size, each in a browser of its own; `shoot` pictures the page as it stands, or one part of it. */
export type Walk = (walk: {
  page: Page
  browser: Browser
  shoot: (name: string, target?: Page | Locator) => Promise<void>
}) => Promise<void>

const { paths, script, as, directory } = capture()

const nameOf = (url: string) => url.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'home'

/** A page may add to the query it was asked with, as a filter's default, but not drop or change any of it. */
const answers = (landed: URL, asked: URL) =>
  landed.origin === asked.origin &&
  landed.pathname === asked.pathname &&
  [...asked.searchParams].every(([name, value]) => landed.searchParams.getAll(name).includes(value))

test(script ? path.basename(script) : paths.join(' '), async ({ page, browser }, { project, annotations }) => {
  const suffix = `-${project.name}.png`
  // A first attempt's pictures would pass for the retry's.
  for (const file of readdirSync(directory)) if (file.endsWith(suffix)) rmSync(path.join(directory, file))

  const seen = new Set<string>()
  const report = (kind: string, at: Page | string | null, message: string) => {
    const url = typeof at === 'string' ? at : at?.url()
    const line = `${project.name} ${kind} on ${url ? new URL(url).pathname : 'a closed page'}: ${message}`
    if (!seen.has(line)) console.log(line)
    seen.add(line)
    return line
  }
  const fail = (...reported: Parameters<typeof report>) => appendFileSync(path.join(directory, FAILURES), `${report(...reported)}\n`)
  const lostModules: string[] = []
  const watch = (context: BrowserContext) => {
    context.on('weberror', (error) => {
      const { message } = error.error()
      if (message.startsWith('Failed to fetch dynamically imported module')) lostModules.push(report('lost module', error.page(), message))
      else fail('page error', error.page(), message)
    })
    context.on('response', (response) => {
      if (response.status() < 400 || !response.request().isNavigationRequest() || response.frame().parentFrame()) return
      fail('error answer', response.url(), `HTTP ${response.status()}`)
    })
    context.on('requestfailed', (request) => {
      if (/ERR_(?:NETWORK_CHANGED|INTERNET_DISCONNECTED)/.test(request.failure()?.errorText ?? '')) annotations.push({ type: INTERRUPTED })
    })
    context.on('console', (message) => {
      // A stack without a PostHog key logs this on most pages.
      if (message.type() !== 'error' || message.text().includes('You must initialize PostHog before calling')) return
      report('console error', message.page(), message.text())
    })
  }
  browser.contexts().forEach(watch)
  browser.on('context', watch)

  const names = new Set<string>()
  const shoot = async (name: string, target: Page | Locator = page, style?: string) => {
    if (names.has(name)) throw new Error(`Two pictures are named ${name}`)
    names.add(name)
    const shown = 'page' in target ? target.page() : target
    // The server's own drawing looks finished before the screen holds its data or takes a press.
    await screenHydrated(shown)
    await target.screenshot({ path: path.join(directory, `${name}${suffix}`), animations: 'disabled', style })
    // React hands an error to this screen without the browser hearing of it.
    if (await shown.locator('[data-route-error]').first().isVisible()) fail('error screen', shown, `pictured in ${name}`)
  }

  if (as) await viewers[as](page)
  if (script) {
    const { default: walk } = (await import(pathToFileURL(script).href)) as { default?: Walk }
    if (typeof walk !== 'function') throw new Error(`${script} has no default function to run`)
    await walk({ page, browser, shoot: (name, target) => shoot(name, target) })
  }
  for (const url of paths) {
    await page.goto(url)
    await screenHydrated(page)
    // Late data still draws after hydration, and a live battle never goes idle.
    await page
      .waitForLoadState('networkidle', { timeout: 5_000 })
      .catch(() => report('still loading', page, 'pictured after 5 seconds, so data may be missing'))
    // A new medal's toast covers whatever the page shows.
    await shoot(nameOf(url), page, '[data-sonner-toaster] { display: none !important; }')
    if (!answers(new URL(page.url()), new URL(url, baseURL)))
      fail('another page', page, `${url} leads to ${page.url().replace(baseURL, '')}, so ask for that instead`)
  }
  expect(lostModules, 'modules that never arrived').toEqual([])
})
