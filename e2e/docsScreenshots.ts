import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import type { Locator } from '@playwright/test'
import { SCREENSHOT_SCALE, screenshotSizesJson } from '../src/client/features/docs/screenshotSizes'
import { test } from './test'

const DIRECTORY = 'src/client/features/docs/screenshots'

/** These specs overwrite committed images, so they run only with `DOCS_SCREENSHOTS=1`. */
export function docsScreenshots() {
  test.use({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: SCREENSHOT_SCALE })
}

/** `padded` adds room where a control sits flush with the frame's edge, which would cut its outline off. */
export async function capture(name: string, frame: Locator, highlight?: Locator, { padded = false } = {}) {
  await frame.scrollIntoViewIfNeeded()
  if (padded) await frame.evaluate((element) => ((element as HTMLElement).style.padding = '12px'))
  if (highlight) await highlight.evaluate((element) => element.setAttribute('data-docs-highlight', ''))
  await frame.screenshot({
    path: `${DIRECTORY}/${name}.png`,
    animations: 'disabled',
    caret: 'hide',
    // Toasts such as a new achievement land over whatever the frame shows.
    style:
      '[data-docs-highlight] { outline: 2px solid var(--color-parchment) !important; outline-offset: 3px !important; } [data-sonner-toaster] { display: none !important; }',
  })
  if (highlight) await highlight.evaluate((element) => element.removeAttribute('data-docs-highlight'))
  if (padded) await frame.evaluate((element) => ((element as HTMLElement).style.padding = ''))
  // Rebuilt from every file on disk, so parallel workers each write the complete set.
  const files = readdirSync(DIRECTORY).filter((file) => file.endsWith('.png'))
  writeFileSync(
    `${DIRECTORY}/sizes.json`,
    screenshotSizesJson(files.map((file) => [file.slice(0, -'.png'.length), readFileSync(`${DIRECTORY}/${file}`)])),
  )
}
