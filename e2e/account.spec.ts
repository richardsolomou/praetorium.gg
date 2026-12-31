import { expect, type Page, test } from './test'
import {
  befriend,
  choosePlayerDefault,
  chooseRosterDefault,
  createBattle,
  newBattle,
  seededRoster,
  shareBattleLink,
  signUp,
  signUpThroughForm,
  uniqueName,
  expectNoPageOverflow,
  addUnit,
  signIn,
  signOut,
  chooseLibraryAction,
  PHONE,
  serverDrawnPage,
  setupRow,
  buildFaction,
  openRosterShare,
} from './account'
import { screenshot } from './screenshots'

const bellOf = (page: Page) => page.locator('[data-web-app-chrome] [data-notifications-button]')

test('account forms show the server error', async ({ page }) => {
  const email = `auth-error-${crypto.randomUUID()}@example.test`
  await page.request.post('/api/auth/sign-up/email', {
    data: { email, password: 'a-long-enough-password', name: 'Auth Error' },
  })
  await page.context().clearCookies()

  await page.goto('/sign-in')
  await page.waitForLoadState('networkidle')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill('the-wrong-password')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page.getByText('Invalid email or password', { exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'I need an account' }).click()
  await page.getByLabel('Your name').fill('Auth Error')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill('a-long-enough-password')
  await page.getByRole('button', { name: 'Create account', exact: true }).click()
  await expect(page.getByText('User already exists. Use another email.', { exact: true })).toBeVisible()
})

test('social sign-in callback errors explain how to recover', async ({ page }) => {
  await page.goto('/sign-in?error=account_not_linked')

  await expect(
    page.getByText('An account already uses this email. Sign in with its existing method, then link this provider from your profile.'),
  ).toBeVisible()
})

test('social account linking errors explain how to recover', async ({ page }) => {
  await page.request.post('/api/auth/sign-up/email', {
    data: {
      email: `link-error-${crypto.randomUUID()}@example.test`,
      password: 'a-long-enough-password',
      name: uniqueName('Link Error'),
    },
  })
  await page.goto('/profile?error=email_doesn%27t_match')

  await expect(page.getByText('This provider uses a different email address. Use matching email addresses before linking.')).toBeVisible()
  await screenshot(page, 'profile-link-error.png', { fullPage: true })
  await page.setViewportSize(PHONE)
  await screenshot(page, 'profile-link-error-phone.png', { fullPage: true })
})

test('an unverified account cannot forge a verification success message', async ({ page }) => {
  await page.request.post('/api/auth/sign-up/email', {
    data: {
      email: `verification-state-${crypto.randomUUID()}@example.test`,
      password: 'a-long-enough-password',
      name: uniqueName('Verification State'),
    },
  })

  await page.goto('/profile?verified=true')

  await expect(page.getByText('Email address verified.', { exact: true })).toBeHidden()
})

test('email verification callbacks explain their result without an active session', async ({ page }) => {
  await page.goto('/profile?verified=true')
  await expect(page.getByRole('heading', { name: 'Check your email verification' })).toBeVisible()
  await expect(page.getByText('Sign in to confirm your email status.')).toBeVisible()
  await screenshot(page, 'profile-verification-signed-out.png', { fullPage: true })

  await page.goto('/profile?verified=true&error=INVALID_TOKEN')
  await expect(page.getByRole('heading', { name: 'Could not complete account verification' })).toBeVisible()
  await expect(page.getByText('This email verification link is invalid or has expired. Sign in to try again.')).toBeVisible()
})

test('profile security settings reserve their content before hydration', async ({ browser, page }) => {
  await signUp(page, uniqueName('Server Profile'))
  const serverPage = await serverDrawnPage(browser, page)

  await serverPage.goto('/profile')

  const methods = serverPage.locator('#sign-in-methods')
  await expect(methods.getByLabel('Loading sign-in methods')).toBeVisible()
  await expect(methods.getByText('Password', { exact: true })).toHaveCount(0)
  await screenshot(serverPage, 'profile-loading-state.png', { fullPage: true })
})

