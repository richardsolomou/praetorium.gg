import { signInAsPreview } from './account'
import { downloadOfflineAppAtOnce, waitForOfflineApp } from './offline'
import { expect, test } from './test'

/**
 * Holds React's next few tasks once the shell has hydrated, so everything the shell starts, such as restoring what the
 * device saved, has landed by the time a slow phone would hydrate the page inside it.
 */
const SLOW_SCREEN = `(() => {
  const post = MessagePort.prototype.postMessage
  let held = 0
  MessagePort.prototype.postMessage = function (...message) {
    if (held < 4 && document.documentElement?.hasAttribute('data-hydrated')) {
      held++
      setTimeout(() => post.apply(this, message), 400)
    } else post.apply(this, message)
  }
})()`

/** One page of each kind that draws what a returning player's device saves. */
const PAGES = [
  '/',
  '/simulator',
  '/rosters',
  '/battles',
  '/friends',
  '/groups',
  '/tournaments',
  '/collection',
  '/more',
  '/missions',
  '/rules/core-rules/stratagems',
  '/factions/necrons/datasheets/chronomancer',
  '/docs/modifiers',
]

test('a returning player’s pages hydrate as the server drew them', { tag: '@catalogue' }, async ({ page, context }) => {
  await downloadOfflineAppAtOnce(page)
  await signInAsPreview(page)
  await page.goto('/simulator')
  await page.getByRole('button', { name: 'Try an example', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Recent simulations' })).toBeVisible()
  // Each page opened once puts its answers among those the device saves.
  await Promise.all(
    PAGES.map(async (path) => {
      const visited = await context.newPage()
      await visited.goto(path)
      await visited.waitForLoadState('networkidle')
      await visited.close()
    }),
  )
  await waitForOfflineApp(page)
  await page.close()

  await context.addInitScript(SLOW_SCREEN)
  await Promise.all(
    PAGES.map(async (path) => {
      const reopened = await context.newPage()
      await reopened.goto(path)
      // The copy is in use and React holds the page's own elements, hydrated or drawn again.
      await reopened.waitForFunction(
        () =>
          window.PraetoriumReferenceCache?.version === 2 &&
          Object.keys(document.querySelector('main') ?? {}).some((key) => key.startsWith('__reactFiber$')),
      )
      await reopened.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    }),
  )
  // `e2e/test.ts` fails the test if any of them was drawn again.
})
