import { expect, test, type Page } from './test'
import {
  chooseRosterDefault,
  seededRoster,
  signUp,
  uniqueName,
  expectNoPageOverflow,
  setRosterAccess,
  recordSaves,
  openLibraryShare,
  openRosterShare,
  PHONE,
  retryUntilVisible,
} from './account'
import { savedWork } from './storage'

/** Turns the open page into a native shell that can share, recording the last message it is sent on the root element. */
const offerNativeShare = (page: Page) =>
  page.evaluate(() => {
    window.PraetoriumNative = { bridgeVersion: 3, capabilities: ['share'] }
    window.ReactNativeWebView = {
      postMessage: (message) => document.documentElement.setAttribute('data-native-message', message),
    }
    window.dispatchEvent(new CustomEvent('praetorium-native-capabilities'))
  })

test('a private roster can be shared, indexed only while public, and made private again', async ({ browser }) => {
  const context = await browser.newContext()
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const page = await context.newPage()
  await signUp(page, uniqueName('Sharer'))
  await page.goto('/profile')
  await expect(page.getByRole('group', { name: 'Roster visibility' }).getByRole('button', { name: /^Public/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await chooseRosterDefault(page, 'Private')
  await page.setViewportSize({ width: 1440, height: 900 })
  await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Shareable roster' })
  const rosterShareDialog = await openRosterShare(page)
  await expect(rosterShareDialog.getByRole('radio', { name: /^Private/ })).toBeChecked()
  await expect(rosterShareDialog).toContainText('You and friends you lend it to. A battle still shows the list as it was fielded')
  await page.keyboard.press('Escape')
  // A list started from a reference page takes the player's default without asking.
  await page.goto('/factions/necrons/detachments/awakened-dynasty')
  await retryUntilVisible(page.getByRole('button', { name: /^Faction: / }), () =>
    page.getByRole('button', { name: 'Start a roster', exact: true }).click(),
  )
  await expect((await openRosterShare(page)).getByRole('radio', { name: /^Private/ })).toBeChecked()
  await page.keyboard.press('Escape')
  await page.goto('/profile')
  const privateDefault = page.getByRole('group', { name: 'Roster visibility' }).getByRole('button', { name: /^Private/ })
  await expect(privateDefault).toContainText('You and friends you lend it to. A battle still shows the list as it was fielded')
  await expect(privateDefault).toHaveAttribute('aria-pressed', 'true')
  await page.goto('/rosters')

  // Scoped to the row, because 'Unlisted' and 'Private' also appear in the menu
  // items that change them and would otherwise match before the change lands, and
  // to the visible label, because a phone reads it in the row's details line instead.
  const row = page.locator('[data-roster="Shareable roster"]')

  await page.setViewportSize({ width: 390, height: 900 })
  // Both the right-click and overflow menus reach the same share dialog, which fits a phone.
  for (const menu of ['context', 'overflow']) {
    if (menu === 'context') await row.click({ button: 'right' })
    else await page.getByRole('button', { name: 'Actions for Shareable roster' }).click()
    await page.getByRole('menuitem', { name: /^Share…/ }).click()
    const dialog = page.getByRole('dialog', { name: 'Share Shareable roster' })
    await expect(dialog.getByRole('radio', { name: /^Private/ })).toBeChecked()
    await expect(dialog).toContainText('Copying it makes the roster unlisted.')
    await expect(dialog.getByRole('button', { name: 'Make unlisted and copy', exact: true })).toBeInViewport()
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect(page.getByRole('menu')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('menu')).toBeHidden()
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  const share = await openLibraryShare(page, 'Shareable roster')
  await share.getByRole('button', { name: 'Make unlisted and copy', exact: true }).click()
  await expect(share.getByRole('radio', { name: /^Unlisted/ })).toBeChecked()
  await expect(row.getByText('Unlisted').filter({ visible: true })).toBeVisible()
  // Polled, because the link is copied only once the visibility change comes back.
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toMatch(/\/rosters\/[^/]+$/)
  const sharedUrl = await page.evaluate(() => navigator.clipboard.readText())

  await page.setViewportSize(PHONE)
  await page.goto(sharedUrl)
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex')
  await expect((await openRosterShare(page)).getByRole('button', { name: 'Copy link', exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await offerNativeShare(page)
  const rosterShare = (await openRosterShare(page)).getByRole('button', { name: 'Share link', exact: true })
  await expect(rosterShare).toBeEnabled()
  await rosterShare.click()
  await expect
    .poll(() => page.locator('html').getAttribute('data-native-message'))
    .toBe(JSON.stringify({ version: 3, type: 'native-share', url: sharedUrl, title: 'Shareable roster' }))

  const anonymous = await (await browser.newContext()).newPage()
  await anonymous.goto(sharedUrl)
  await expect(anonymous.getByRole('textbox', { name: 'List name' })).toHaveValue('Shareable roster')
  const previewPath = `/api/previews${new URL(sharedUrl).pathname}`
  const preview = await anonymous.request.get(previewPath)
  expect(preview.status()).toBe(200)
  expect(preview.headers()['cache-control']).toBe('no-store')

  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 1440, height: 900 })
  await setRosterAccess(page, 'Public')
  const { pathname } = new URL(sharedUrl)
  await page.goto(`${pathname}?print=true`)
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', new URL(pathname, page.url()).href)
  await expect(page.locator('meta[name="robots"]')).toHaveCount(0)

  await page.goto('/rosters')
  const unshare = await openLibraryShare(page, 'Shareable roster')
  await unshare.getByText('Private', { exact: true }).click()
  await expect(unshare.getByRole('radio', { name: /^Private/ })).toBeChecked()
  await expect(row.getByText('Private').filter({ visible: true })).toBeVisible()
  await anonymous.reload()
  await expect(anonymous.getByRole('heading', { name: 'No such roster' })).toBeVisible()
  expect((await anonymous.request.get(previewPath)).status()).toBe(404)
  await page.setViewportSize({ width: 390, height: 900 })
  await page.goto('/privacy')
  await expectNoPageOverflow(page)
})

test('editable detail waits for public access to save before sharing, then copies its link once per click', async ({ browser }) => {
  const context = await browser.newContext()
  const page = await context.newPage()
  await signUp(page, uniqueName('Detail sharer'))
  await chooseRosterDefault(page, 'Private')
  await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Detail share' })
  const sharedUrl = page.url()
  const anonymous = await (await browser.newContext()).newPage()
  const previewPath = `/api/previews${new URL(sharedUrl).pathname}`
  await offerNativeShare(page)

  const { promise: saveHeld, resolve: releaseSave } = Promise.withResolvers<void>()
  const { promise: saveStarted, resolve: markSaveStarted } = Promise.withResolvers<void>()
  await page.route('**/_serverFn/**', async (route) => {
    const body = route.request().postData()
    if (route.request().method() === 'POST' && body?.includes('"unlisted"')) {
      markSaveStarted()
      await saveHeld
    }
    await route.continue()
  })

  const share = await openRosterShare(page)
  try {
    await share.getByText('Unlisted', { exact: true }).click()
    await saveStarted
    await expect(share.getByRole('radio', { name: /^Unlisted/ })).toBeDisabled()
    expect((await anonymous.request.get(previewPath, { timeout: 5000 })).status()).toBe(404)
    expect(await page.locator('html').getAttribute('data-native-message')).toBeNull()
  } finally {
    releaseSave()
  }
  await expect(share.getByRole('radio', { name: /^Unlisted/ })).toBeChecked()
  await share.getByRole('button', { name: 'Share link', exact: true }).click()
  await expect.poll(() => page.locator('html').getAttribute('data-native-message')).toContain('"type":"native-share"')

  await anonymous.goto(sharedUrl)
  await expect(anonymous.getByLabel('List name')).toHaveValue('Detail share')

  // Without the native shell, copying the saved link reports progress beside the header and copies once per click.
  await page.unroute('**/_serverFn/**')
  await page.reload()
  await expect(page.locator('[data-roster-builder]')).toHaveAttribute('data-saving', 'false')
  await expect.poll(async () => (await savedWork(page))?.operations.length ?? 0).toBe(0)
  const saves = recordSaves(page)
  await page.evaluate(() => {
    const copies: string[] = []
    const { promise: held, resolve: releaseCopy } = Promise.withResolvers<void>()
    Object.assign(window, { copies, releaseCopy })
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          copies.push(text)
          await held
        },
      },
    })
  })

  const dialog = await openRosterShare(page)
  const copy = dialog.getByRole('button', { name: 'Copy link', exact: true })
  await copy.click()
  // A second press while the first copy is held must not copy again.
  await expect(copy).toBeDisabled()
  await page.evaluate(() => (window as unknown as { releaseCopy: () => void }).releaseCopy())

  await expect(dialog.getByRole('button', { name: 'Link copied', exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('status').filter({ hasText: 'Link copied.' })).toBeVisible()
  const { origin, pathname } = new URL(page.url())
  expect(await page.evaluate(() => (window as unknown as { copies: string[] }).copies)).toEqual([`${origin}${pathname}`])
  expect(saves).toEqual([])
  await expect(page.getByText('Link copied.')).toBeHidden()
})
