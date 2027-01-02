import { createHmac } from 'node:crypto'
import {
  type APIRequestContext,
  type Browser,
  type BrowserContextOptions,
  type Locator,
  type Page,
  type Request,
  type Response,
  expect,
} from '@playwright/test'
import { PHASES, type Phase } from '../src/core/battlePhases'
import type { RosterPick } from '../src/core/roster'
import type { ProductOperator } from '../src/server/productOperator'
import { PREVIEW_EMAIL, PREVIEW_PASSWORD } from '../scripts/seedPreview'
import { lastPathSegment, productOperator, savedWork, seedRoster, userIdFor } from './storage'
import { baseURL } from './stackEnv'
import { screenshot } from './screenshots'

export const desktopContext = { viewport: { width: 1440, height: 900 } } satisfies BrowserContextOptions

/** A page with `page`'s session and no scripts, so it holds only what the server draws. */
export async function serverDrawnPage(browser: Browser, page: Page, options: BrowserContextOptions = {}) {
  const context = await browser.newContext({ ...options, javaScriptEnabled: false, storageState: await page.context().storageState() })
  return context.newPage()
}

/** Refuses every write until the route is lifted, while reads still answer. */
export const refuseWrites = (page: Page) =>
  page.route('**/_serverFn/**', async (route) => {
    if (route.request().method() === 'POST') await route.abort()
    else await route.continue()
  })

function newAccount(name: string) {
  return {
    email: `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${crypto.randomUUID()}@example.test`,
    password: 'a-long-enough-password',
  }
}

/**
 * Signs up through the endpoint the form posts to; the email is unique per call because the suite shares one database across
 * specs.
 */
export async function signUp(page: Page, name: string) {
  const account = newAccount(name)
  // Better Auth refuses a cookie-carrying request without an Origin, as it would a cross-site form.
  const response = await page.request.post('/api/auth/sign-up/email', { data: { name, ...account }, headers: { origin: baseURL } })
  expect(response.ok(), await response.text()).toBe(true)
  return account
}

export async function signUpThroughForm(page: Page, name: string) {
  const account = newAccount(name)
  await page.goto('/sign-in')
  await page.getByRole('button', { name: 'I need an account' }).click()
  await page.getByLabel('Your name').fill(name)
  await page.getByLabel('Email').fill(account.email)
  await page.getByLabel('Password').fill(account.password)
  await page.getByRole('button', { name: 'Create account', exact: true }).click()
  await page
    .getByRole('button', { name: `Account menu for ${name}`, includeHidden: true })
    .first()
    .waitFor({ state: 'attached' })
  // Signing up loads the home page in full, and its server-drawn account menu ignores a press until the app hydrates.
  await page.locator('html[data-hydrated]').waitFor({ state: 'attached' })
  return account
}

export async function signIn(page: Page, email: string, password: string) {
  await page.goto('/sign-in')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
}

/** The seeded preview player is an administrator. */
export async function signInAsPreview(page: Page) {
  await signIn(page, PREVIEW_EMAIL, PREVIEW_PASSWORD)
  await page.waitForURL('/')
}

export async function savedArmy(
  page: Page,
  label: string,
  roster: { name: string } & Partial<Parameters<ProductOperator['saveRoster']>[0]>,
) {
  const account = await signUp(page, uniqueName(label))
  const operator = await productOperator()
  const source = (await operator.roster('preview-necrons-cursed-skyshroud'))!
  const userId = await userIdFor(account.email)
  const id = crypto.randomUUID()
  await operator.saveRoster({ ...source, id, userId, automaticName: false, visibility: 'private', now: Date.now(), ...roster })
  return { id, userId, operator }
}

export async function chooseRosterDefault(page: Page, name: 'Private' | 'Unlisted' | 'Public') {
  await page.goto('/profile')
  await choosePlayerDefault(page, 'Roster visibility', name)
}

export async function choosePlayerDefault(page: Page, setting: 'Roster visibility' | 'Battle size', name: string) {
  const group = page.getByRole('group', { name: setting })
  const choice = new RegExp(`^${name}`)
  await retryUntilVisible(group.getByRole('button', { name: choice, pressed: true }), () =>
    group.getByRole('button', { name: choice }).click(),
  )
  await expect.poll(async () => (await savedWork(page))?.operations.length ?? 0).toBe(0)
  // A choice reads as pressed while it is still saving, also after a reload that cut the save short and sends it again, so
  // the account holds it once a reload shows it pressed and nothing is left to send.
  await expect(async () => {
    await page.reload()
    await group.getByRole('button', { name: choice }).waitFor()
    if (await group.getByRole('button', { name: choice, pressed: true }).isVisible()) {
      await expect.poll(async () => (await savedWork(page))?.operations.length ?? 0).toBe(0)
      return
    }
    // The reload cut the save short, so press it again and check once more.
    await group.getByRole('button', { name: choice }).click()
    throw new Error(`${setting} is not saved as ${name} yet`)
  }).toPass()
}

export async function uploadAvatar(page: Page) {
  await page.goto('/profile')
  // A file chosen before hydration never reaches the form, which leaves Save profile disabled.
  await page.waitForLoadState('networkidle')
  await page.getByLabel('Choose profile picture').setInputFiles({
    name: 'avatar.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAABAAAAAQAQMAAAAlPW0iAAAAA1BMVEX/W1e1okn/AAAADElEQVQI12NgIA0AAAAwAAHHqoWOAAAAAElFTkSuQmCC',
      'base64',
    ),
  })
  await page.getByRole('button', { name: 'Save profile' }).click()
  await expect(page.getByText('Profile saved.')).toBeVisible()
}

/** Waits until the app has signed out, so the page a test opens next is a visitor's. */
export async function signOut(page: Page) {
  await pressSignOut(page)
  await expect(page.getByRole('link', { name: 'Sign in', exact: true }).first()).toBeVisible()
  await expect(page).toHaveURL('/')
}

/** Presses Sign out in the account menu, reopening the menu until it shows: a press before hydration opens nothing. */
export async function pressSignOut(page: Page) {
  const item = page.getByRole('menuitem', { name: 'Sign out', exact: true })
  await retryUntilVisible(item, () =>
    page
      .getByRole('button', { name: /^Account menu for / })
      .filter({ visible: true })
      .click(),
  )
  await item.click()
}

export function uniqueName(base: string) {
  return `${base}-${crypto.randomUUID().slice(0, 8)}`
}

/** Retries interactions that can reach server-rendered controls before hydration. */
export async function retryUntilVisible(outcome: Locator, action: () => Promise<void>) {
  await expect(async () => {
    if (await outcome.isVisible()) return
    await action()
    await expect(outcome).toBeVisible({ timeout: 5_000 })
  }).toPass({ timeout: 30_000 })
}

