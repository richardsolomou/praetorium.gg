import { PUBLIC_APP_QUERIES } from '../src/contracts/appSnapshot'
import { expect, test, type Page } from './test'
import {
  createRoster,
  retryUntilVisible,
  signInAsPreview,
  signUp,
  uniqueName,
  waitForRosterSave,
  signOut,
  PHONE,
  practiceBattle,
} from './account'
import { lastPathSegment } from './storage'
import { downloadOfflineAppAtOnce, waitForOfflineApp } from './offline'
import { PREVIEW_PLAYER_NAME } from '../scripts/lib/previewPeople'

async function savedState(page: Page) {
  return page.evaluate(
    () =>
      new Promise<string>((resolve, reject) => {
        const request = indexedDB.open('praetorium-app', 1)
        request.onsuccess = () => {
          const db = request.result
          const read = db.transaction('state').objectStore('state').get('snapshot')
          read.onsuccess = () => {
            resolve(JSON.stringify(read.result?.snapshot))
            db.close()
          }
          read.onerror = () => reject(read.error)
        }
        request.onerror = () => reject(request.error)
      }),
  )
}

/**
 * Once both armies are in, the battle screen writes each side's mission cards (`set-prep`) in the background, and a
 * side's deck reads ready only when the service answers that write. Leaving the page before then aborts the request,
 * so the device keeps the write to replay, and the replay conflicts with the copy the service already took: a battle
 * to review, which holds sign-out.
 */
async function settledPracticeBattle(page: Page, roster: string) {
  const url = await practiceBattle(page, roster)
  await expect(page.locator('[data-secondary-deck-ready]').first()).toBeAttached()
  await expect(page.locator('[data-secondary-deck-ready="false"]')).toHaveCount(0)
  return url
}

test(
  'Home, rosters and battles launch from saved state and update without replacing the app',
  { tag: '@catalogue' },
  async ({ page, context }) => {
    await downloadOfflineAppAtOnce(page)
    test.setTimeout(240_000)
    const player = uniqueName('Seamless')
    await signUp(page, player)
    const roster = await createRoster(page, { faction: 'Necrons', detachment: /Awakened Dynasty/, name: 'Saved army' })
    const rosterPath = new URL(page.url()).pathname
    // Home and Battles list a battle once every army is in.
    const battlePath = new URL(await settledPracticeBattle(page, roster)).pathname
    await expect(page.getByText(roster, { exact: true }).first()).toBeVisible()
    await expect.poll(() => savedState(page)).toContain(JSON.stringify(['battle', lastPathSegment(page.url())]))
    await page.goto('/')
    await expect(page.getByRole('heading', { name: `Welcome back, ${player}` })).toBeVisible()
    await expect.poll(() => savedState(page)).toContain(roster)
    await waitForOfflineApp(page)
    await page.goto(rosterPath)
    await expect(page.getByLabel('List name')).toHaveValue(roster)
    const picker = page.getByLabel('Add a unit')
    if (!(await picker.isVisible())) await page.getByRole('button', { name: 'Add units', exact: true }).click()
    const calculated = page.waitForRequest(
      (request) =>
        request.method() === 'POST' &&
        Boolean(request.postData()?.includes('"includeUnitLimits"') && request.postData()?.includes('"units"')),
    )
    await picker.fill('Immortals')
    await waitForRosterSave(page, () => page.getByRole('button', { name: 'Add Immortals', exact: true }).first().click())
    await calculated
    const points = page.locator('[data-stat="points"]')
    await expect(points).toHaveText(/^[1-9]\d*\/2000$/)
    const total = await points.innerText()
    await page.goto('/rosters')
    await expect(page.locator(`[data-roster="${roster}"]`).getByText(total, { exact: true }).first()).toBeVisible()
    await expect
      .poll(async () => {
        const snapshot = JSON.parse((await savedState(page)) || 'null')
        return snapshot?.queries.some(
          (query: { key: string[]; data: { points: number } | null }) =>
            query.key[0] === 'saved-roster-page' && `${query.data?.points}/2000` === total,
        )
      })
      .toBe(true)
    await context.setOffline(true)
    await page.close()
    const reopened = await context.newPage()
    const errors: string[] = []
    reopened.on('pageerror', (error) => errors.push(error.message))
    await reopened.setViewportSize(PHONE)
    await reopened.goto('/')
    await expect(reopened.getByRole('heading', { name: `Welcome back, ${player}` })).toBeVisible()
    await expect(reopened.getByRole('main').getByText(roster, { exact: true }).first()).toBeVisible()
    await expect(reopened.getByRole('main').locator(`a[href="${battlePath}"]`).first()).toBeVisible()
    await expect(reopened.getByRole('region', { name: 'Offline reference' })).toHaveCount(0)
    await expect(reopened.getByRole('button', { name: 'Refresh now' })).toHaveCount(0)
    await reopened.getByRole('button', { name: 'Search Praetorium', exact: true }).first().click()
    await reopened.getByPlaceholder('Search everything…').fill(roster)
    // The battle fielding it is found too, named for both its armies.
    await reopened.getByRole('option').filter({ hasText: roster }).filter({ hasNotText: ' vs ' }).click()
    await expect(reopened.getByLabel('List name')).toHaveValue(roster)
    await reopened.goto('/')

    await reopened.getByRole('navigation', { name: 'Application sections' }).getByRole('link', { name: 'Rosters', exact: true }).click()
    await expect(reopened.getByLabel('List name')).toHaveValue(roster)
    await reopened.goto('/rosters')
    await expect(reopened.locator(`[data-roster="${roster}"]`).getByText(total, { exact: true }).first()).toBeVisible()
    await reopened.goto(rosterPath)
    await expect(reopened.getByLabel('List name')).toHaveValue(roster)
    await reopened.goto('/battles')
    await expect(reopened.getByRole('heading', { name: 'Battles', exact: true })).toBeVisible()
    await expect(reopened.getByRole('main').locator(`a[href="${battlePath}"]`).first()).toBeVisible()
    await reopened.goto(battlePath)
    await expect(reopened.getByText(roster, { exact: true }).first()).toBeVisible()
    await reopened.goto('/')
    await context.setOffline(false)
    const other = await context.newPage()
    const newRoster = await createRoster(other, {
      faction: 'Necrons',
      detachment: /Awakened Dynasty/,
      name: 'New army from another device',
    })
    const newBattlePath = new URL(await settledPracticeBattle(other, newRoster)).pathname
    await reopened.evaluate(() => {
      ;(window as Window & { navigationMarker?: string }).navigationMarker = 'same app'
      window.dispatchEvent(new Event('online'))
    })
    await expect(reopened.getByRole('main').getByText(newRoster, { exact: true })).toBeVisible()
    expect(await reopened.evaluate(() => (window as Window & { navigationMarker?: string }).navigationMarker)).toBe('same app')
    await expect(reopened).toHaveURL('/')
    // A battle starts on the server, not in this device's saved state, so a device that was offline reads it on its next load.
    await reopened.goto('/battles')
    await expect(reopened.getByRole('main').locator(`a[href="${newBattlePath}"]`).first()).toBeVisible()
    await reopened.setViewportSize({ width: 1440, height: 900 })
    await reopened.goto(rosterPath)
    await retryUntilVisible(other.locator('[data-roster="Renamed saved army"]'), async () => {
      await reopened.getByLabel('List name').fill('Renamed saved army')
      await reopened.getByLabel('List name').press('Tab')
      await other.goto('/rosters')
    })
    await reopened.locator('[data-web-app-chrome]').getByRole('link', { name: 'Praetorium', exact: true }).click()
    await reopened.getByRole('main').getByText('Renamed saved army', { exact: true }).click()
    await expect(reopened.getByLabel('List name')).toHaveValue('Renamed saved army')
    await waitForRosterSave(
      reopened,
      async () => {
        await reopened.getByLabel('List name').fill('Renamed twice saved army')
        await reopened.getByLabel('List name').press('Tab')
      },
      'Renamed twice saved army',
    )
    await expect(reopened.getByText(/^\d+ changes? waiting to sync$/)).toHaveCount(0)
    await other.reload()
    await expect(other.locator('[data-roster="Renamed twice saved army"]')).toBeVisible()
    await signOut(reopened)
    await expect(reopened.getByRole('link', { name: 'Sign in', exact: true }).first()).toBeVisible()
    await expect
      .poll(async () => {
        const snapshot = JSON.parse((await savedState(reopened)) || 'null')
        if (!snapshot) return null
        return {
          owner: snapshot.owner,
          privateQueries: snapshot.queries.filter(
            (query: { key: string[] }) => query.key[0] !== 'me' && !PUBLIC_APP_QUERIES.has(query.key[0]),
          ),
        }
      })
      .toEqual({ owner: null, privateQueries: [] })
    await expect.poll(() => other.getByRole('button', { name: `Account menu for ${player}`, includeHidden: true }).count()).toBe(0)
    await context.setOffline(true)
    await reopened.reload()
    await expect(reopened.getByRole('heading', { name: `Welcome back, ${player}` })).toHaveCount(0)
    for (const name of ['Renamed twice saved army', newRoster]) await expect(reopened.getByText(name, { exact: true })).toHaveCount(0)
    await expect(reopened.locator(`a[href="${newBattlePath}"]`)).toHaveCount(0)
    expect(errors).toEqual([])
  },
)