test('profile lists sign-in methods and two-factor together without a notifications section', async ({ page }) => {
  await signUp(page, uniqueName('Account Methods'))
  await page.goto('/profile')

  const methods = page.locator('#sign-in-methods')
  const password = methods.getByText('Password', { exact: true })
  const twoFactor = methods.getByText('Two-factor authentication', { exact: true })
  await expect(twoFactor).toBeVisible()
  // One list at every width: two-factor follows the sign-in methods it protects.
  expect((await password.boundingBox())!.y).toBeLessThan((await twoFactor.boundingBox())!.y)
  await expect(page.getByText('Notifications on your phone')).toHaveCount(0)
  await screenshot(page, 'profile-settings.png', { fullPage: true })

  await page.setViewportSize(PHONE)
  await expectNoPageOverflow(page)
  expect((await password.boundingBox())!.y).toBeLessThan((await twoFactor.boundingBox())!.y)
  await screenshot(page, 'profile-settings-phone.png', { fullPage: true })
})

test('failed security settings show a retry state', async ({ page }) => {
  await page.addInitScript(() => {
    window.requestIdleCallback = () => 0
  })
  await signUp(page, uniqueName('Failed Profile'))
  await page.goto('/')
  await page.route('**/_serverFn/**', (route) => route.abort('failed'))

  await page.goto('/profile')

  await expect(page.getByRole('heading', { name: 'Could not load sign-in methods' })).toBeVisible({ timeout: 15_000 })
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible()
  await expect(page.getByLabel('Loading sign-in methods')).toHaveCount(0)
})

test('password reset refreshes revoked auth state and preserves the destination', async ({ page }) => {
  await signUpThroughForm(page, uniqueName('ResetState'))
  await page.route('**/api/auth/reset-password', (route) => route.fulfill({ json: { status: true } }))
  await page.goto('/reset-password?token=test-token&next=%2Fbattles%2F123')
  await page.context().clearCookies()

  await page.getByLabel('New password').fill('replacement-password')
  await page.getByRole('button', { name: 'Reset password' }).click()

  await page.waitForURL(
    (url) => url.pathname === '/sign-in' && url.searchParams.get('reset') === 'true' && url.searchParams.get('next') === '/battles/123',
  )
  await expect(page.getByText('Sign in with your new password.')).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL('/')
  // Home greets a visitor with its bar only when the cached account is gone, so a stale sign-in would show the rail.
  await expect(page.getByRole('banner').getByRole('link', { name: 'Create a free account', exact: true })).toBeVisible()
  await expect(page.locator('aside[data-web-app-chrome]')).toHaveCount(0)
})

test('password reset failures are announced', async ({ page }) => {
  await page.route('**/api/auth/reset-password', (route) => route.fulfill({ status: 400, json: { message: 'Invalid token' } }))
  await page.goto('/reset-password?token=test-token')

  await page.getByLabel('New password').fill('replacement-password')
  await page.getByRole('button', { name: 'Reset password' }).click()

  await expect(page.getByRole('alert')).toHaveText('Could not reset the password. Request a new reset link and try again.')
})

test('a player can edit their display name and profile picture', async ({ page }) => {
  await signUpThroughForm(page, uniqueName('Alice'))
  await page.getByRole('button', { name: /Account menu for/ }).click()
  await page.getByRole('menuitem', { name: 'Account settings' }).click()

  await page.getByLabel('Display name').fill('Commander Alice')
  await page.getByLabel('Choose profile picture').setInputFiles({
    name: 'avatar.png',
    mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64'),
  })
  await expect(page.getByRole('button', { name: 'Replace picture' })).toBeVisible()
  await page.getByRole('button', { name: 'Save profile' }).click()

  await expect(page.getByText('Profile saved.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Account menu for Commander Alice' })).toBeVisible()
  await page.reload()
  await expect(page.getByLabel('Display name')).toHaveValue('Commander Alice')
  const picture = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Profile', exact: true }) })
  // The first picture is the avatar; the colour picker previews the same picture beside the name.
  await expect(picture.locator('img').first()).toHaveAttribute('src', /\/avatars\/[0-9a-f]+\.jpg$/)
  await expect(page.getByRole('button', { name: 'Save profile' })).toBeDisabled()
  await page.setViewportSize(PHONE)
  await screenshot(page, 'profile-phone.png', { fullPage: true })

  await page.locator('form').getByRole('button', { name: 'Remove' }).click()
  await page.getByRole('button', { name: 'Save profile' }).click()
  // Wait for the save to be acknowledged, as the first one does. Reloading out of
  // an in-flight mutation cancels it, and the picture is still there afterwards.
  await expect(page.getByText('Profile saved.')).toBeVisible()
  await page.reload()
  await expect(page.getByRole('button', { name: 'Add picture' })).toBeVisible()
  await expect(page.locator('main img')).toHaveCount(0)
})

