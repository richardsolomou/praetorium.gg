import { expect, test } from './test'
import { PREVIEW_EMAIL } from '../scripts/seedPreview'
import { currentTotp, enableAuthenticator, serverDrawnPage, signIn, signInAsPreview, signUp, uniqueName, signOut, PHONE } from './account'
import { PREVIEW_PLAYER_NAME } from '../scripts/lib/previewPeople'
import { screenshot } from './screenshots'

// The seeded administrator is shared by every attempt, so these tests never change its
// security settings and give each player they create a name of its own.

test('a player secures an account with an authenticator app', async ({ page, request }) => {
  const name = uniqueName('Secure Player')
  const { email, password } = await signUp(page, name)
  await page.goto('/profile')
  await expect(page.getByText('Two-factor authentication', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Set up authenticator' }).click()
  const setup = page.getByRole('dialog', { name: 'Set up two-factor authentication' })
  await setup.getByLabel('Confirm your password').fill(password)
  await setup.getByRole('button', { name: 'Continue' }).click()
  await expect(setup.getByRole('img', { name: 'Authenticator setup QR code' })).toBeVisible()
  await page.setViewportSize(PHONE)
  await screenshot(page, 'two-factor-setup-phone.png', { fullPage: true })
  const uri = await setup.locator('code').textContent()
  if (!uri) throw new Error('The authenticator URI was not rendered.')
  await enableAuthenticator(page, request, uri)
  await setup.getByRole('button', { name: 'I saved my recovery codes' }).click()
  await expect(page.getByText('Enabled · Protects password sign-in', { exact: true })).toBeVisible()

  await signOut(page)
  await page.waitForURL('/')
  await signIn(page, email, password)
  await expect(page.getByLabel('Authenticator code')).toBeVisible()
  await page.getByLabel('Authenticator code').fill(currentTotp(uri))
  await page.getByRole('button', { name: 'Verify and sign in' }).click()
  await page.waitForURL('/')
  await expect(page.getByRole('button', { name: `Account menu for ${name}` })).toBeVisible()
})

test('an administrator finds a player, views the app as them and deletes their account', async ({ browser, page }) => {
  const supportName = uniqueName('Support Player')
  const supportPage = await (await browser.newContext()).newPage()
  const { email: supportEmail } = await signUp(supportPage, supportName)
  await signUp(await (await browser.newContext()).newPage(), `${supportName} Later`)

  await signInAsPreview(page)
  await expect(page.getByRole('button', { name: `Account menu for ${PREVIEW_PLAYER_NAME}` })).toBeVisible()
  const serverPage = await serverDrawnPage(browser, page)
  await serverPage.goto('/admin')
  await expect(serverPage.locator('[data-slot="skeleton"]').first()).toBeVisible()
  await expect(serverPage.getByText(PREVIEW_EMAIL, { exact: true })).toHaveCount(0)

  await page.goto('/admin')
  await expect(page.getByRole('heading', { name: 'Admin', exact: true })).toBeVisible()
  const players = page.getByRole('list', { name: 'Players' }).getByRole('listitem')
  await page.getByLabel('Search players').fill(supportName)
  await expect(players).toHaveCount(2)
  await expect(players.first()).toContainText(`${supportName} Later`)
  await page.getByRole('button', { name: 'Name', exact: true }).click()
  await expect(players.first()).toContainText(supportEmail)
  await expect.poll(() => Object.fromEntries(new URL(page.url()).searchParams)).toEqual({ q: supportName, sort: 'name' })
  await page.reload()
  await page.waitForLoadState('networkidle')
  await expect(page.getByLabel('Search players')).toHaveValue(supportName)
  await expect(players.first()).toContainText(supportEmail)
  await page.getByRole('button', { name: 'Name, ascending', exact: true }).click()
  await expect(players.first()).toContainText(`${supportName} Later`)
  await page.setViewportSize(PHONE)
  await expect(page.locator('body')).toHaveJSProperty('scrollWidth', PHONE.width)

  // An administrator's account can be neither viewed as nor deleted.
  await page.getByLabel('Search players').fill(PREVIEW_EMAIL)
  await expect(players).toHaveCount(1)
  await expect(players.getByRole('button', { name: /^View as/ })).toHaveCount(0)
  await players.getByRole('button', { name: /^More for/ }).click()
  const menu = page.getByRole('menu')
  await expect(menu.getByRole('menuitem', { name: 'Public profile' })).toBeVisible()
  await expect(menu.getByRole('menuitem', { name: 'Delete account' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(menu).toHaveCount(0)

  await page.getByLabel('Search players').fill(supportEmail)
  await expect(players).toHaveCount(1)
  await players.getByRole('button', { name: `View as ${supportName}`, exact: true }).click()
  await expect(page.getByText(`Viewing as ${supportName}`)).toBeVisible()
  await page.waitForLoadState('networkidle')
  // Still at the phone's size, where the tabs at the foot must take a press while viewing as a player.
  await page.getByRole('navigation', { name: 'Application sections' }).getByRole('link', { name: 'More' }).click()
  await expect(page).toHaveURL('/more')
  await page.goto('/admin')
  await expect(page).toHaveURL('/')
  await page.getByRole('button', { name: 'Exit' }).click()
  await expect(page).toHaveURL('/admin')
  await page.waitForLoadState('networkidle')
  // Nothing in the address names the search, so it comes back from the device.
  await expect(page.getByLabel('Search players')).toHaveValue(supportEmail)

  await page.getByLabel('Search players').fill(supportEmail)
  await expect(players).toHaveCount(1)
  await page.getByRole('button', { name: `More for ${supportName}`, exact: true }).click()
  await page.getByRole('menuitem', { name: 'Delete account' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete account' }).click()
  await expect(page.getByText('No players match this search.')).toBeVisible()
  await supportPage.reload()
  await expect(supportPage.getByRole('button', { name: `Account menu for ${supportName}` })).toHaveCount(0)

  // The kept search is a player's email, so it must not outlive the administrator's session.
  const kept = () => page.evaluate(() => localStorage.getItem('praetorium:admin-players'))
  expect(await kept()).toContain(supportEmail)
  await signOut(page)
  await expect.poll(kept).toBeNull()
})
