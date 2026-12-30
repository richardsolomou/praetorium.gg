import type { Page } from '@playwright/test'
import { expect, test } from './test'
import { retryUntilVisible, signIn, signUp, uniqueName } from './account'

const bell = (page: Page) => page.locator('[data-web-app-chrome] [data-notifications-button]')

test('a friend request shows on every device the recipient uses, and answering it on one clears it on both', async ({ browser }) => {
  const alice = await (await browser.newContext()).newPage()
  const bob = await (await browser.newContext()).newPage()
  const bobElsewhere = await (await browser.newContext()).newPage()
  const aliceName = uniqueName('Alice')
  const bobName = uniqueName('Bob')
  const account = await signUp(bob, bobName)
  await bob.goto('/')
  await signIn(bobElsewhere, account.email, account.password)
  await bobElsewhere.waitForURL('/')
  const aliceAccount = await signUp(alice, aliceName)

  await alice.goto('/friends')
  const sent = alice.locator('section').filter({ hasText: 'Sent requests' }).filter({ hasText: bobName })
  await retryUntilVisible(sent, async () => {
    await alice.getByPlaceholder('Search by account name').fill(bobName)
    await alice.locator(`[data-person="${bobName}"]`).getByRole('button', { name: 'Add friend' }).click({ timeout: 1_000 })
  })

  await expect(bell(bob)).toHaveAccessibleName('Notifications, 1 to do')
  await expect(bell(bobElsewhere)).toHaveAccessibleName('Notifications, 1 to do')

  await expect(bobElsewhere.locator('[data-unread-friends]')).toBeAttached()

  await bell(bob).click()
  await bob
    .locator('[data-to-do]')
    .getByRole('link', { name: `${aliceName} wants to be your friend` })
    .click()
  const request = bob.locator('section').filter({ hasText: 'Friend requests' }).filter({ hasText: aliceName })
  await expect(request).toBeVisible()
  // Opening it is not answering it, so it stays to do.
  await expect(bell(bob)).toHaveAccessibleName('Notifications, 1 to do')
  await request.getByRole('button', { name: 'Accept' }).click()
  await expect(bell(bob)).toHaveAccessibleName('Notifications')
  await expect(bell(bobElsewhere)).toHaveAccessibleName('Notifications')
  await expect(bobElsewhere.locator('[data-unread-friends]')).toHaveCount(0)

  // The answer is news to Alice, which they delete for good.
  const news = alice.locator('[data-notice]').filter({ hasText: bobName })
  await bell(alice).click()
  await expect(news).toBeVisible()
  await alice.getByRole('button', { name: /^Delete notification:/ }).click()
  await expect(news).toHaveCount(0)
  await expect(alice.getByText('Nothing new')).toBeVisible()
  await alice.reload()
  await retryUntilVisible(alice.getByText('Nothing new'), () => bell(alice).click({ timeout: 1_000 }))
  await expect(news).toHaveCount(0)

  // An app that was closed meanwhile is told on opening, so it dismisses the push it was sent.
  const app = await (await browser.newContext()).newPage()
  await app.goto('/')
  await signIn(app, aliceAccount.email, aliceAccount.password)
  await app.waitForURL('/')
  await app.addInitScript(() => {
    const told: string[] = []
    Object.assign(window, {
      told,
      PraetoriumNative: { bridgeVersion: 3, capabilities: ['notice-sync'] },
      ReactNativeWebView: { postMessage: (message: string) => told.push(message) },
    })
  })
  await app.goto('/rosters')
  await expect
    .poll(async () =>
      (await app.evaluate(() => (window as unknown as { told: string[] }).told))
        .map((message) => JSON.parse(message) as { type: string; readIds?: string[]; unread?: number })
        .flatMap(({ type, readIds, unread }) => (type === 'native-notices' ? [[readIds?.length, unread]] : []))
        .at(-1),
    )
    .toEqual([1, 0])
})