/** A roster open in the builder, rather than the page a new one starts from. */
const BUILDER_URL = /\/rosters\/(?!new(?:[?#]|$))[^/?#]+(?:[?#]|$)/

/** Chooses the faction on a new roster's page, which opens the roster, pressing again if hydration swallowed the first press. */
export async function buildFaction(page: Page, faction: string) {
  const choice = page.getByRole('button', { name: `Build ${faction}`, exact: true }).first()
  await expect(async () => {
    if (!BUILDER_URL.test(page.url())) await choice.click({ timeout: 5_000 })
    await page.waitForURL(BUILDER_URL, { timeout: 5_000 })
  }).toPass({ timeout: 30_000 })
  await expect(page.locator('[data-slot="roster-setup-bar"]').getByRole('button', { name: /^Faction: / })).toBeVisible()
}

type SetupPart = 'Faction' | 'Detachments' | 'Force disposition' | 'Battle size'

/** Opens one of the pickers on a roster's bar. */
export async function openSetupPart(page: Page, part: SetupPart) {
  const picker = page.getByRole('dialog', { name: part, exact: true })
  const opener = page.locator('[data-slot="roster-setup-bar"]').getByRole('button', { name: new RegExp(`^${part}: `) })
  // A retry pressing a picker that opened late would close it again.
  await retryUntilVisible(picker, async () => {
    if ((await opener.getAttribute('aria-expanded')) !== 'true') await opener.click()
  })
  return picker
}

/** Presses another faction, which then asks for its detachments. */
export async function pressFaction(page: Page, name: string) {
  const picker = await openSetupPart(page, 'Faction')
  await picker.getByRole('button', { name: `Select ${name}`, exact: true }).click()
  await expect(picker).toBeHidden()
}

/** Presses each detachment in turn, giving back one already taken, and finishes with Done; a costly change then opens its review. */
export async function pressDetachments(page: Page, ...names: string[]) {
  const picker = await openSetupPart(page, 'Detachments')
  for (const name of names) await picker.getByRole('button', { name: `Select ${name}`, exact: true }).click()
  await picker.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(picker).toBeHidden()
}

export async function pressDisposition(page: Page, name: string) {
  const picker = await openSetupPart(page, 'Force disposition')
  await picker.getByRole('button', { name, exact: true }).click()
  await expect(picker).toBeHidden()
}

/** Presses a battle size, which saves, opens its review, or asks for detachments that fit it. */
export async function pressBattleSize(page: Page, size: RegExp) {
  const picker = await openSetupPart(page, 'Battle size')
  await picker.getByRole('button', { name: size }).click()
  await expect(picker).toBeHidden()
}

export const setupReview = (page: Page) => page.getByRole('dialog', { name: 'Review roster changes' })

export async function confirmSetupReview(page: Page) {
  const review = setupReview(page)
  await expect(review.getByLabel('Roster change preview')).toBeVisible()
  await review.getByRole('button', { name: 'Confirm changes', exact: true }).click()
  await expect(review).toBeHidden()
}

/** A new roster from its page, with a detachment and maybe one of the dispositions it offers, left open in the builder. */
export async function startRoster(
  page: Page,
  {
    faction = 'Necrons',
    detachment = 'Awakened Dynasty',
    disposition,
  }: { faction?: string; detachment?: string; disposition?: string } = {},
) {
  await page.goto('/rosters/new')
  await buildFaction(page, faction)
  await pressDetachments(page, detachment)
  if (disposition) await pressDisposition(page, disposition)
}

const SHARED_ROSTER_ACTIONS = new Set(['Exchange code', 'Print', 'Lend to a friend'])

/** Exchange code, print and lending live in the share dialog, so choosing one goes through Share… first. */
export async function chooseRosterAction(page: Page, item: string | RegExp) {
  if (typeof item === 'string' && SHARED_ROSTER_ACTIONS.has(item)) {
    const dialog = await openRosterShare(page)
    await dialog.getByRole('button', { name: new RegExp(`^${item}`) }).click()
    return
  }
  const choice = page.getByRole('menuitem', { name: item, exact: true })
  await retryUntilVisible(choice, () => page.getByRole('button', { name: 'Roster actions', exact: true }).click())
  await choice.click()
}

/** Makes a variant of the open roster, from the bar above its units. */
export async function createRosterVariant(page: Page) {
  const choice = page.getByRole('menuitem', { name: 'Create variant', exact: true })
  await retryUntilVisible(choice, () => page.getByRole('button', { name: /^Variants/ }).click())
  await choice.click()
}

/** Chooses how the open roster is shown, from the bar above its units. */
export async function chooseRosterDisplay(page: Page, name: string) {
  const choice = page.getByRole('menuitemcheckbox', { name, exact: true })
  await retryUntilVisible(choice, () => page.getByRole('button', { name: 'Display', exact: true }).click())
  await choice.click()
  // A second choice would find its item in the menu still closing, and not open it again.
  await expect(choice).toBeHidden()
}

/** What the open roster adds up to, above its units. */
export const rosterCounts = (page: Page) => page.locator('[data-slot="roster-list-bar"]')

export async function openRosterShare(page: Page) {
  // The item also names the roster's visibility, after the label.
  await chooseRosterAction(page, /^Share…/)
  const dialog = page.getByRole('dialog', { name: /^Share / })
  await expect(dialog).toBeVisible()
  return dialog
}

/** The units the Plan reserves dialog shows with a start, by the name its menu gives that start. */
export const startGroup = (dialog: Locator, start: string) =>
  dialog.getByRole(start.startsWith('Embarked in ') ? 'group' : 'region', { name: start, exact: true })

/** Plans where a unit starts, by the names the Plan reserves dialog gives both, and leaves the dialog open. */
export async function planStart(page: Page, unit: string, start: string) {
  const dialog = page.getByRole('dialog', { name: 'Plan reserves', exact: true })
  if (!(await dialog.isVisible())) await chooseRosterAction(page, 'Plan reserves')
  const transport = start.startsWith('Embarked in ') ? start.slice('Embarked in '.length) : null
  if (transport !== null) {
    // One press where a single transport can take the unit, and a menu where there is a choice.
    const only = dialog.getByRole('button', { name: `Embark in ${transport}: ${unit}`, exact: true })
    const several = dialog.getByRole('button', { name: `Embark in transport: ${unit}`, exact: true })
    await expect(only.or(several)).toBeVisible()
    if (await only.isVisible()) await waitForRosterSave(page, () => only.click(), 'startingPlans')
    else {
      const choice = page.getByRole('menuitem', { name: `Embark ${unit} in ${transport}`, exact: true })
      await retryUntilVisible(choice, () => several.click())
      await waitForRosterSave(page, () => choice.click(), 'startingPlans')
    }
    await expect(startGroup(dialog, start).getByRole('button', { name: `Remove ${unit} from ${transport}`, exact: true })).toBeFocused()
    return dialog
  }
  const move = { name: `Move ${unit}`, exact: true }
  const choice = page.getByRole('menuitemradio', { name: start, exact: true })
  await retryUntilVisible(choice, () => dialog.getByRole('button', move).click())
  await waitForRosterSave(page, () => choice.click(), 'startingPlans')
  await expect(startGroup(dialog, start).getByRole('button', move)).toBeFocused()
  return dialog
}

export async function openImport(page: Page) {
  await page.goto('/rosters')
  const dialog = page.getByRole('dialog', { name: 'Import roster', exact: true })
  await retryUntilVisible(dialog.getByLabel('Roster text'), () => page.getByRole('button', { name: 'Import roster', exact: true }).click())
  return dialog
}

export async function chooseLibraryAction(page: Page, roster: string, item: string | RegExp) {
  const choice = page.getByRole('menuitem', { name: item, exact: true })
  await retryUntilVisible(choice, () => page.getByRole('button', { name: `Actions for ${roster}`, exact: true }).click())
  await choice.click()
}

export async function tagLibraryRoster(page: Page, roster: string, names: readonly string[]) {
  await chooseLibraryAction(page, roster, 'Tags…')
  const search = page.getByLabel('Find or create a tag')
  // The picker opens on its search, so typing needs no click.
  await expect(search).toBeFocused()
  for (const name of names) {
    await page.keyboard.type(name)
    await page.keyboard.press('Enter')
    // The search clears once the tag is on, so the row left is the tag's own, never its Create row.
    await expect(search).toHaveValue('')
    await expect(page.getByRole('listbox', { name: 'Tags', exact: true }).getByText(name, { exact: false })).toBeVisible()
  }
  await page.keyboard.press('Escape')
  await expect(search).toBeHidden()
}

export async function openLibraryShare(page: Page, roster: string) {
  await chooseLibraryAction(page, roster, /^Share…/)
  const dialog = page.getByRole('dialog', { name: `Share ${roster}` })
  await expect(dialog).toBeVisible()
  return dialog
}

/** Follows a link until the address changes: the router's hydration cancels a navigation that started before it. */
export async function followLink(link: Locator, url: string | RegExp) {
  await expect(async () => {
    if (await link.isVisible()) await link.click({ timeout: 1_000 })
    await expect(link.page()).toHaveURL(url, { timeout: 1_000 })
  }).toPass({ timeout: 10_000 })
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const spellingSource = (text: string) => escapeRegExp(text).replaceAll(/['’]/g, "['’]")

/**
 * Matches a catalogue name in either catalogue's spelling (`C'tan` or `C’tan`, `Bloat-drone` or `Bloat-Drone`); keep UI copy out
 * of it.
 */
export function spelled(text: string, { exact = false, start = false } = {}) {
  const source = spellingSource(text)
  return new RegExp(exact ? `^${source}$` : start ? `^${source}` : source, 'i')
}

export function spelledAttribute(attribute: string, value: string) {
  const plain = value.replaceAll('’', "'")
  return `:is([${attribute}="${plain}" i], [${attribute}="${plain.replaceAll("'", '’')}" i])`
}

export async function chooseUnit(page: Page, side: string, faction: string, name: string) {
  const search = page.getByPlaceholder('Search units…')
  await retryUntilVisible(search, () => page.getByRole('combobox', { name: `${side} unit`, exact: true }).click())
  await search.fill(`${name} ${faction}`)
  await page.getByRole('option', { name: new RegExp(`^${spellingSource(name)}, ${faction}(?:, \\d+ pts)?$`, 'i') }).click()
  // The next pick looks for the same search box, so it must not find this one still closing.
  await expect(search).toBeHidden()
}

export async function befriend(requester: Page, recipient: Page) {
  await recipient.goto('/friends')
  const recipientName = await accountName(recipient)
  await requester.goto('/friends')
  const requesterName = await accountName(requester)
  // Below `lg` the search is in a sheet, and the page keeps its own copy hidden.
  const openSheet = requester.locator('main header').getByRole('button', { name: 'Add friend', exact: true })
  const search = requester.getByPlaceholder('Search by account name').filter({ visible: true })
  const sent = requester
    .locator('section')
    .filter({ hasText: 'Sent requests' })
    .filter({ hasText: recipientName })
    .filter({ visible: true })
  await retryUntilVisible(sent, async () => {
    if (await openSheet.isVisible()) await openSheet.click({ timeout: 1_000 })
    await search.fill('', { timeout: 5_000 })
    await search.fill(recipientName)
    // The recipient's own row, since results lag the typing and every player found offers the same button.
    await requester.locator(`[data-person="${recipientName}"]`).getByRole('button', { name: 'Add friend' }).click({ timeout: 1_000 })
  })
  await recipient.goto('/friends')
  const request = recipient.locator('section').filter({ hasText: 'Friend requests' }).filter({ hasText: requesterName })
  const accepted = recipient.locator('[data-played-with]').filter({ hasText: requesterName })
  // A press still saving disables Accept, and a click left waiting on it outlasts the retry.
  await retryUntilVisible(accepted, () => request.getByRole('button', { name: 'Accept' }).click({ timeout: 1_000 }))
  await requester.goto('/friends')
  await expect(requester.locator('[data-played-with]').filter({ hasText: recipientName })).toBeVisible()
}

/** Tells a roster save from a price request by the fields only a saved list carries. */
export function isRosterSave(request: Request) {
  const body = request.postData()
  return request.method() === 'POST' && Boolean(body?.includes('"visibility"') && body.includes('"picks"'))
}

export function recordSaves(page: Page) {
  const saves: string[] = []
  page.on('request', (request) => {
    if (isRosterSave(request)) saves.push(request.postData()!)
  })
  return saves
}

const builderSaved = (page: Page) => expect(page.locator('[data-roster-builder]')).toHaveAttribute('data-saving', 'false')

export async function waitForRosterSave(page: Page, action: () => Promise<unknown>, expectedText?: string) {
  // Lets an earlier autosave finish first, or its response would satisfy the waiter for a later change.
  await builderSaved(page)
  // Whichever tab holds the sync lease sends the save, so listen across the whole context.
  const saved = page
    .context()
    .waitForEvent(
      'response',
      (response) =>
        response.ok() &&
        isRosterSave(response.request()) &&
        (!expectedText || Boolean(response.request().postData()?.includes(expectedText))),
    )
  await action()
  await saved
  await builderSaved(page)
}

/**
 * Hydration can put the saved name back over one typed before it, which then never saves, so the name is typed until a save
 * carries it.
 */
export async function renameRoster(page: Page, name: string) {
  await builderSaved(page)
  let saved = false
  const onResponse = (response: Response) => {
    if (response.ok() && isRosterSave(response.request()) && response.request().postData()?.includes(name)) saved = true
  }
  // Whichever tab holds the sync lease sends the save, so listen across the whole context.
  page.context().on('response', onResponse)
  const field = page.getByLabel('List name')
  try {
    await expect(async () => {
      if (!saved && (await field.inputValue()) !== name) await field.fill(name)
      await expect.poll(() => saved, { timeout: 3_000 }).toBe(true)
    }).toPass({ timeout: 30_000 })
  } finally {
    page.context().off('response', onResponse)
  }
  await builderSaved(page)
}

export async function saveAlert(editor: Locator, ability: string) {
  const saved = editor
    .page()
    .context()
    .waitForEvent('response', (response) => {
      const postData = response.request().postData()
      return response.ok() && Boolean(postData?.includes('"timings"') && postData.includes(ability))
    })
  await editor.getByRole('button', { name: 'Save alert' }).click()
  await saved
  await builderSaved(editor.page())
}

export async function addUnit(page: Page, name: string) {
  await page.getByLabel('Add a unit').fill(name)
  await waitForRosterSave(page, () =>
    page
      .getByRole('button', { name: spelled(`Add ${name}`, { exact: true }) })
      .first()
      .click(),
  )
}

export async function chooseFaction(setup: Locator, faction: string) {
  const search = setup.page().getByPlaceholder('Search factions…')
  await retryUntilVisible(search, () => setup.getByRole('combobox', { name: 'Faction' }).click())
  await search.fill(faction)
  await setup.page().getByRole('option', { name: faction, exact: true }).click()
  // A closing list still shows its search, which would make the next pick type into it instead of reopening the list.
  await expect(search).toBeHidden()
}

export async function chooseBattleSize(setup: Locator, size: RegExp) {
  const picker = setup.page().getByRole('dialog', { name: 'Battle size', exact: true })
  await retryUntilVisible(picker, () => setup.getByRole('button', { name: /^Battle size: / }).click())
  await picker.getByRole('button', { name: size }).click()
  await expect(picker).toBeHidden()
  await expect(setup.getByRole('button', { name: size })).toBeVisible()
}

export async function createRoster(page: Page, { faction, detachment, name }: { faction: string; detachment: string; name?: string }) {
  await page.goto('/rosters/new')
  await buildFaction(page, faction)
  await pressDetachments(page, detachment)
  if (await page.getByRole('button', { name: /^Force disposition: / }).count()) {
    const dispositions = await openSetupPart(page, 'Force disposition')
    await dispositions.locator('button[aria-pressed]').first().click()
    await expect(dispositions).toBeHidden()
  }
  const rosterName = name ?? `${faction} roster`
  await renameRoster(page, rosterName)
  await page.reload()
  await openedInBuilder(page, rosterName)
  return rosterName
}

async function openedInBuilder(page: Page, name: string) {
  await expect(page.getByLabel('List name')).toHaveValue(name)
  const picker = page.getByLabel('Add a unit')
  if (!(await picker.isVisible())) await page.getByRole('button', { name: 'Add units', exact: true }).click()
  await expect(picker).toBeVisible()
}

/** Ids as the current rules version stores them: a book the default version reprints is stored under that version's id. */
const ARMIES = {
  Necrons: {
    catalogueId: 'b654-a18a-ea1-3bf2',
    detachments: {
      'Annihilation Legion': ['6493-9079-727d-d95f', 'purge-the-foe'],
      'Awakened Dynasty': ['9ebf-2bbd-6059-1d40', 'take-and-hold'],
      'Canoptek Court': ['aed9-cb3b-1d0c-f87d', 'take-and-hold'],
      'Cryptek Conclave': ['1de5-2462-f59c-db94', 'priority-assets'],
      'Cursed Legion': ['c4ee-83c7-812c-5ff0', 'purge-the-foe'],
      'Hypercrypt Legion': ['8861-5385-8fd1-dfee', 'reconnaissance'],
      'Obeisance Phalanx': ['163f-63bd-f2e1-5e7', 'disruption'],
      'Pantheon of Woe': ['1707-57c5-676e-90d9', 'disruption'],
      'Skyshroud Spearhead': ['51c2-e233-ea51-14df', 'reconnaissance'],
      'Starshatter Arsenal': ['e0fd-c955-4822-6dba', 'priority-assets'],
    },
  },
  'Death Guard': {
    catalogueId: '5108-f98-63c2-53cb',
    detachments: {
      'Champions of Contagion': ['fd92-8b6d-0ef2-e14d', 'take-and-hold'],
      'Flyblown Host': ['df4a-2ead-43d5-ea61', 'reconnaissance'],
      'Shamblerot Vectorium': ['7a84-2212-be14-a713', 'disruption'],
    },
  },
  'Space Marines': {
    catalogueId: 'mfm-1-7~e0af-67df-9d63-8fb7',
    detachments: {
      'Gladius Task Force': ['d2dc-693e-b491-b16d', 'take-and-hold'],
      'Tactical Brethren': ['ec44-c977-f09b-3f28', 'priority-assets'],
    },
  },
  'Dark Angels': {
    catalogueId: 'mfm-1-7~470a-6daa-9014-12df',
    detachments: {
      'Inner Circle Task Force': ['a141-49c8-fd84-4c6d', 'priority-assets'],
      'Wrath of the Rock': ['9d23-833a-17cb-2d7d', 'take-and-hold'],
    },
  },
  'Adeptus Custodes': {
    catalogueId: 'mfm-1-7~1f19-6509-d906-ca10',
    detachments: { 'Aquilan Shield': ['pc-a9d7919f28ff8531bbfa48e0', 'take-and-hold'] },
  },
  Aeldari: { catalogueId: '34a5-8c7e-f468-82d1', detachments: { Warhost: ['3c31-6fac-9914-827a', 'reconnaissance'] } },
  'Astra Militarum': { catalogueId: 'b0ae-12a5-c84-ea45', detachments: { 'Combined Arms': ['67ce-ebd5-b428-e4f7', 'take-and-hold'] } },
  'Black Templars': {
    catalogueId: '36d3-36bc-68dd-40ac',
    detachments: { "Marshal's Household": ['e533-c51a-5949-a579', 'priority-assets'] },
  },
  Deathwatch: { catalogueId: 'f89b-84e0-6e3b-f1e2', detachments: { 'Black Spear Task Force': ['4459-12f0-bc-142b', 'priority-assets'] } },
  Drukhari: { catalogueId: '38de-521f-1ce0-44a0', detachments: { 'Covenite Coterie': ['47c7-52f9-c23d-1e4e', 'take-and-hold'] } },
  'Leagues of Votann': { catalogueId: 'f616-3f08-ee8e-3349', detachments: { Hearthband: ['1077-70a1-0570-5685', 'priority-assets'] } },
  Orks: { catalogueId: 'a55f-b7b3-6c65-a05f', detachments: { 'War Horde': ['496c-ddb9-3e71-e0b3', 'take-and-hold'] } },
  "T'au Empire": { catalogueId: 'd81a-61dd-6d27-a3ce', detachments: { 'Retaliation Cadre': ['3bae-cf7-b9e3-4f00', 'purge-the-foe'] } },
  Tyranids: { catalogueId: 'b984-7317-81cc-20f', detachments: { 'Ambush Predators': ['cf1b-eb18-c465-27a5', 'disruption'] } },
} as const satisfies Record<string, { catalogueId: string; detachments: Record<string, readonly [string, string]> }>

export type Army = keyof typeof ARMIES

/** Saves straight into the signed-in player's account, for tests that need a roster rather than the setup that makes one. */
export async function seededRoster(
  page: Page,
  {
    faction,
    detachment,
    name = `${faction} roster`,
    picks = [],
    limit,
  }: { faction: Army; detachment: string; name?: string; picks?: readonly RosterPick[]; limit?: number },
) {
  const army: { catalogueId: string; detachments: Record<string, readonly [string, string]> } = ARMIES[faction]
  const chosen = army.detachments[detachment]
  if (!chosen) throw new Error(`No ${faction} Detachment named ${detachment} is listed for seeding.`)
  const session = (await (await page.request.get('/api/auth/get-session')).json()) as { user: { id: string; email: string } } | null
  if (!session) throw new Error('The page must be signed in.')
  const { user } = session
  const operator = await productOperator()
  const defaults = await operator.playerDefaults(user.id)
  const { id } = await seedRoster(user.email, {
    name,
    automaticName: false,
    catalogueId: army.catalogueId,
    detachmentId: JSON.stringify([chosen[0]]),
    disposition: chosen[1],
    limit: limit ?? defaults.battleSize,
    picks: JSON.stringify(picks),
    visibility: defaults.rosterVisibility,
  })
  await page.goto(`/rosters/${id}`)
  // The page checks the medals the new roster earned and toasts them, as the setup's page would before its reload.
  await expect
    .poll(async () => {
      const status = await operator.achievementStatus(user.id)
      return status.checked === status.revision && status.earned.every((achievement) => achievement.seen)
    })
    .toBe(true)
  if (await page.getByText(/^Achievement earned: /).count()) await page.reload()
  await openedInBuilder(page, name)
  return name
}

export const BATTLE_PAGE = /\/battles\/(?!join\/)[^/?#]+$/

export async function accountName(page: Page) {
  // The desktop rail's button is named by its own text and the others by a label.
  const button = page.getByRole('button', { name: /^Account menu for /, includeHidden: true }).first()
  const name = (await button.evaluate((element) => element.getAttribute('aria-label') ?? element.textContent)).split('Account menu for ')[1]
  if (!name) throw new Error('The page must be signed in.')
  return name
}

/** On Battles a player with no roster is asked for one first, and finds New battle in the page's menu. */
export async function pressNewBattle(page: Page) {
  const button = page.getByRole('button', { name: 'New battle', exact: true })
  if (await button.count()) return button.first().click({ timeout: 1_000 })
  const item = page.getByRole('menuitem', { name: 'New battle', exact: true })
  if (!(await item.isVisible())) await page.getByRole('button', { name: 'More for battles' }).click({ timeout: 1_000 })
  await item.click({ timeout: 1_000 })
}

export async function newBattle(page: Page) {
  await page.goto('/battles')
  await expect(async () => {
    if (BATTLE_PAGE.test(new URL(page.url()).pathname)) return
    const open = page.getByRole('dialog', { name: 'New battle', exact: true }).getByRole('button', { name: 'Open battle' })
    if (!(await open.isVisible())) await pressNewBattle(page)
    await open.click({ timeout: 1_000 })
    await page.waitForURL(BATTLE_PAGE, { timeout: 5_000 })
  }).toPass({ timeout: 30_000 })
  await expect(page.getByRole('heading', { name: /^Set up the battle/ })).toBeVisible()
  return page.url()
}

/** Below this width the battle page keeps one list before the first turn; from it, each side's players and armies are on its card. */
const onPhone = (page: Page) => (page.viewportSize()?.width ?? 1280) < 1024

/** One part of the battle's setup on its checklist, by its id: `missions`, `battlefield`, `attacker`, `pack`, `size`, `clock`, `format`. */
export const setupRow = (page: Page, id: string) => page.locator(`[data-setup-row="${id}"]`)

/** Setup's row for an army still to choose, at every width. */
export const chooseArmy = (page: Page, side: 0 | 1 = 0) =>
  page.locator(`[data-setup-row^="army-"][data-row-side="${side}"]`).getByRole('button', { name: /Choose( army)?$/ })

export const sideCard = (page: Page, side: 0 | 1) => page.locator(`[data-panel][data-side="${side}"]`)

const SETUP_DIALOGS = {
  missions: 'Missions',
  battlefield: 'Battlefield',
  attacker: 'Who defends?',
  pack: 'Mission pack',
  size: 'Battle size',
  clock: 'Chess clock',
  format: 'Format',
  group: 'Group',
  reserves: 'Reserves',
  deploy: 'Deployment',
  moves: 'Pre-battle moves',
} as const

/** The battle's settings sit in a fold, which a press has to open first. */
async function unfoldSettings(page: Page, row: Locator) {
  const fold = page.locator('details[data-setup-fold]:not([open])').filter({ has: row })
  if (await fold.count()) await fold.locator('summary').click({ timeout: 2_000 })
}

export async function openSetup(page: Page, id: keyof typeof SETUP_DIALOGS) {
  const dialog = page.getByRole('dialog', { name: SETUP_DIALOGS[id], exact: true })
  await retryUntilVisible(dialog, async () => {
    await unfoldSettings(page, setupRow(page, id))
    await setupRow(page, id).getByRole('button').filter({ hasText: /\w/ }).first().click({ timeout: 2_000 })
  })
  return dialog
}

export async function closeSetup(dialog: Locator) {
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(dialog).toBeHidden()
}

export const armyPlace = (page: Page, side: 0 | 1) =>
  onPhone(page) ? page.locator(`[data-setup-row^="army-"][data-row-side="${side}"]`) : sideCard(page, side)

const armyDialog = (page: Page) => page.getByRole('dialog').filter({ has: page.getByRole('switch', { name: /^Battle ready for / }) })

export async function openArmy(page: Page, side: 0 | 1 = 0, name?: string) {
  const dialog = armyDialog(page)
  const place = name ? armyPlace(page, side).filter({ hasText: name }) : armyPlace(page, side)
  await retryUntilVisible(dialog, () =>
    place
      .getByRole('button', { name: /Open$/ })
      .filter({ hasText: name ?? '' })
      .first()
      .click({ timeout: 2_000 }),
  )
  return dialog
}

async function playWithoutPack(page: Page) {
  if ((await setupRow(page, 'pack').textContent())?.includes('Scored by hand')) return
  const dialog = await openSetup(page, 'pack')
  await dialog.getByRole('button', { name: /^None/ }).click()
  await expect(dialog).toBeHidden()
  await expect(setupRow(page, 'pack')).toContainText('Scored by hand')
}

const playersDialog = (page: Page) => page.getByRole('dialog', { name: /^(Add your opponent|Players)$/ })
const openPlaces = (page: Page) => page.locator('[data-setup-row^="place-"][data-done="false"]')

export async function shareBattleLink(page: Page) {
  const dialog = playersDialog(page)
  const link = dialog.locator('p.font-mono')
  await expect(async () => {
    if (/^https?:/.test((await link.textContent({ timeout: 500 }).catch(() => '')) ?? '')) return
    if (!(await dialog.isVisible())) {
      await openPlaces(page).getByRole('button').first().click({ timeout: 1_000 })
    }
    const way = dialog.getByRole('button', { name: /^(Share a link|Show the QR code and link)/ })
    if (!(await link.isVisible()) && (await way.isVisible())) await way.click({ timeout: 1_000 })
    await expect(link).toHaveText(/^https?:/, { timeout: 3_000 })
  }).toPass({ timeout: 20_000 })
  const url = (await link.textContent())!.trim()
  await closeSetup(dialog)
  return url
}

export async function joinBattle(page: Page, link: string, side: 0 | 1) {
  await page.goto(link)
  await expect(page.getByRole('heading', { name: 'Join the battle' })).toBeVisible()
  const place = page
    .locator(`[data-join-side="${side}"]`)
    .getByRole('button')
    .filter({ hasText: /^(Open|You)$/ })
    .first()
  await expect(async () => {
    if (BATTLE_PAGE.test(new URL(page.url()).pathname)) return
    if ((await place.isEnabled()) && (await place.getAttribute('aria-pressed')) !== 'true') await place.click({ timeout: 1_000 })
    await page.getByRole('button', { name: 'Join the battle', exact: true }).click({ timeout: 1_000 })
    await page.waitForURL(BATTLE_PAGE, { timeout: 5_000 })
  }).toPass({ timeout: 30_000 })
}

export async function addAllyPlace(page: Page, side: 0 | 1) {
  const dialog = await openSetup(page, 'format')
  // Counted from the side of whoever opened the battle, which is the first.
  const pressed = dialog.getByRole('group', { name: 'Players on each side', exact: true }).locator('button[aria-pressed="true"]')
  const [mine, theirs] = (await pressed.textContent())!.split('v')
  const wanted = side === 0 ? `2v${theirs}` : `${mine}v2`
  const playingAll = (await openPlaces(page).count()) === 0
  await expect(async () => {
    if ((await pressed.textContent()) === wanted) return
    await dialog.getByRole('button', { name: wanted, exact: true }).click({ timeout: 1_000 })
    await expect(pressed).toHaveText(wanted, { timeout: 3_000 })
  }).toPass({ timeout: 20_000 })
  await closeSetup(dialog)
  if (playingAll) await expect(openPlaces(page)).toHaveCount(0, { timeout: 15_000 })
}

export async function playBothSides(page: Page) {
  const dialog = playersDialog(page)
  await expect(page.locator('[data-setup-checklist]')).toBeVisible()
  await expect(async () => {
    if ((await openPlaces(page).count()) === 0) return
    const here = page.getByRole('button', { name: 'Track here', exact: true })
    if (await here.isVisible()) await here.click({ timeout: 1_000 })
    else {
      if (!(await dialog.isVisible())) await openPlaces(page).getByRole('button').first().click({ timeout: 1_000 })
      await dialog.getByRole('button', { name: /^Track on this device/ }).click({ timeout: 1_000 })
    }
    await expect(openPlaces(page)).toHaveCount(0, { timeout: 5_000 })
  }).toPass({ timeout: 30_000 })
  await expect(dialog).toBeHidden()
}

/**
 * `yourAlly` joins the opener on the first side; `opponent`, `ally` and `secondOpponent` take the other. A place with no page
 * given is played by the opener.
 */
export async function createBattle(
  page: Page,
  {
    opponent,
    ally,
    yourAlly,
    secondOpponent,
    practice = false,
    manual = false,
  }: {
    opponent?: Page
    ally?: Page
    yourAlly?: Page
    secondOpponent?: Page
    practice?: boolean
    manual?: boolean
  } = {},
) {
  const url = await newBattle(page)
  if (manual) await playWithoutPack(page)
  if (practice) await playBothSides(page)
  if (yourAlly) await addAllyPlace(page, 0)
  if (ally || secondOpponent) await addAllyPlace(page, 1)
  const joiners = [
    ...(yourAlly ? [{ player: yourAlly, side: 0 as const }] : []),
    ...[opponent, ally, secondOpponent].flatMap((player) => (player ? [{ player, side: 1 as const }] : [])),
  ]
  if (joiners.length) {
    const link = await shareBattleLink(page)
    for (const { player, side } of joiners) await joinBattle(player, link, side)
  }
  return url
}

export async function practiceBattle(page: Page, roster: string, { opponentRoster = roster }: { opponentRoster?: string } = {}) {
  const url = await createBattle(page, { practice: true })
  await attachRoster(page, roster)
  await attachRoster(page, opponentRoster, { side: 1 })
  return url
}

async function chooseDefender(page: Page) {
  const row = setupRow(page, 'attacker')
  await expect(async () => {
    if ((await row.count()) === 0 || (await row.getAttribute('data-done')) === 'true') return
    const dialog = await openSetup(page, 'attacker')
    await dialog.getByRole('group', { name: 'Defender', exact: true }).getByRole('button').first().click({ timeout: 2_000 })
    await expect(row).toHaveAttribute('data-done', 'true', { timeout: 3_000 })
  }).toPass({ timeout: 20_000 })
}

/** Runs for both sides at once on a wide screen, and for each in turn on a phone, which shows them behind tabs. */
async function onEachSide(dialog: Locator, run: () => Promise<void>) {
  const tabs = await dialog.getByRole('tab').all()
  if (!tabs.length) return run()
  for (const tab of tabs) {
    await tab.click()
    await run()
  }
}

async function settleDispositions(page: Page) {
  const row = setupRow(page, 'missions')
  await expect(row).toBeVisible()
  // The missions can be ticked off only once nothing is left to choose.
  if (await row.getByRole('button', { name: 'Missions done', exact: true }).count()) return
  const dialog = await openSetup(page, 'missions')
  const asked = dialog.getByRole('group', { name: /^Force Disposition for / })
  await onEachSide(dialog, async () => {
    for (let at = 0; at < (await asked.count()); at += 1) {
      const group = asked.nth(at)
      await expect(async () => {
        if (await group.locator('button[aria-pressed="true"]').count()) return
        await group.getByRole('button').first().click({ timeout: 1_000 })
        await expect(group.locator('button[aria-pressed="true"]')).toHaveCount(1, { timeout: 2_000 })
      }).toPass({ timeout: 20_000 })
    }
  })
  await closeSetup(dialog)
}

export async function beginBattle(page: Page, firstSide?: string) {
  const start = page.locator('[data-start-battle]')
  const dialog = page.getByRole('dialog', { name: 'Who goes first?', exact: true })
  await expect(async () => {
    if ((await start.count()) === 0) return
    if (!(await dialog.isVisible())) await start.getByRole('button', { name: 'Start battle', exact: true }).click({ timeout: 2_000 })
    const choice = dialog.getByRole('group', { name: 'First turn' })
    const side = firstSide ? choice.getByRole('button', { name: firstSide }) : choice.getByRole('button').first()
    if ((await side.getAttribute('aria-pressed', { timeout: 2_000 })) !== 'true') await side.click({ timeout: 2_000 })
    await dialog.getByRole('button', { name: /^Start, / }).click({ timeout: 3_000 })
    await expect(start).toHaveCount(0, { timeout: 5_000 })
  }).toPass({ timeout: 30_000 })
}

/**
 * Defaults to your own army; `side` alone picks the first army there without a list, which is named after its list once it has
 * one.
 */
export async function attachRoster(page: Page, name: string, { forPlayer, side }: { forPlayer?: string; side?: 0 | 1 } = {}) {
  const phone = onPhone(page)
  const player = side === undefined ? (forPlayer ?? (await accountName(page))) : undefined
  const rows = page.locator('[data-setup-row^="army-"]')
  const row =
    side !== undefined
      ? rows.and(page.locator(`[data-row-side="${side}"]`))
      : rows.filter({ hasText: forPlayer ? new RegExp(`Their army|${escapeRegExp(forPlayer)}’s army`) : 'Your army' })
  const card = side !== undefined ? sideCard(page, side) : page.locator('[data-panel="player"]').filter({ hasText: player! })
  const place = phone ? row : card
  // Setup's list chooses every army; once the battle has begun a wide screen chooses it on its card.
  const choose = row
    .and(page.locator('[data-done="false"]'))
    .getByRole('button')
    .or(
      card.getByRole('button', {
        name: player === undefined ? /^Choose army( for .+)?$/ : new RegExp(`^Choose army( for ${escapeRegExp(player)})?$`),
      }),
    )
  const attached = place.getByText(name, { exact: true }).filter({ visible: true }).first()
  const army = armyDialog(page)
  const chooser = page.getByRole('dialog', { name: /roster$/ })
  const choice = chooser.getByRole('button', { name: new RegExp(`^${escapeRegExp(name)}\\b`) })
  // Choices stay disabled until the server answers, and a stale shared setup leaves the chooser open to press again.
  await expect(async () => {
    if (!(await chooser.isVisible())) {
      // Behind the army's own dialog its place leaves the accessibility tree, but not the page.
      if (await attached.isVisible()) return
      // Dispatched rather than pressed: a guide's popover can hang over the card.
      if (await choose.count()) await choose.first().dispatchEvent('click', undefined, { timeout: 1_000 })
      else {
        if (!(await army.isVisible()))
          await place.getByRole('button', { name: /Open$/ }).first().dispatchEvent('click', undefined, { timeout: 1_000 })
        await army.getByRole('button', { name: /^Change army for / }).click({ timeout: 2_000 })
      }
    }
    await choice.click({ timeout: 5_000 })
    await expect(chooser).toBeHidden({ timeout: 5_000 })
    await expect(attached).toBeVisible({ timeout: 5_000 })
  }).toPass({ timeout: 30_000 })
  await expect(chooser).toBeHidden()
  if (await army.isVisible()) await closeSetup(army)
}

export async function chooseBattlefield(page: Page) {
  const row = setupRow(page, 'battlefield')
  if ((await row.getAttribute('data-done')) === 'true') return
  await settleDispositions(page)
  // By position, since the pinned rules data decides the layouts; a choice that loses a race with the other device needs another
  // press.
  await expect(async () => {
    if ((await row.getAttribute('data-done')) === 'true') return
    const dialog = await openSetup(page, 'battlefield')
    await dialog
      .getByRole('button', { name: /^Select layout / })
      .first()
      .click({ timeout: 2_000 })
    await expect(row).toHaveAttribute('data-done', 'true', { timeout: 3_000 })
  }).toPass({ timeout: 30_000 })
  await expect(page.getByRole('dialog', { name: 'Battlefield', exact: true })).toBeHidden()
}

export const advanceButton = (page: Page) => page.getByRole('button', { name: /^(End the .+ phase|Pass the turn)$/ })

export async function confirmScoring(prompt: Locator, name: string | RegExp) {
  await expect(prompt.locator('section[data-due]').first()).toBeVisible()
  // Every card is listed once up front: a list filtered on the answer shrinks as each is answered.
  for (const card of await prompt.locator('section[data-due]').all()) {
    if ((await card.getAttribute('data-answered')) === null) await card.getByRole('button', { name: / scored nothing$/ }).click()
  }
  await prompt.getByRole('button', { name }).click()
}

/** The hand being dealt: this table's own, or that of a side it is also playing. */
export const drawPrompt = (page: Page) => page.getByRole('dialog', { name: /secondary missions$/ })
const owedPrompt = (page: Page) => page.getByRole('dialog', { name: /^Scoring end of (their turn|battle)/ })

const reminderPrompt = (page: Page) => page.getByRole('dialog', { name: /^(Battle reminders?|Units (to|from) reserves)$/ })
const shown = (locator: Locator) => locator.isVisible().catch(() => false)

async function dismissBattleReminder(page: Page) {
  const reminder = reminderPrompt(page)
  if (!(await shown(reminder))) return false
  await reminder.getByRole('button', { name: /^(Dismiss|End the phase|Continue to end of turn|Keep all( in reserves)?)$/ }).click()
  await expect(reminder).toBeHidden()
  return true
}

async function clearDrawPrompt(prompt: Locator) {
  const done = prompt.getByRole('button', { name: 'Take the turn' })
  const mustReturn = prompt
    .locator('[data-drawn]')
    .filter({ hasText: /You must put this back/ })
    .getByRole('button', {
      name: 'Put back and draw another',
    })
  const enabled = async (button: Locator) => (await button.count()) > 0 && (await button.isEnabled({ timeout: 100 }).catch(() => false))
  for (let guard = 0; guard < 20; guard += 1) {
    const select = prompt.getByRole('button', { name: 'Select missions', exact: true })
    let action = 'waiting'
    await expect
      .poll(
        async () => {
          action = (await enabled(done))
            ? 'done'
            : (await enabled(select))
              ? 'select'
              : (await enabled(mustReturn.first()))
                ? 'return'
                : 'waiting'
          return action
        },
        { timeout: 15_000 },
      )
      .not.toBe('waiting')
    if (action === 'done') {
      await done.click({ timeout: 15_000 })
      await expect(prompt).toBeHidden()
      return
    }
    if (action === 'select') {
      await select.click()
      await selectOrdinaryMissions(prompt)
      await prompt.getByRole('button', { name: 'Add selected missions', exact: true }).click()
    } else await mustReturn.first().click({ timeout: 15_000 })
  }
  throw new Error('secondary redraws did not settle')
}

export async function selectOrdinaryMissions(prompt: Locator) {
  const add = prompt.getByRole('button', { name: 'Add selected missions', exact: true })
  const available = prompt.getByRole('button', { name: /^Select (?!A Tempting Target$|Burden Of Trust$)/i })
  for (let count = 0; count < 6; count++) {
    if (await add.isEnabled()) return
    await available.first().click()
  }
  throw new Error('Not enough ordinary mission cards for this test hand')
}

/** A random hand or marker primary can open these, so a test about a choice answers it before calling a turn helper. */
const missionChoices = (page: Page) => page.getByRole('dialog', { name: / · choices$/ })

async function skipMissionChoices(page: Page) {
  const choice = missionChoices(page)
  for (let guard = 0; guard < 5 && (await choice.isVisible()); guard += 1) {
    const name = await choice.getAttribute('aria-labelledby')
    await choice.getByRole('button', { name: 'Skip', exact: true }).click()
    await expect.poll(async () => (await choice.isVisible()) && (await choice.getAttribute('aria-labelledby')) === name).toBe(false)
  }
}

const cpGainPrompt = (page: Page) => page.getByRole('dialog', { name: 'Command point ability', exact: true })

/** Lists with such an ability are asked every command phase; skipping writes no command and leaves CP untouched. */
async function skipCpGains(page: Page) {
  const prompt = cpGainPrompt(page)
  for (let guard = 0; guard < 4 && (await shown(prompt)); guard += 1) {
    // The description names the side when the table plays both, so it tells two sides' same ability apart.
    const asked = await prompt.textContent()
    await prompt.getByRole('button', { name: /^Skip .+ for a period$/ }).click()
    await page.getByRole('menuitem', { name: 'This battle', exact: true }).click()
    // A closing dialog still counts as visible, so wait for this one to go rather than for the prompt to hide.
    await expect.poll(async () => (await shown(prompt)) && (await prompt.textContent()) === asked).toBe(false)
  }
}

async function settleOwed(prompt: Locator) {
  await confirmScoring(prompt, /^(Take the turn|Finish battle)$/)
  await expect(prompt).toBeHidden()
}

/** Compact prompts leave the board accessible, so a test expecting a particular settlement waits for it before calling this. */
export async function takeTheTurn(page: Page, { keepChoices = false }: { keepChoices?: boolean } = {}) {
  for (let guard = 0; guard < 3; guard += 1) {
    const seen = await Promise.race([
      owedPrompt(page)
        .waitFor({ state: 'visible', timeout: 8_000 })
        .then(() => 'owed'),
      drawPrompt(page)
        .waitFor({ state: 'visible', timeout: 8_000 })
        .then(() => 'drawn'),
      // A reminder is modal, and a page that has not yet heard the other side pass still shows an end-phase button that would
      // pass a turn already passed.
      page
        .locator('[data-scoreboard] h1', { hasNotText: /^end/ })
        .waitFor({ state: 'visible', timeout: 8_000 })
        .then(() =>
          advanceButton(page)
            .or(page.getByRole('dialog', { name: /^Battle reminders?$|^Units (to|from) reserves$| · choices$|^Command point ability$/ }))
            .first()
            .waitFor({ state: 'visible', timeout: 8_000 }),
        )
        .then(() => 'board'),
    ]).catch(() => 'board')
    if (seen === 'board') {
      if (keepChoices) return skipCpGains(page)
      await skipMissionChoices(page)
      // The CP prompt waits for every mission choice to close, so it can open only once the last one is skipped.
      await advanceButton(page)
        .or(cpGainPrompt(page))
        .or(reminderPrompt(page))
        .first()
        .waitFor({ state: 'visible', timeout: 8_000 })
        .catch(() => undefined)
      return skipCpGains(page)
    }
    await (seen === 'owed' ? settleOwed(owedPrompt(page)) : clearDrawPrompt(drawPrompt(page)))
  }
}

const phaseHeading = (page: Page) => page.locator('[data-scoreboard] h1')

/** Answers whatever ending the `before` phase asks, until the board shows the next one. */
async function settlePhaseEnd(page: Page, before: string | null, dismissReminders: boolean) {
  const phase = phaseHeading(page)
  const scoring = page.getByRole('dialog', { name: /^Scoring end of (turn|command|movement|shooting|charge|fight) / })
  const discard = page.getByRole('dialog', { name: 'Discard tactical secondaries?' })
  const owed = owedPrompt(page)
  const prompts = [...(dismissReminders ? [reminderPrompt(page)] : []), scoring, discard, owed]
  for (let guard = 0; guard < 8; guard += 1) {
    await expect
      .poll(async () => {
        for (const prompt of prompts) if (await shown(prompt)) return true
        return (await phase.textContent()) !== before
      })
      .toBe(true)
    if ((await phase.textContent()) !== before) break
    if (dismissReminders && (await dismissBattleReminder(page))) continue
    if (await shown(scoring)) {
      await confirmScoring(scoring, /^(Pass the turn|End the phase)$/)
      await expect(scoring).toBeHidden()
    } else if (await shown(discard)) {
      await discard.getByRole('button', { name: 'Keep hand' }).click()
      await expect(discard).toBeHidden()
    } else await settleOwed(owed)
  }
  await expect.poll(() => phase.textContent()).not.toBe(before)
}

/** A tactical hand, a reminder and a card that pays as the moment passes each block the board until answered. */
export async function advance(
  page: Page,
  { dismissReminders = true, keepChoices = false }: { dismissReminders?: boolean; keepChoices?: boolean } = {},
) {
  for (let guard = 0; guard < 3; guard += 1) {
    if (dismissReminders && (await dismissBattleReminder(page))) continue
    if (!keepChoices) await skipMissionChoices(page)
    await skipCpGains(page)
    if (await shown(owedPrompt(page))) await settleOwed(owedPrompt(page))
    if (await shown(drawPrompt(page))) await clearDrawPrompt(drawPrompt(page))
    const before = await phaseHeading(page).textContent()
    // The button stays disabled until the last command lands, and a prompt opening instead hides it.
    const ready = advanceButton(page).and(page.locator(':enabled'))
    const prompts = [
      reminderPrompt(page),
      owedPrompt(page),
      drawPrompt(page),
      cpGainPrompt(page),
      ...(keepChoices ? [] : [missionChoices(page)]),
    ]
    await expect(prompts.reduce((either, prompt) => either.or(prompt), ready).first()).toBeVisible()
    // A prompt opening as the turn starts can cover the button; giving up quickly lets the next pass answer it.
    const clicked =
      (await ready.isVisible()) &&
      (await ready
        .click({ timeout: 2_000 })
        .then(() => true)
        .catch(() => false))
    if (clicked) {
      await settlePhaseEnd(page, before, dismissReminders)
      if (!keepChoices) await skipMissionChoices(page)
      await skipCpGains(page)
      break
    }
    if (guard === 2) throw new Error('Never reached the button that ends the phase')
  }
}

/** A prompt over the board hides it from the accessibility tree. */
export const scoreboard = (page: Page) => page.getByRole('region', { name: 'Battle scoreboard', includeHidden: true })

export const playerPanel = (scope: Page | Locator, side: 0 | 1) => scope.locator(`[data-panel="player"][data-side="${side}"]`)

/** Opens a side's Units list in battle. */
export const openUnits = (page: Page, side: 0 | 1, roster: string) =>
  playerPanel(page, side)
    .getByRole('button', { name: `Units: ${roster}`, exact: true })
    .click()

/** Opens a unit's datasheet from the first side's Units list, and returns the pane showing it. */
export async function openFieldedUnit(page: Page, roster: string, unit: string) {
  const army = page.locator('[data-army-roster]')
  await retryUntilVisible(army, () => openUnits(page, 0, roster))
  const select = army.locator(`[data-army-list] [data-unit="${unit}"] button[aria-pressed]`).first()
  await select.click()
  await expect(select).toHaveAttribute('aria-pressed', 'true')
  return army.locator('[data-army-loadout]')
}

/** Concedes the open battle from its options menu, reopening the menu until it shows: a press before hydration opens nothing. */
export async function concede(page: Page) {
  const choice = page.getByRole('menuitem', { name: 'Concede battle', exact: true })
  await retryUntilVisible(choice, () => page.getByRole('button', { name: 'Battle options', exact: true }).click())
  await choice.click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Concede battle', exact: true }).click()
}

export async function playTurn(page: Page) {
  for (let phase = 0; phase < PHASES.length; phase += 1) await advance(page)
}

/** Plays on to the next `phase` in `round`, the first player's unless they have played it, answering what each phase asks. */
export async function playTo(page: Page, round: number, phase: Phase) {
  const reached = async () =>
    (await scoreboard(page).locator('[data-stat="round"]').textContent()) === String(round) &&
    (await phaseHeading(page).textContent())?.startsWith(phase)
  for (let step = 0; !(await reached()); step += 1) {
    if (step === round * PHASES.length * 2) throw new Error(`Never reached the ${phase} phase of round ${round}`)
    await advance(page)
  }
  if (phase === 'command') await takeTheTurn(page)
  // The button stays disabled until the last command lands; a reminder of the new phase hides it.
  await expect(advanceButton(page).and(page.locator(':enabled')).or(reminderPrompt(page)).first()).toBeVisible()
}

/** Gives every army the same two fixed secondaries before the battle starts, so no random card interrupts its turns. */
export async function fixSecondaries(page: Page) {
  await expect(page.locator('[data-start-battle]')).not.toContainText('Dealing')
  const missions = await openSetup(page, 'missions')
  const decks = missions.locator('[data-secondary-deck-ready="true"]')
  await expect(decks).toHaveCount(2)
  await onEachSide(missions, async () => {
    for (const deck of await decks.filter({ visible: true }).all()) {
      await deck.getByRole('button', { name: /^Fixed Select/ }).click()
      // The other side's save can drop a press, and a card taken offers its removal instead.
      for (const card of ['Engage on All Fronts', 'Bring It Down'])
        await retryUntilVisible(deck.getByRole('button', { name: spelled(`Remove ${card}`, { exact: true }) }), () =>
          deck.getByRole('button', { name: spelled(`Select ${card}`, { exact: true }) }).click({ timeout: 2_000 }),
        )
    }
  })
  await closeSetup(missions)
}

export async function startBattle(page: Page, firstSide?: string, takeOpeningTurn = true, openingSecondaries: readonly string[] = []) {
  await chooseBattlefield(page)
  await chooseDefender(page)
  // Every side's cards are recorded, so the battle starts with its missions dealt rather than scored by hand.
  await expect(page.locator('[data-start-battle]')).toHaveAttribute('data-scoring', 'dealt')
  await beginBattle(page, firstSide)
  // The hand's modal hides the board from the accessibility tree, so it is cleared before the phase can be read.
  await expect(
    drawPrompt(page)
      .or(page.getByRole('heading', { name: 'command phase' }))
      .first(),
  ).toBeVisible()
  if (takeOpeningTurn) {
    if (openingSecondaries.length) {
      const prompt = drawPrompt(page)
      await prompt.getByRole('button', { name: 'Select missions' }).click()
      for (const card of openingSecondaries) await prompt.getByRole('button', { name: `Select ${card}`, exact: true }).click()
      await prompt.getByRole('button', { name: 'Add selected missions' }).click()
      await expect(prompt.locator('[data-drawn]')).toHaveCount(openingSecondaries.length)
      await expect(prompt.getByRole('button', { name: 'Draw at random' })).toBeHidden()
    }
    await takeTheTurn(page)
    await expect(page.getByRole('heading', { name: 'command phase' })).toBeVisible()
  }
}

/** Two new players with a roster each, the first Death Guard and the second Necrons. */
export async function rosteredPlayers(alice: Page, bob: Page) {
  const aliceName = uniqueName('Alice')
  const bobName = uniqueName('Bob')
  await signUp(bob, bobName)
  const bobRoster = await seededRoster(bob, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Necrons' })
  await signUp(alice, aliceName)
  const aliceRoster = await seededRoster(alice, { faction: 'Death Guard', detachment: 'Shamblerot Vectorium', name: 'Death Guard' })
  return { aliceName, bobName, aliceRoster, bobRoster }
}

export async function twoPlayerBattle(alice: Page, bob: Page) {
  const aliceName = uniqueName('Alice')
  const bobName = uniqueName('Bob')
  await signUp(bob, bobName)
  const bobRoster = await seededRoster(bob, { faction: 'Death Guard', detachment: 'Shamblerot Vectorium', name: 'Death Guard' })
  await signUp(alice, aliceName)
  const aliceRoster = await seededRoster(alice, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Necrons' })
  const link = await setupBattle(alice, bob, { hostRoster: aliceRoster, guestRoster: bobRoster })
  return { aliceName, bobName, link }
}

export async function setupBattle(
  host: Page,
  guest: Page,
  {
    hostRoster,
    guestRoster,
    beforeStart,
    openingSecondaries,
  }: {
    hostRoster: string
    guestRoster: string
    beforeStart?: () => Promise<void>
    openingSecondaries?: readonly string[]
  },
) {
  const url = await createBattle(host, { opponent: guest })
  await attachRoster(host, hostRoster)
  await expect(guest.getByText(hostRoster, { exact: true }).filter({ visible: true }).first()).toBeVisible()
  await attachRoster(guest, guestRoster)
  await expect(host.getByText(guestRoster, { exact: true }).filter({ visible: true }).first()).toBeVisible()
  // Cards are chosen while the battle is still being set up, not once it is running.
  if (beforeStart) {
    await chooseBattlefield(host)
    const missions = await openSetup(host, 'missions')
    await beforeStart()
    await closeSetup(missions)
  }
  await startBattle(host, undefined, true, openingSecondaries)
  await expect(guest.getByRole('heading', { name: 'command phase' })).toBeVisible()
  return url
}

export async function scrollSearchResultIntoView(page: Page, result: Locator) {
  const scroller = page
    .getByRole('dialog')
    .isVisible()
    .then((open) => (open ? page.getByRole('listbox', { name: 'Search results' }) : page.getByRole('region', { name: 'Search results' })))
  const list = await scroller
  await expect(async () => {
    if (!(await result.isVisible()))
      await list.evaluate((element) => {
        element.parentElement!.scrollTop += element.parentElement!.clientHeight / 2
      })
    await expect(result).toBeVisible({ timeout: 100 })
    // Device results are replaced by the server's, so a result can leave the list mid-scroll.
    await result.scrollIntoViewIfNeeded({ timeout: 100 })
    await expect(result).toBeInViewport({ timeout: 100 })
  }).toPass({ timeout: 15000 })
}

/** Waits for the list to close, so a next pick from a list with the same option cannot land on this one as it leaves. */
export async function chooseOption(page: Page, control: string, name: string | RegExp) {
  const option = page.getByRole('option', { name, exact: true })
  const combobox = page.getByRole('combobox', { name: control, exact: true })
  // A retry pressing a list that opened late would close it again.
  await retryUntilVisible(option, async () => {
    if ((await combobox.getAttribute('aria-expanded')) !== 'true') await combobox.click()
  })
  // A press can reach a list not drawn yet and only highlight the option, so press until the list closes.
  await expect(async () => {
    if (await option.isVisible()) await option.click()
    await expect(option).toBeHidden({ timeout: 5_000 })
  }).toPass({ timeout: 30_000 })
}

/** A swap is offered by one of the scope's dropdowns; wargear that only adds is a row to press. */
export async function takeWargear(scope: Locator, name: string | RegExp) {
  const page = scope.page()
  const listbox = page.getByRole('listbox')
  // Only the loadout's own boxes: a unit's model count is a combobox too. They draw after the pane opens.
  const boxes = scope.locator('[data-one-of]')
  await expect(boxes.first()).toBeVisible()
  for (const dropdown of await boxes.getByRole('combobox').all()) {
    if (await dropdown.isDisabled()) continue
    // A retry pressing a list that opened late would close it again.
    await retryUntilVisible(listbox, async () => {
      if ((await dropdown.getAttribute('aria-expanded')) !== 'true') await dropdown.click()
    })
    // The list's options arrive after it opens; counting them sooner would read an empty list.
    await expect(listbox.getByRole('option').first()).toBeVisible()
    // What the dropdown holds now, or can't take, is no answer: another dropdown may offer it.
    const option = listbox
      .locator('[role="option"]:not([aria-selected="true"]):not([aria-disabled="true"])')
      .filter({ has: page.getByText(name, { exact: true }) })
    if (await option.count()) {
      await option.first().click()
      await expect(listbox).toBeHidden()
      return
    }
    await page.keyboard.press('Escape')
    await expect(listbox).toBeHidden()
  }
  await scope.getByRole('button', { name, exact: true }).click()
}

/** Changes who can open the open roster from its share dialog, and waits until it says so. */
export async function setRosterAccess(page: Page, access: 'Private' | 'Unlisted' | 'Public') {
  const share = await openRosterShare(page)
  await share.getByText(access, { exact: true }).click()
  await expect(share.getByRole('radio', { name: new RegExp(`^${access}`) })).toBeChecked()
  await page.keyboard.press('Escape')
  await expect(share).toBeHidden()
}

export const PHONE = { width: 390, height: 844 }

export async function shotAtWidths(page: Page, name: string, { fullPage = false } = {}) {
  const before = page.viewportSize()!
  for (const [label, size] of [
    ['desktop', { width: 1280, height: 900 }],
    ['phone', PHONE],
  ] as const) {
    await page.setViewportSize(size)
    await expectNoPageOverflow(page)
    await screenshot(page, `${name}-${label}.png`, { fullPage })
  }
  await page.setViewportSize(before)
}

export async function expectNoPageOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
}

/**
 * Allows a pixel of rounding, and a `phone-bleed` list its run to the screen's edge but never past it, where a clipping wrapper
 * would hide it. Self-contained: Playwright sends its source to the page.
 */
export function fitsBesideBleed(target: Element | Element[]) {
  const screen = document.documentElement.clientWidth
  return (Array.isArray(target) ? target : [target]).every((element) => {
    if (!element.checkVisibility()) return true
    const edge = element.getBoundingClientRect().left + element.clientLeft + element.clientWidth
    const lists = [...element.querySelectorAll('.phone-bleed')].map((list) => list.getBoundingClientRect().right)
    const bleed = Math.max(0, ...lists.map((right) => Math.min(right, screen) - edge))
    return element.scrollWidth <= element.clientWidth + 1 + bleed
  })
}

/** A closed details skips layout, so its content keeps the geometry of the width it was last laid out at. */
export async function expectNoHorizontalOverflow(scope: Locator) {
  expect(await scope.evaluateAll(fitsBesideBleed)).toBe(true)
}

/** Carries VS Data models beside a legacy entry ID, so it builds whether or not the catalogue has the tree that ID names. */
function necronPick(tree: RosterPick, unit: string, model: string, count = 1, warlord = false): RosterPick {
  const id = `necrons.${unit}.${model}`
  return { ...tree, vs: { models: { [id]: count }, options: {}, ...(warlord ? { warlord: id } : {}) } }
}

export const NECRON_UNITS = {
  Immortals: necronPick({ entryId: '821d-665-499f-e895' }, 'immortals', 'immortal', 5),
  'Lokhust Destroyers': necronPick({ entryId: 'd8f0-1727-fcdd-7ee9' }, 'lokhust-destroyers', 'lokhust-destroyer'),
}

const SKORPEKH_LORD = necronPick(
  { entryId: '6733-60f-2fbe-e3bd', toggles: { '6f49-3919-b28c-3c0d': 1 } },
  'skorpekh-lord',
  'skorpekh-lord',
  1,
  true,
)

/**
 * Discover shows a community roster within 90% to 110% of its limit; at 935 points without Immortals, a test can still add a
 * squad.
 */
export async function discoverableRoster(page: Page, name: string) {
  const warriors = necronPick({ entryId: '5c25-2188-d5fe-ef0d', models: 20 }, 'necron-warriors', 'necron-warrior', 20)
  const doomsdayArk = necronPick({ entryId: '166f-78e9-3ef-63a0' }, 'doomsday-ark', 'doomsday-ark')
  await seededRoster(page, {
    faction: 'Necrons',
    detachment: 'Cursed Legion',
    name,
    limit: 1000,
    picks: [
      SKORPEKH_LORD,
      warriors,
      warriors,
      doomsdayArk,
      doomsdayArk,
      necronPick({ entryId: 'd8f0-1727-fcdd-7ee9', models: 3 }, 'lokhust-destroyers', 'lokhust-destroyer', 3),
    ],
  })
}

export async function sealableRoster(
  page: Page,
  name: string,
  { limit, extraUnit }: { limit?: number; extraUnit?: keyof typeof NECRON_UNITS } = {},
) {
  await seededRoster(page, {
    faction: 'Necrons',
    detachment: 'Cursed Legion',
    name,
    limit,
    picks: [SKORPEKH_LORD, ...(extraUnit ? [NECRON_UNITS[extraUnit]] : [])],
  })
  return lastPathSegment(page.url())
}

/** The first eligible character a list adds is its Warlord already, so only another one needs choosing. */
export async function makeWarlord(page: Page, unit: string) {
  const make = page.getByRole('button', { name: `Make ${unit} Warlord`, exact: true })
  const held = page.getByRole('button', { name: `Remove ${unit} Warlord`, exact: true })
  await expect(make.or(held)).toBeVisible()
  if (await make.isVisible()) await make.click()
  await expect(held).toHaveAttribute('aria-pressed', 'true')
  await builderSaved(page)
  // An idle builder does not mean the saved roster a seal or battle reads holds the Warlord yet.
  const id = new URL(page.url()).pathname.match(/^\/rosters\/([^/]+)$/)?.[1]
  if (!id) return
  const product = await productOperator()
  await expect
    // A catalogue pick saves its Warlord as a toggle, a VS Data pick as the model that holds it.
    .poll(async () => /"toggles":\{[^}]*:1|"warlord":"/.test((await product.roster(id))?.picks ?? ''), {
      message: `${unit} is the saved Warlord`,
    })
    .toBe(true)
}

export const nextFrames = (page: Page) =>
  page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))

/** A key pressed before hydration leaves the native input at its minimum, so End comes first to give Home a change to report. */
export async function rewind(slider: Locator) {
  await expect(async () => {
    await slider.press('End')
    await slider.press('Home')
    await expect(slider).toHaveAttribute('aria-valuetext', /^Setup,/, { timeout: 1_000 })
  }).toPass({ timeout: 10_000 })
}

function decodeBase32(value: string) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  const bits = value
    .split('')
    .map((character) => alphabet.indexOf(character).toString(2).padStart(5, '0'))
    .join('')
  return Buffer.from(bits.match(/.{8}/g)?.map((byte) => Number.parseInt(byte, 2)) ?? [])
}

export function currentTotp(uri: string) {
  const secret = new URL(uri).searchParams.get('secret')
  if (!secret) throw new Error('The authenticator URI has no secret.')
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)))
  const digest = createHmac('sha1', decodeBase32(secret)).update(counter).digest()
  const offset = digest.at(-1)! & 0x0f
  return ((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).toString().padStart(6, '0')
}

/** Enables the authenticator the open two-factor setup offers, up to its recovery codes. */
export async function enableAuthenticator(page: Page, request: APIRequestContext, uri: string) {
  const setup = page.getByRole('dialog', { name: 'Set up two-factor authentication' })
  // Verifying replaces the session, and the old one's revocation reaches the page over the live connection before this
  // response carries the new cookie. Holding the response makes that order certain; it must not read as a sign-out.
  // `route.fetch` would store the new cookie in the page's context at once, so a separate request context sends it.
  const verification = '**/api/auth/two-factor/verify-totp'
  await page.route(verification, async (route) => {
    const response = await request.fetch(route.request(), { headers: await route.request().allHeaders() })
    await new Promise((resolve) => setTimeout(resolve, 2_000))
    await route.fulfill({ response })
  })
  await setup.getByLabel('Authenticator code').fill(currentTotp(uri))
  await setup.getByRole('button', { name: 'Verify and enable' }).click()
  await expect(setup.getByText('Save these one-time recovery codes somewhere secure.')).toBeVisible()
  await page.unroute(verification)
}
