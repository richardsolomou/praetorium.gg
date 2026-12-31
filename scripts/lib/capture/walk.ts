import { appendFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import type { BrowserContext } from '@playwright/test'
import { expect, screenHydrated, test, type Browser, type Locator, type Page } from '../../../e2e/test'
import { capture, PAGE_ERRORS } from './options'
import { viewers } from './viewers'

/** Run once per screen size, each in a browser of its own; `shoot` pictures the page as it stands, or one part of it. */
export type Walk = (walk: {
  page: Page
  browser: Browser
  shoot: (name: string, target?: Page | Locator) => Promise<void>
}) => Promise<void>

const { paths, script, as, directory } = capture()

const nameOf = (url: string) => url.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'home'

test(script ? path.basename(script) : paths.join(' '), async ({ page, browser }, { project }) => {
  const pageErrors: string[] = []
  const seen = new Set<string>()
  const report = (kind: string, at: Page | null, message: string) => {
    const line = `${project.name} ${kind} on ${at ? new URL(at.url()).pathname : 'a closed page'}: ${message}`
    if (!seen.has(line)) console.log(line)
    seen.add(line)
    return line
  }
  /** Kept past the retry, which would otherwise pass over what goes wrong only sometimes. */
  const keep = (line: string) => appendFileSync(path.join(directory, PAGE_ERRORS), `${line}\n`)
  const watch = (context: BrowserContext) => {
    context.on('weberror', (error) => {
      const line = report('page error', error.page(), error.error().message)
      pageErrors.push(line)
      // A module that never arrived is the interruption the retry is there for.
      if (!error.error().message.startsWith('Failed to fetch dynamically imported module')) keep(line)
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
    await target.screenshot({ path: path.join(directory, `${name}-${project.name}.png`), animations: 'disabled', style })
  }

  if (as) await viewers[as](page)
  if (script) {
    const { default: walk } = (await import(pathToFileURL(script).href)) as { default?: Walk }
    if (typeof walk !== 'function') throw new Error(`${script} has no default function to run`)
    await walk({ page, browser, shoot: (name, target) => shoot(name, target) })
  }
  for (const url of paths) {
    const status = (await page.goto(url))?.status() ?? 0
    if (status >= 400) keep(report('error answer', page, `HTTP ${status}`))
    await screenHydrated(page)
    // Late data still draws after hydration, and a live battle never goes idle.
    await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => undefined)
    // A new medal's toast covers whatever the page shows.
    await shoot(nameOf(url), page, '[data-sonner-toaster] { display: none !important; }')
    expect.soft(status, `${url} answered`).toBeLessThan(400)
  }
  expect(pageErrors, 'errors the pages threw').toEqual([])
})