test('sign-out finishes when saved-device storage is unavailable', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  const player = uniqueName('Storage failure')
  await signUp(page, player)
  await page.goto('/')
  await page.evaluate(() => {
    const state = window as Window & { failedStorageAttempts?: number }
    state.failedStorageAttempts = 0
    IDBDatabase.prototype.transaction = () => {
      state.failedStorageAttempts!++
      throw new Error('IndexedDB unavailable')
    }
  })
  await signOut(page)
  await expect(page.getByRole('link', { name: 'Sign in', exact: true }).first()).toBeVisible()
  await expect(page).toHaveURL('/')
  expect(await page.evaluate(() => (window as Window & { failedStorageAttempts?: number }).failedStorageAttempts)).toBeGreaterThan(0)
  await page.reload()
  await expect(page.getByRole('heading', { name: new RegExp(`^Welcome(?: back)?, ${player}`) })).toHaveCount(0)
  expect(errors).toEqual([])
})

test('email sign-in settles across two open Home tabs without alternating account state', async ({ page, context }) => {
  await page.goto('/')
  await expect.poll(() => savedState(page)).toContain('"owner":null')
  const other = await context.newPage()
  await other.goto('/')
  await expect(other.getByRole('heading', { level: 1 })).toContainText('Build your army')
  await signInAsPreview(page)
  for (const tab of [page, other]) {
    await expect(tab.getByRole('heading', { level: 1 })).toHaveText(`Welcome back, ${PREVIEW_PLAYER_NAME}`)
  }
  const transitions = await other.evaluate(async () => {
    let signedOut = false
    const observer = new MutationObserver(() => {
      if (document.querySelector('h1')?.textContent?.includes('Build your army')) signedOut = true
    })
    observer.observe(document.body, { subtree: true, childList: true, characterData: true })
    await new Promise((resolve) => setTimeout(resolve, 10_000))
    observer.disconnect()
    return signedOut
  })
  expect(transitions).toBe(false)
})