test('profile saves preserve newer name and picture edits', async ({ page }) => {
  await signUp(page, uniqueName('Profile draft'))
  await page.goto('/profile')
  const { promise: gate, resolve: release } = Promise.withResolvers<void>()
  let started = false
  await page.route('**/api/auth/update-user', async (route) => {
    started = true
    await gate
    await route.continue()
  })
  try {
    const name = page.getByLabel('Display name', { exact: true })
    await name.fill('First saved name')
    await page.getByLabel('Choose profile picture').setInputFiles({
      name: 'avatar.png',
      mimeType: 'image/png',
      buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64'),
    })
    await expect(page.getByRole('button', { name: 'Replace picture', exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Save profile', exact: true }).click()
    await expect.poll(() => started).toBe(true)
    await name.fill('Newer unsaved name')
    await page.locator('form').getByRole('button', { name: 'Remove', exact: true }).click()
    release()
    await expect(page.getByRole('button', { name: 'Account menu for First saved name', exact: true })).toBeVisible()
    await expect(name).toHaveValue('Newer unsaved name')
    await expect(page.getByRole('button', { name: 'Add picture', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Save profile', exact: true })).toBeEnabled()
    await expect(page.getByText('Profile saved.', { exact: true })).toBeHidden()
    await screenshot(page, 'profile-preserved-draft.png', { fullPage: true })
    await page.getByRole('button', { name: 'Save profile', exact: true }).click()
    await expect(page.getByText('Profile saved.', { exact: true })).toBeVisible()
    await page.reload()
    await expect(name).toHaveValue('Newer unsaved name')
    await expect(page.getByRole('button', { name: 'Add picture', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Save profile', exact: true })).toBeDisabled()
  } finally {
    release()
    await page.unrouteAll({ behavior: 'wait' })
  }
})

test('profile defaults apply to rosters while battles infer their format', async ({ page }) => {
  await signUp(page, uniqueName('Alice'))
  // Neither choice is a new account's default, so each assertion below needs its press to have saved.
  await chooseRosterDefault(page, 'Unlisted')
  await choosePlayerDefault(page, 'Battle size', 'Incursion')
  await page.reload()
  const visibility = page.getByRole('group', { name: 'Roster visibility' })
  const size = page.getByRole('group', { name: 'Battle size' })
  await expect(visibility.getByRole('button', { name: /^Unlisted/ })).toHaveAttribute('aria-pressed', 'true')
  await expect(size.getByRole('button', { name: /^Incursion/ })).toHaveAttribute('aria-pressed', 'true')

  await page.goto('/rosters/new')
  await expect(page.getByRole('button', { name: 'Battle size: Incursion', exact: true })).toBeVisible()
  await buildFaction(page, 'Necrons')
  await expect(page.getByRole('button', { name: 'Battle size: Incursion', exact: true })).toBeVisible()
  await expect((await openRosterShare(page)).getByRole('radio', { name: /^Unlisted/ })).toBeChecked()
  await page.keyboard.press('Escape')

  await createBattle(page, { practice: true })
  // A battle takes its size from the lists chosen for it, so the player default never asks for one.
  await expect(setupRow(page, 'size')).toContainText('Set by the armies')
})

test('friends use the profile picture shown elsewhere', async ({ browser }) => {
  const alice = await (await browser.newContext()).newPage()
  const bob = await (await browser.newContext()).newPage()
  const aliceName = uniqueName('Alice')

  await signUp(alice, aliceName)
  await alice.goto('/profile')
  // A file chosen before the page hydrates is dropped, so choose it until the picture is held.
  await expect(async () => {
    if (await alice.getByRole('button', { name: 'Replace picture' }).isVisible()) return
    await alice.getByLabel('Choose profile picture').setInputFiles({
      name: 'avatar.png',
      mimeType: 'image/png',
      buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64'),
    })
    await expect(alice.getByRole('button', { name: 'Replace picture' })).toBeVisible({ timeout: 1_000 })
  }).toPass({ timeout: 15_000 })
  await alice.getByRole('button', { name: 'Save profile' }).click()
  await expect(alice.getByText('Profile saved.')).toBeVisible()
  await signUp(bob, uniqueName('Bob'))
  await befriend(alice, bob)

  const friend = bob.locator('[data-played-with] li').filter({ hasText: aliceName })
  await expect(friend.locator('img')).toHaveAttribute('src', /\/avatars\/[0-9a-f]+\.jpg$/)
  await screenshot(bob, 'friends-profile-picture.png', { fullPage: true })
  await bob.setViewportSize(PHONE)
  await screenshot(bob, 'friends-profile-picture-phone.png', { fullPage: true })
})

test('a one-time link connects a new player after they create an account and accept', async ({ browser }) => {
  const inviter = await (await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] })).newPage()
  const recipient = await (await browser.newContext()).newPage()
  const inviterName = uniqueName('Inviter')
  const recipientName = uniqueName('Recipient')

  await signUp(inviter, inviterName)
  await inviter.goto('/friends')
  await inviter.getByRole('button', { name: 'Create invite link' }).click()
  await expect(inviter.getByRole('button', { name: 'Link copied' })).toBeVisible()
  const inviteUrl = await inviter.evaluate(() => navigator.clipboard.readText())
  await screenshot(inviter, 'friend-invite-controls.png', { fullPage: true })
  await inviter.setViewportSize(PHONE)
  // A phone keeps the invite in the sheet that adds a friend.
  await inviter.getByRole('button', { name: 'Add friend', exact: true }).click()
  await expect(inviter.getByRole('dialog', { name: 'Add a friend', exact: true })).toBeVisible()
  await screenshot(inviter, 'friend-invite-controls-phone.png', { fullPage: true })
  await inviter.getByRole('button', { name: 'Scan invite', exact: true }).click()
  const scan = inviter.getByRole('dialog', { name: 'Invite a friend', exact: true })
  await expect(scan.getByRole('img', { name: 'Friend invite QR code' })).toBeVisible()
  await expect(scan).toContainText(inviteUrl)
  await screenshot(scan, 'friend-invite-qr.png')

  await recipient.goto(inviteUrl)
  await expect(recipient.getByRole('heading', { name: `${inviterName} invited you` })).toBeVisible()
  await expect(recipient.getByRole('heading', { name: 'Create an account to accept' })).toBeVisible()
  await screenshot(recipient, 'friend-invite.png', { fullPage: true })
  await recipient.setViewportSize(PHONE)
  await screenshot(recipient, 'friend-invite-phone.png', { fullPage: true })

  await recipient.getByRole('link', { name: 'Create an account' }).click()
  await recipient.waitForLoadState('networkidle')
  await expect(recipient.getByRole('heading', { name: 'Join Praetorium' })).toBeVisible()
  await recipient.getByLabel('Your name').fill(recipientName)
  await recipient.getByLabel('Email').fill(`friend-invite-${crypto.randomUUID()}@example.test`)
  await recipient.getByLabel('Password').fill('a-long-enough-password')
  await recipient.getByRole('button', { name: 'Create account', exact: true }).click()

  await expect(recipient.getByRole('heading', { name: `Become friends with ${inviterName}` })).toBeVisible()
  await recipient.getByRole('button', { name: 'Accept invite' }).click()
  await expect(recipient).toHaveURL(/\/friends$/)
  await expect(recipient.locator('[data-played-with]').filter({ hasText: inviterName })).toBeVisible()

  await inviter.reload()
  await expect(inviter.locator('[data-played-with]').filter({ hasText: recipientName })).toBeVisible()
  await recipient.goto(inviteUrl)
  await expect(recipient.getByRole('heading', { name: 'This invite link no longer works' })).toBeVisible()
})

test('a player can reject an incoming friend request', async ({ browser }) => {
  const requesterContext = await browser.newContext()
  const recipientContext = await browser.newContext()
  const requester = await requesterContext.newPage()
  const recipient = await recipientContext.newPage()
  const requesterName = uniqueName('Requester')
  const recipientName = uniqueName('Recipient')
  try {
    await signUp(requester, requesterName)
    await signUp(recipient, recipientName)
    await requester.goto('/friends')
    const sent = requester.locator('section').filter({ hasText: 'Sent requests' }).locator(`[data-person="${recipientName}"]`)
    // Presses that land before the page hydrates do nothing, so repeat them until the request is sent.
    await expect(async () => {
      if (await sent.isVisible()) return
      await requester.getByPlaceholder('Search by account name').fill(recipientName)
      await requester.locator(`[data-person="${recipientName}"]`).getByRole('button', { name: 'Add friend' }).click({ timeout: 1_000 })
      await expect(sent).toBeVisible({ timeout: 1_000 })
    }).toPass({ timeout: 15_000 })

    await recipient.goto('/')
    await expect(bellOf(recipient)).toHaveAccessibleName('Notifications, 1 to do')
    await expect(recipient.locator('[data-home-to-do]')).toContainText(`${requesterName} wants to be your friend`)
    await recipient.goto('/friends')
    const incoming = recipient.locator('section').filter({ hasText: 'Friend requests' }).locator(`[data-person="${requesterName}"]`)
    await expect(incoming).toBeVisible()
    await screenshot(recipient, 'friend-request-reject.png')
    const confirmReject = recipient.getByRole('alertdialog')
    await expect(async () => {
      if ((await incoming.count()) === 0) return
      if (!(await confirmReject.isVisible())) await incoming.getByRole('button', { name: 'Reject' }).click({ timeout: 1_000 })
      await confirmReject.getByRole('button', { name: 'Reject' }).click({ timeout: 1_000 })
      await expect(incoming).toHaveCount(0, { timeout: 1_000 })
    }).toPass({ timeout: 15_000 })
    await recipient.goto('/')
    await expect(recipient.getByRole('heading', { name: 'Home', exact: true, level: 1 })).toBeVisible()
    await expect(recipient.locator('[data-home-to-do]')).toHaveCount(0)
    await expect(bellOf(recipient)).toHaveAccessibleName('Notifications')
    await requester.reload()
    await expect(requester.locator('section').filter({ hasText: 'Sent requests' }).locator(`[data-person="${recipientName}"]`)).toHaveCount(
      0,
    )
  } finally {
    await Promise.all([requesterContext.close(), recipientContext.close()])
  }
})

test('a list saved under an account is there on another device', async ({ browser }) => {
  const first = await browser.newContext()
  const page = await first.newPage()
  const { email, password } = await signUp(page, 'Alice')

  await seededRoster(page, { faction: 'Death Guard', detachment: 'Shamblerot Vectorium', name: 'Kept list' })
  await addUnit(page, 'Plague Marines')

  // A different browser entirely: no cookie, no storage, nothing but the account.
  const second = await browser.newContext()
  const elsewhere = await second.newPage()
  await signIn(elsewhere, email, password)
  await elsewhere.waitForURL('/')
  await expect(elsewhere.getByRole('button', { name: 'Account menu for Alice' })).toBeVisible()

  await elsewhere.goto('/rosters')
  await expect(elsewhere.getByRole('link', { name: /Kept list/ })).toBeVisible()

  await chooseLibraryAction(elsewhere, 'Kept list', 'Delete')
  await expect(elsewhere.getByRole('alertdialog', { name: 'Delete Kept list?' })).toBeVisible()
  await elsewhere.getByRole('button', { name: 'Keep roster' }).click()
  await expect(elsewhere.getByRole('link', { name: /Kept list/ })).toBeVisible()

  await chooseLibraryAction(elsewhere, 'Kept list', 'Delete')
  await elsewhere.getByRole('button', { name: 'Delete roster' }).click()
  await expect(elsewhere.getByRole('link', { name: /Kept list/ })).toBeHidden()
})

test('a seated battle signs the opponent in and drops them back into setup', async ({ browser }) => {
  const host = await (await browser.newContext()).newPage()
  const guest = await (await browser.newContext()).newPage()
  const aliceName = uniqueName('Alice')
  const bobName = uniqueName('Bob')
  const bob = await signUpThroughForm(guest, bobName)
  await signUp(host, aliceName)
  await signOut(guest)
  await expect(guest.getByRole('link', { name: 'Sign in' }).first()).toBeVisible()

  await newBattle(host)
  const link = await shareBattleLink(host)

  await guest.goto(link)
  await guest.getByRole('main').getByRole('link', { name: 'Sign in to join' }).click()
  await guest.waitForLoadState('networkidle')
  await guest.getByLabel('Email').fill(bob.email)
  await guest.getByLabel('Password').fill(bob.password)
  await guest.getByRole('button', { name: 'Sign in', exact: true }).click()

  await guest.waitForURL(/\/battles\/[^/]+$/)
  await expect(guest.getByRole('heading', { name: 'Set up the battle' })).toBeVisible()
  // The table strip names both sides, which is how the guest knows it is the battle they were invited to.
  await expect(guest.getByRole('main')).toContainText(aliceName)
  await expect(guest.getByRole('main')).toContainText(bobName)
  await screenshot(guest, 'seated-battle-after-sign-in.png', { fullPage: true })
})

test('signing out in one tab signs the other tab out', async ({ page }) => {
  const name = uniqueName('Two Tabs')
  await signUpThroughForm(page, name)
  const other = await page.context().newPage()
  await other.goto('/')
  await expect(other.getByRole('button', { name: `Account menu for ${name}` }).first()).toBeVisible()

  await signOut(page)

  await expect(other.getByRole('link', { name: 'Sign in' }).first()).toBeVisible()
})
