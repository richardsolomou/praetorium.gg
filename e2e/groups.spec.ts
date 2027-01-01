import { call, installInspector, names as agentTools } from './webmcpInspector'
import { recordEvents } from './telemetry.harness'
import { expect, test, type Locator, type Page, type Route } from './test'
import {
  befriend,
  createBattle,
  openSetup,
  pressNewBattle,
  retryUntilVisible,
  setupRow,
  signInAsPreview,
  signUp,
  uniqueName,
  sealableRoster,
  PHONE,
} from './account'
import { productSql, lastPathSegment, battleIdFor, seatsBySide, appendCommand } from './storage'
import type { Command } from '../src/core/battle'
import { expectNoHorizontalOverflow } from './builder.harness'
import { PREVIEW_ALLY_NAME, PREVIEW_OPPONENT_NAME, PREVIEW_PLAYER_NAME, PREVIEW_RIVAL_NAME } from '../scripts/lib/previewPeople'
import { screenshot } from './screenshots'
import { revealFromGroup, sealFromGroup } from './groupGames'

test.setTimeout(120_000)

/** Makes a group with nobody else in it yet and returns its address once it shows. */
async function createGroup(page: Page, name: string) {
  await page.goto('/friends')
  const create = page.getByRole('dialog', { name: 'Who do you play with?' })
  await retryUntilVisible(create, () => page.getByRole('button', { name: 'New group', exact: true }).click({ timeout: 1_000 }))
  await create.getByLabel('Name (optional)').fill(name)
  await create.getByRole('button', { name: 'Create', exact: true }).click()
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible()
  return page.url()
}

/** Joins a group from its invite link until the player may start its battles. */
async function joinGroup(page: Page, groupUrl: string) {
  await page.goto(groupUrl)
  await retryUntilVisible(page.getByRole('button', { name: 'New battle', exact: true }), () =>
    page.getByRole('button', { name: 'Join group' }).click({ timeout: 1_000 }),
  )
}

/** A round robin's game between two players, in the first one's row, while it can still be started or scored. */
const openFixture = (page: Page, player: string, opponent: string) =>
  page.locator('[data-round-picture]').getByRole('button', { name: `${player} v ${opponent}` })

const refusePosts = (route: Route) => (route.request().method() === 'POST' ? route.abort() : route.fallback())

async function enterScore(
  page: Page,
  fixture: ReturnType<typeof openFixture>,
  scores: [string, string],
  options?: { refusedOnce: boolean },
) {
  await fixture.click()
  await page.getByRole('menuitem', { name: 'Enter score' }).click()
  await fillScore(page, scores, options)
}

/** `refusedOnce` loses the first save, which must keep what was entered. */
async function fillScore(page: Page, scores: [string, string], { refusedOnce } = { refusedOnce: false }) {
  const score = page.getByRole('dialog', { name: /score$/ })
  await score.getByRole('textbox').first().fill(scores[0])
  await score.getByRole('textbox').last().fill(scores[1])
  await screenshot(page, 'league-enter-score.png')
  const save = score.getByRole('button', { name: 'Save score' })
  if (refusedOnce) {
    await page.route('**/_serverFn/**', refusePosts)
    await save.click()
    await expect(score.getByRole('alert')).toBeVisible()
    await page.unroute('**/_serverFn/**', refusePosts)
  }
  await save.click()
  await expect(score).toBeHidden()
}

const expectGroupBattle = (battleId: string) =>
  expect.poll(async () => (await productSql`SELECT group_id FROM group_battles WHERE battle_id = ${battleId}`).length).toBe(1)

test('a group opens on a page of its own that leads back to the list', async ({ page }) => {
  await signUp(page, uniqueName('Solo'))
  const name = uniqueName('Own page')
  await createGroup(page, name)
  for (const viewport of [{ width: 1440, height: 900 }, PHONE]) {
    await page.setViewportSize(viewport)
    await page.goto('/friends')
    const row = page.locator('[data-played-with]').getByRole('link').filter({ hasText: name })
    // A press before the page hydrates would load the next page whole.
    await expect(page.locator('html[data-hydrated]')).toBeAttached()
    await row.click()
    await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible()
    await expect(page.locator('#people')).toBeVisible()
    await expect(row).toBeHidden()
    await page.locator('main').getByRole('link', { name: 'Friends', exact: true }).click()
    await expect(row).toBeVisible()
  }
})

test('a link to a part of a group scrolls to it on a phone', async ({ page }) => {
  await signInAsPreview(page)
  await page.setViewportSize(PHONE)
  for (const [link, part] of [
    ['#fixtures', '#fixtures'],
    ['?tab=leaderboard', '#leaderboard'],
  ] as const) {
    await page.goto(`/groups/preview-group${link}`)
    // Just under the app's header.
    const bar = page.locator('[data-mobile-app-header]')
    const gap = async () => {
      const [over, top] = [(await bar.boundingBox())!, (await page.locator(part).boundingBox())!.y]
      return top - over.y - over.height
    }
    await expect.poll(gap).toBeLessThan(100)
    expect(await gap()).toBeGreaterThanOrEqual(0)
    // Coming back from a battle returns to where the page had been scrolled since, not to the part again.
    await page.setViewportSize({ width: 1440, height: 900 })
    const battle = page.locator('[data-battle-history] a[href^="/battles/"]').last()
    await battle.scrollIntoViewIfNeeded()
    const left = await page.evaluate(() => window.scrollY)
    await battle.click()
    await page.waitForURL(/\/battles\/[^/]+$/)
    await page.goBack()
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(left)
    await page.setViewportSize(PHONE)
  }
})

test('a battle between group members counts for their group from setup', async ({ browser }) => {
  const owner = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage()
  const member = await (await browser.newContext()).newPage()
  const ownerName = uniqueName('Group owner')
  const memberName = uniqueName('Group member')
  await signUp(owner, ownerName)
  await signUp(member, memberName)
  await befriend(owner, member)

  const groupName = uniqueName('Thursday group')
  const groupUrl = await createGroup(owner, groupName)

  await joinGroup(member, groupUrl)

  const battleUrl = await createBattle(owner, { opponent: member })
  const choice = await openSetup(owner, 'group')
  const group = choice.getByRole('combobox', { name: 'Record for a group' })
  // The one group both are in is already chosen, and stays theirs to change.
  await expect(group).toHaveText(new RegExp(groupName))
  await group.scrollIntoViewIfNeeded()
  await screenshot(owner, 'group-setup.png')
  await choice.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(setupRow(owner, 'group')).toContainText(groupName)

  const battleId = await battleIdFor(lastPathSegment(battleUrl))
  await expectGroupBattle(battleId)

  // Settle the battle in its log: the table is what is under test, not the game.
  const [first, second] = await seatsBySide(battleId)
  for (const [by, command] of [
    [first, { kind: 'attach-roster', roster: { name: 'Owner army', text: '10 Intercessors' } }],
    [second, { kind: 'attach-roster', roster: { name: 'Member army', text: '10 Plague Marines' } }],
    [first, { kind: 'begin-battle', firstPlayerId: first }],
    [second, { kind: 'end-battle', reason: 'conceded', concededBy: second }],
  ] as [string, Command][])
    await appendCommand(battleId, by, command)
  // A log written by hand skips the step that lists a draft once every army is in.
  await productSql`DELETE FROM battle_drafts WHERE battle_id = ${battleId}`

  await owner.goto(`${groupUrl}?tab=leaderboard`)
  const table = owner.locator('[data-standings]')
  // The winner leads the table, and both members are on it.
  await expect(table.locator('[data-standing]')).toHaveCount(2)
  await expect(table.locator('[data-standing]').first()).toContainText(ownerName)
  await screenshot(owner, 'group-page.png', { fullPage: true })
})

test('setting up a battle groups friends and plays one of them for the group', async ({ browser }) => {
  const owner = await (await browser.newContext({ viewport: PHONE })).newPage()
  const friend = await (await browser.newContext()).newPage()
  const friendName = uniqueName('Grouped friend')
  await signUp(owner, uniqueName('Grouping host'))
  await signUp(friend, friendName)
  await befriend(owner, friend)

  const battleUrl = await createBattle(owner)
  const step = owner.getByRole('dialog', { name: 'Add your opponent', exact: true })
  await retryUntilVisible(step, () =>
    owner.locator('[data-setup-row^="place-"]').getByRole('button').filter({ hasText: /\w/ }).first().click({ timeout: 2_000 }),
  )
  await step.getByRole('button', { name: /^Friends/ }).click()
  await expect(step).toContainText('Play with the same people often?')
  await step.getByRole('button', { name: 'New group' }).click()
  const create = owner.getByRole('dialog', { name: 'Who do you play with?' })
  await create.getByRole('button', { name: friendName }).click()
  const groupName = uniqueName('Kitchen table')
  await create.getByLabel('Name (optional)').fill(groupName)
  await create.getByRole('button', { name: 'Create with 1 friend' }).click()
  await expect(step.locator('[data-group-seats]')).toContainText(friendName)
  await screenshot(owner, 'setup-group-phone.png')
  await step.getByRole('button', { name: 'Add to the battle' }).click()
  await expect(step).toBeHidden()

  await expect(owner).toHaveURL(battleUrl)
  await expect(setupRow(owner, 'group')).toContainText(groupName)
  await expectGroupBattle(await battleIdFor(lastPathSegment(battleUrl)))
  // Being in the group seats them without an invite to accept.
  await friend.goto(battleUrl)
  await expect(
    friend
      .getByRole('button', { name: /^Choose/ })
      .filter({ visible: true })
      .first(),
  ).toBeVisible()
})

test('members who are not friends start a group game from the group page', async ({ browser }) => {
  const owner = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage()
  const member = await (await browser.newContext()).newPage()
  await signUp(owner, uniqueName('Group host'))
  await signUp(member, uniqueName('Group regular'))

  const groupName = uniqueName('Open night')
  const groupUrl = await createGroup(owner, groupName)
  await joinGroup(member, groupUrl)

  await owner.reload()
  await openNewBattle(owner)
  await owner.getByRole('dialog', { name: 'New battle', exact: true }).getByRole('button', { name: 'Open battle' }).click()
  await owner.waitForURL(/\/battles\/[^/]+$/)
  const battleId = await battleIdFor(lastPathSegment(owner.url()))
  await expectGroupBattle(battleId)
})

test('a group seals lists for a game night and plays them from the group page', async ({ browser }) => {
  test.setTimeout(180_000)
  const owner = await (await browser.newContext({ viewport: { width: 1440, height: 1000 }, timezoneId: 'Asia/Nicosia' })).newPage()
  await owner.clock.install({ time: new Date() })
  const member = await (await browser.newContext()).newPage()
  const memberName = uniqueName('Sealed regular')
  const ownerName = uniqueName('Sealed host')
  await signUp(owner, ownerName)
  await signUp(member, memberName)
  await sealableRoster(owner, 'Host army')
  await sealableRoster(member, 'Regular army')

  const groupName = uniqueName('Game night')
  const groupUrl = await createGroup(owner, groupName)
  await joinGroup(member, groupUrl)

  // The game is started, sealed, revealed and played without leaving the group page.
  await owner.reload()
  const dialog = await setUpHiddenListGame(owner)
  await dialog.getByRole('button', { name: 'Start game' }).click()
  await expect(owner).toHaveURL(/\/groups\/[^/?]+\?game=/)
  const gameToken = new URL(owner.url()).searchParams.get('game')!
  const game = owner.locator('[data-hidden-list-game]')
  await sealFromGroup(owner, game, 'Host army')
  await member.goto(groupUrl)
  await sealFromGroup(member, member.locator(`[data-hidden-list-game="${gameToken}"]`), 'Regular army')

  await owner.reload()
  await expect(game.getByRole('button', { name: /^Simulate against/ })).toHaveCount(0)
  await revealFromGroup(owner, game)
  await expect(game).toContainText('Regular army')
  await expect(game.locator('[data-table-battlefield]').getByRole('button', { name: 'Battlefield: not set' })).toBeVisible()
  await game.scrollIntoViewIfNeeded()
  await screenshot(owner, 'duel-game-battlefield-organizer.png')
  await game.getByRole('button', { name: `Simulate against ${memberName}`, exact: true }).click()
  const simulator = owner.getByRole('dialog', { name: 'Combat simulator', exact: true })
  await expect(simulator.getByRole('group', { name: 'Attacking with', exact: true })).toContainText(ownerName)
  await expect(simulator.getByRole('group', { name: 'Defending with', exact: true })).toContainText(memberName)
  await expect(simulator).toContainText('1 / 1 matchups · Complete')
  await simulator.getByRole('button', { name: 'Close', exact: true }).click()
  await owner.setViewportSize(PHONE)
  await game.scrollIntoViewIfNeeded()
  await expectNoHorizontalOverflow(game)
  await expect(game.getByRole('button', { name: `Simulate against ${memberName}`, exact: true })).toBeInViewport()
  await screenshot(owner, 'group-up-next-mobile.png')
  await owner.setViewportSize({ width: 1440, height: 1000 })
  await game.scrollIntoViewIfNeeded()
  await screenshot(owner, 'group-up-next-desktop.png')
  const events = await recordEvents(owner)
  await game.getByRole('button', { name: `Play ${memberName}` }).click()
  await owner.waitForURL(/\/battles\/[^/]+$/)
  expect(events.filter((event) => event.properties.source === 'hidden-list-game')).toEqual([
    { name: 'battle_creation_started', properties: { source: 'hidden-list-game' } },
    { name: 'battle_creation_submitted', properties: { format: '1v1', source: 'hidden-list-game' } },
  ])
  await expect(owner.getByText('Host army').filter({ visible: true }).first()).toBeVisible()
  const battlePath = new URL(owner.url()).pathname

  // An address shared while the game had one of its own opens it on the group, even once played.
  const token = lastPathSegment(groupUrl)
  await owner.goto(`/tournaments/${gameToken}`)
  await expect(owner).toHaveURL(new RegExp(`/groups/${token}\\?game=${gameToken}`))
  await expect(owner.locator(`[data-hidden-list-game="${gameToken}"]`)).toContainText('Regular army')
  // A battle still being played leads the battles.
  await expect(owner.locator(`[data-running-now] > ul a[href="${battlePath}"]`)).toBeVisible()
  const midnight = await owner.evaluate(() => {
    const date = new Date()
    date.setHours(24, 0, 0, 0)
    return date.getTime()
  })
  await owner.clock.fastForward(midnight - (await owner.evaluate(() => Date.now())) + 1)
  // An undated game has no day to end, so it stays with what is running after the reveal day.
  await expect(game.getByRole('button', { name: `Simulate against ${memberName}`, exact: true })).toBeVisible()
  await screenshot(owner, 'group-game-after-midnight.png', { fullPage: true })
  await owner.locator(`[data-battle-history] a[href="${battlePath}"]`).click()
  await expect(owner.getByText('Host army').filter({ visible: true }).first()).toBeVisible()
})

test('a group plays a solo-vs-pair hidden-list game, its players taking their own sides', async ({ browser }) => {
  test.setTimeout(240_000)
  const contexts = await Promise.all([0, 1, 2].map(() => browser.newContext({ viewport: { width: 1440, height: 1000 } })))
  const [solo, ally, partner] = (await Promise.all(contexts.map((context) => context.newPage()))) as [Page, Page, Page]
  await signUp(solo, uniqueName('Solo host'))
  await signUp(ally, uniqueName('First ally'))
  await signUp(partner, uniqueName('Second ally'))
  await sealableRoster(solo, 'Solo army')
  await sealableRoster(ally, 'First allied army', { limit: 1000 })
  await sealableRoster(partner, 'Second allied army', { limit: 1000 })

  const groupUrl = await createGroup(solo, uniqueName('Team night'))
  for (const player of [ally, partner]) await joinGroup(player, groupUrl)

  await solo.reload()
  const dialog = await setUpHiddenListGame(solo)
  await openSettings(dialog)
  await dialog.getByRole('button', { name: /^Solo vs pair/ }).click()
  await dialog.getByRole('button', { name: 'Start game' }).click()
  await expect(solo).toHaveURL(/\?game=/)
  const gameUrl = solo.url()
  const game = (page: Page) => page.locator('[data-hidden-list-game]')

  // Everyone, the host too, enters by taking a seat; a full side offers none.
  await expect(game(solo).getByRole('button', { name: 'Seal your list' })).toHaveCount(0)
  await game(solo).getByRole('button', { name: 'Join Solo' }).click()
  await expect(game(solo).locator('[data-side="Solo"]')).toContainText('You')
  for (const player of [ally, partner]) {
    await player.goto(gameUrl)
    await expect(game(player).getByRole('button', { name: 'Join Solo' })).toHaveCount(0)
    await game(player).getByRole('button', { name: 'Join Pair' }).click()
    await expect(game(player).locator('[data-side="Pair"]')).toContainText('You')
  }
  await sealFromGroup(solo, game(solo), 'Solo army')
  await sealFromGroup(ally, game(ally), 'First allied army')
  await sealFromGroup(partner, game(partner), 'Second allied army')

  // Each allied list names a Warlord, so the pair picks whose leads before the lists open.
  await partner.reload()
  const warlord = game(partner).locator('[data-team-warlord]').getByRole('button').first()
  await warlord.click()
  await expect(warlord).toHaveAttribute('aria-pressed', 'true')
  const disposition = game(partner).locator('[data-team-disposition]').getByRole('button')
  if (await disposition.count()) await disposition.first().click()

  await solo.reload()
  await revealFromGroup(solo, game(solo))
  await expect(game(solo)).toContainText('Second allied army')

  // The organizer sets the battlefield before anyone starts the battle, and the players can only read it.
  await game(solo).getByRole('button', { name: 'Battlefield: not set' }).click()
  const battlefield = solo.getByRole('dialog', { name: 'Battlefield', exact: true })
  await battlefield.getByRole('button', { name: 'Roll', exact: true }).click()
  await expect(game(solo).locator('[data-table-battlefield]')).toContainText('battlefield is set')
  await game(solo).scrollIntoViewIfNeeded()
  await screenshot(solo, 'team-game-battlefield-organizer.png')
  await battlefield.getByRole('button', { name: 'Close', exact: true }).click()
  await ally.reload()
  await expect(game(ally).locator('[data-table-battlefield]')).toContainText('battlefield is set')
  await expect(game(ally).getByRole('button', { name: 'Battlefield: not set' })).toHaveCount(0)
  await game(ally).scrollIntoViewIfNeeded()
  await screenshot(ally, 'team-game-battlefield-player.png')
  // The small map opens the large one, which zooms.
  await game(ally)
    .getByRole('button', { name: /^Battlefield: / })
    .click()
  await ally
    .getByRole('button', { name: /^Enlarge .+ battlefield with / })
    .first()
    .click()
  await ally.getByRole('button', { name: 'Zoom in', exact: true }).click()
  await ally.getByRole('button', { name: 'Whole map', exact: true }).click()

  await game(solo).getByRole('button', { name: 'Start battle' }).click()
  await solo.waitForURL(/\/battles\/[^/]+$/)
  await expect(solo.getByText('Solo army').filter({ visible: true }).first()).toBeVisible()
})

test('group team rows keep their actions inside the card at narrow widths', async ({ page }) => {
  await signInAsPreview(page)
  const { promise: historyHeld, resolve: releaseHistory } = Promise.withResolvers<void>()
  const isHistory = (url: string) => {
    const decoded = decodeURIComponent(url)
    return decoded.includes('preview-group-game-doubles') && decoded.includes('"before"')
  }
  let historyStarted = false
  await page.route('**/_serverFn/**', async (route) => {
    if (isHistory(route.request().url())) {
      historyStarted = true
      await historyHeld
    }
    await route.continue()
  })
  await page.goto('/groups/preview-group?game=preview-group-game-doubles')
  const game = page.locator('[data-hidden-list-game="preview-group-game-doubles"]')
  await expect.poll(() => historyStarted).toBe(true)
  // A played game's lists show while its history is still loading, simulated side against side.
  const simulation = game.getByRole('button', { name: 'Simulate against Team 2', exact: true })
  await expect(simulation).toBeVisible()
  const historyLoaded = page.waitForResponse((response) => isHistory(response.url()))
  releaseHistory()
  await historyLoaded
  await expect(game.locator('a[href="/battles/preview-group-game-battle-doubles"]')).toBeVisible()
  await expect(simulation).toBeVisible()
  for (const width of [240, 320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 })
    await game.scrollIntoViewIfNeeded()
    await expectNoHorizontalOverflow(game)
    await expect(game.getByRole('button', { name: /^Simulate against/ })).toHaveCount(1)
    for (const action of await game.getByRole('button', { name: /^Simulate against/ }).all()) {
      const bounds = await action.boundingBox()
      const card = await game.boundingBox()
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(card!.x + card!.width)
    }
  }
  await simulation.click()
  const simulator = page.getByRole('dialog', { name: 'Combat simulator', exact: true })
  for (const [side, players] of [
    ['Attacking with', [PREVIEW_PLAYER_NAME, PREVIEW_ALLY_NAME]],
    ['Defending with', [PREVIEW_OPPONENT_NAME, PREVIEW_RIVAL_NAME]],
  ] as const)
    for (const player of players) await expect(simulator.getByRole('group', { name: side, exact: true })).toContainText(player)
  await simulator.getByRole('button', { name: 'Close', exact: true }).click()
  // A past game is a row in the history, which a link that names it opens.
  await page.goto('/groups/preview-group?game=preview-group-game-duel-past')
  const past = page.locator('[data-hidden-list-game="preview-group-game-duel-past"]')
  await expect(past.getByRole('button', { name: `Simulate against ${PREVIEW_OPPONENT_NAME}`, exact: true })).toBeVisible()
  await expect(past.getByRole('button', { name: /^Play / })).toHaveCount(0)
  await past.getByRole('button', { name: `Simulate against ${PREVIEW_OPPONENT_NAME}`, exact: true }).click()
  await expect(simulator.getByRole('group', { name: 'Attacking with', exact: true })).toContainText(PREVIEW_PLAYER_NAME)
  await expect(simulator.getByRole('group', { name: 'Defending with', exact: true })).toContainText(PREVIEW_OPPONENT_NAME)
  await simulator.getByRole('button', { name: 'Close', exact: true }).click()
  await page.goto('/groups/preview-group?game=preview-group-game-doubles')
  await page.setViewportSize(PHONE)
  await game.scrollIntoViewIfNeeded()
  await screenshot(page, 'group-doubles-mobile.png')
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.locator('[data-running-now]').scrollIntoViewIfNeeded()
  await screenshot(page, 'group-activity-desktop.png')
})

test('a new hidden-list game replaces the previous one in another open tab', async ({ page }) => {
  await signUp(page, uniqueName('Automatic game host'))
  const groupUrl = await createGroup(page, uniqueName('Automatic game nights'))
  const createGame = async (tab: Page) => {
    await (await setUpHiddenListGame(tab)).getByRole('button', { name: 'Start game' }).click()
    await expect(tab).toHaveURL(/\?game=/)
    return new URL(tab.url()).searchParams.get('game')!
  }
  const previous = await createGame(page)
  const organizer = await page.context().newPage()
  await organizer.goto(groupUrl)
  const current = await createGame(organizer)
  // The page showed the previous game, which gives way to the new one without opening over it.
  await expect(page.locator(`[data-hidden-list-game="${current}"]`)).toBeVisible()
  await expect(page.locator(`[data-hidden-list-game="${previous}"]`)).toHaveCount(0)
  await organizer.close()
  await screenshot(page, 'group-replaced-game.png', { fullPage: true })
})

test('a fixture starts its battle from the group page and links to it', async ({ page }) => {
  await signInAsPreview(page)
  await page.goto('/groups/preview-group#fixtures', { waitUntil: 'networkidle' })
  await page.locator('[data-group-league]').getByRole('button', { name: 'Start battle', exact: true }).first().click()
  await page.waitForURL(/\/battles\/[^/]+$/)
  const token = lastPathSegment(page.url())
  await page.goto('/groups/preview-group#fixtures')
  await expect(page.locator(`[data-next-game] a[href="/battles/${token}"]`)).toHaveText('Open battle')

  // Any other game of the reader's starts from the table, again after a start that failed.
  await page.goto('/groups/preview-group', { waitUntil: 'networkidle' })
  const game = page
    .locator('[data-round-picture]')
    .getByRole('button', { name: /^Round \d, You v/ })
    .last()
  const start = async () => {
    await game.click()
    await page.getByRole('menuitem', { name: 'Start battle' }).click()
  }
  await page.route('**/_serverFn/**', refusePosts)
  await start()
  await expect(page.locator('[data-group-league]').getByRole('alert')).toBeVisible()
  await page.unroute('**/_serverFn/**', refusePosts)
  await start()
  await page.waitForURL(/\/battles\/[^/]+$/)
})

test('New battle keeps each kind’s settings and holds a failed start', async ({ page }) => {
  await signInAsPreview(page)
  await page.goto('/groups/preview-group', { waitUntil: 'networkidle' })
  // A group plays one round robin at a time, so nothing starts, and the one running is a press away.
  const lastList = await openGroupGame(page, 'Last list standing')
  await expect(lastList.getByRole('button', { name: 'Start game' })).toBeDisabled()
  await lastList.getByRole('button', { name: 'See the round robin' }).click()
  await expect(lastList).toBeHidden()
  await expect(page.locator('[data-group-league]')).toBeInViewport()
  const dialog = await openNewBattle(page)
  await openSettings(dialog)
  await dialog.getByRole('button', { name: /^Doubles/ }).click()
  const hidden = await openGroupGame(page, 'Hidden lists')
  await expect(hidden.getByRole('button', { name: /^Settings Duel/ })).toBeVisible()
  await hidden.getByRole('button', { name: 'Back to New battle' }).click()
  await expect(dialog.getByRole('button', { name: /^Settings Doubles/ })).toBeVisible()
  await openSettings(dialog)
  await dialog.getByRole('button', { name: /^Duel/ }).click()

  await page.route('**/_serverFn/**', refusePosts)
  await dialog.getByRole('button', { name: 'Open battle' }).click()
  await expect(dialog.getByRole('alert')).toBeVisible()
  await page.unroute('**/_serverFn/**', refusePosts)
  await dialog.getByRole('button', { name: 'Open battle' }).click()
  await page.waitForURL(/\/battles\/[^/]+$/)
})

test('whoever was played last in a group is the opponent New battle picks', async ({ page }) => {
  await signInAsPreview(page)
  await page.goto('/groups/preview-group', { waitUntil: 'networkidle' })
  const dialog = await openNewBattle(page)
  const opponents = dialog.getByRole('group', { name: 'Opponent' }).getByRole('button')
  const played = await opponents.last().textContent()
  expect(await opponents.first().textContent()).not.toBe(played)
  await opponents.last().click()
  await dialog.getByRole('button', { name: 'Open battle' }).click()
  await page.waitForURL(/\/battles\/[^/]+$/)

  await page.goto('/groups/preview-group', { waitUntil: 'networkidle' })
  await openNewBattle(page)
  await expect(opponents.first()).toHaveText(played!)
  await expect(opponents.first()).toHaveAttribute('aria-pressed', 'true')
})

test('Back on a phone closes only the dialog on top', async ({ page }) => {
  await signInAsPreview(page)
  await page.setViewportSize(PHONE)
  await page.goto('/friends')
  await page.goto('/groups/preview-group', { waitUntil: 'networkidle' })
  // A group's game goes back to the battle it was opened from, which closes in turn.
  const hidden = await openGroupGame(page, 'Hidden lists')
  const newBattle = page.getByRole('dialog', { name: 'New battle', exact: true })
  await page.goBack()
  await expect(hidden).toBeHidden()
  await expect(newBattle).toBeVisible()
  await expect.poll(() => page.evaluate(() => 'dialogEntry' in history.state)).toBe(true)
  await page.goBack()
  await expect(newBattle).toBeHidden()

  await openNewBattle(page)
  await newBattle.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(newBattle).toBeHidden()

  await page.getByRole('button', { name: 'More for the fixtures' }).click()
  await page.getByRole('menuitem', { name: 'End game' }).click()
  await expect(page.getByRole('alertdialog')).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('alertdialog')).toBeHidden()
  await expect(page.getByRole('menuitem', { name: 'End game' })).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('menuitem', { name: 'End game' })).toBeHidden()
  await expect(page).toHaveURL('/groups/preview-group')

  // Neither the dialogs Back closed nor the one Cancel did leaves anything in the way.
  await page.goBack()
  await expect(page).toHaveURL('/friends')

  // Opened from a menu, it goes back to the menu. What it shows while it first loads takes the menu with it, so it loads before.
  await page.goto('/battles', { waitUntil: 'networkidle' })
  await openNewBattle(page)
  await expect(newBattle.getByRole('button', { name: 'Open battle' })).toBeVisible()
  await newBattle.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(newBattle).toBeHidden()
  await page.getByRole('link', { name: 'Rosters', exact: true }).click()
  const start = page.getByRole('menuitem', { name: 'Start a battle' })
  await retryUntilVisible(start, () =>
    page
      .getByRole('button', { name: /^Actions for/ })
      .first()
      .click({ timeout: 1_000 }),
  )
  await start.click()
  await expect(newBattle).toBeVisible()
  await page.goBack()
  await expect(newBattle).toBeHidden()
  await expect(start).toBeVisible()
})

test('New battle on Battles starts a round robin for the group picked there', async ({ page }) => {
  await signUp(page, uniqueName('Away starter'))
  await createGroup(page, uniqueName('First group'))
  const second = uniqueName('Second group')
  const groupUrl = await createGroup(page, second)
  await page.goto('/battles', { waitUntil: 'networkidle' })
  const dialog = await openGroupGame(page, 'Round robin')
  await dialog.getByRole('group', { name: 'Who with' }).getByRole('button', { name: second, exact: true }).click()
  await dialog.getByRole('button', { name: 'Start game' }).click()
  await page.waitForURL((url) => url.pathname === new URL(groupUrl).pathname)
  await expect(page.locator('[data-group-league]')).toBeVisible()
})

test('a group plays doubles with open lists from New battle', async ({ page }) => {
  await signInAsPreview(page)
  await page.goto('/groups/preview-group', { waitUntil: 'networkidle' })
  const dialog = await openNewBattle(page)
  await openSettings(dialog)
  await dialog.getByRole('button', { name: /^Doubles/ }).click()
  for (const [seat, name] of [
    ['Your ally', PREVIEW_ALLY_NAME],
    ['First opponent', PREVIEW_OPPONENT_NAME],
    ['Second opponent', PREVIEW_RIVAL_NAME],
  ]) {
    await dialog.getByRole('combobox', { name: seat }).click()
    await page.getByRole('option', { name, exact: true }).click()
  }
  await dialog.getByRole('button', { name: 'Open battle' }).click()
  await page.waitForURL(/\/battles\/[^/]+$/)
  const battleId = await battleIdFor(lastPathSegment(page.url()))
  await expectGroupBattle(battleId)
  expect(await productSql`SELECT user_id FROM battle_users WHERE battle_id = ${battleId}`).toHaveLength(4)
})

test('a last list standing game is played with the lists both players chose', async ({ page }) => {
  await signInAsPreview(page)
  await page.goto('/groups/preview-group-elimination#fixtures', { waitUntil: 'networkidle' })
  const game = page.locator('[data-own-game]')
  const opponent = game.locator('[data-side="opponent"]')
  // The opponent has already chosen, which shows without saying what.
  await expect(game).toContainText('has chosen')
  await expect(opponent.locator('[data-list]')).toHaveCount(2)
  const chooser = page.getByRole('dialog', { name: 'Choose your list' })
  await retryUntilVisible(chooser, () => game.getByRole('button', { name: 'Choose your list' }).click({ timeout: 1_000 }))
  // A different number from the opponent's, so the battle shows each player's own choice.
  await chooser.getByRole('group', { name: 'Your lists' }).getByRole('button').first().click()
  await chooser.getByRole('button', { name: /^Bring / }).click()
  await expect(chooser).toBeHidden()
  // Both choices are in, so only the two lists being played are left on show.
  await expect(game.locator('[data-list]')).toHaveCount(2)
  await expect(game.locator('[data-side="own"] [data-list="1"]')).toBeVisible()
  await expect(opponent.locator('[data-list="2"]')).toBeVisible()
  // The draw follows the players' ids, which are new in every database, so who the opponent is and what they brought varies.
  const opponentList = await opponent.locator('[data-list="2"]').innerText()
  await screenshot(page, 'league-elimination.png', { fullPage: true })
  await game.getByRole('button', { name: 'Start battle' }).click()
  await page.waitForURL(/\/battles\/[^/]+$/)
  const battleToken = lastPathSegment(page.url())
  const battleId = await battleIdFor(battleToken)
  await expectGroupBattle(battleId)
  const commands = await productSql<{ body: string }>`SELECT body FROM commands WHERE battle_id = ${battleId}`
  const { user } = (await (await page.request.get('/api/auth/get-session')).json()) as { user: { id: string } }
  const fielded = commands.flatMap(({ body }) => {
    const command = JSON.parse(body) as Command
    return command.kind === 'attach-roster' ? [[command.playerId === user.id ? 'own' : 'opponent', command.roster.name]] : []
  })
  const { own, opponent: theirs } = Object.fromEntries(fielded) as Record<string, string>
  expect(own).toBe('Cursed Skyshroud 2K')
  expect(theirs).toBeTruthy()
  expect(opponentList).toContain(theirs)
  // Back on the group, the fixture itself leads to that battle.
  await page.goto('/groups/preview-group-elimination#fixtures')
  await expect(game.getByRole('link', { name: 'Resume battle' })).toHaveAttribute('href', `/battles/${battleToken}`)
})

test('a group runs last list standing from sealing to its second round', async ({ browser }) => {
  test.setTimeout(240_000)
  const contexts = await Promise.all([
    browser.newContext({ viewport: { width: 1440, height: 1000 } }),
    browser.newContext(),
    browser.newContext({ viewport: PHONE }),
  ])
  const [owner, second, third] = await Promise.all(contexts.map((context) => context.newPage()))
  const names = ['Elimination host', 'Elimination second', 'Elimination third'].map(uniqueName)
  for (const [index, page] of [owner, second, third].entries()) {
    await signUp(page, names[index])
    await sealableRoster(page, `Elimination army ${index}`)
  }
  await createGroup(owner, uniqueName('Elimination group'))
  const url = owner.url().split('?')[0]
  await joinGroup(second, url, names[1])
  await joinGroup(third, url, names[2])
  await owner.reload()
  const setup = await openGroupGame(owner, 'Last list standing')
  await openSettings(setup)
  await setup.getByRole('group', { name: 'Lists per player' }).getByRole('button', { name: '2', exact: true }).click()
  await setup.getByRole('button', { name: 'Nothing', exact: true }).click()
  await setup.getByRole('button', { name: 'Start game' }).click()
  await expect(setup).toBeHidden()

  const publish = owner.locator('[data-group-league]').getByRole('button', { name: 'Publish' })
  await expect(owner.locator('[data-group-league]')).toBeVisible()
  for (const [index, page] of [owner, second, third].entries()) {
    // Starting it opened the lists for the owner.
    if (page !== owner) await page.goto(`${url}#fixtures`)
    const lists = page.getByRole('list', { name: 'Your lists' })
    for (const sealed of [1, 2]) {
      const chooser = page.getByRole('dialog', { name: 'Seal a roster' })
      await retryUntilVisible(chooser, () => lists.getByRole('button', { name: 'Seal a list' }).first().click({ timeout: 1_000 }))
      await chooser.locator(`[data-roster="Elimination army ${index}"]`).click()
      await chooser.getByRole('button', { name: `Seal Elimination army ${index}` }).click()
      await expect(lists.getByRole('button', { name: 'Swap' })).toHaveCount(sealed)
    }
    // Nobody is waited for until everyone who joined has sealed all of theirs.
    if (index < 2) await expect(publish).toBeDisabled()
  }
  await owner.reload()
  await expect(publish).toBeEnabled()
  await publish.click()
  await owner.getByRole('alertdialog').getByRole('button', { name: 'Publish' }).click()
  await expect(owner.getByRole('heading', { name: 'Lists left' })).toBeVisible()

  // Two of the three are drawn together and each chooses on their own page, as nobody may pick what they face.
  for (const page of [owner, second, third]) {
    await page.reload({ waitUntil: 'networkidle' })
    const choose = page.locator('[data-own-game]').getByRole('button', { name: 'Choose your list' })
    await expect(page.locator('[data-group-league]')).toBeVisible()
    if (!(await choose.isVisible())) continue
    const chooser = page.getByRole('dialog', { name: 'Choose your list' })
    await retryUntilVisible(chooser, () => choose.click({ timeout: 1_000 }))
    await chooser.getByRole('group', { name: 'Your lists' }).getByRole('button').first().click()
    await chooser.getByRole('button', { name: /^Bring / }).click()
    await expect(chooser).toBeHidden()
  }
  await owner.reload()
  // The organizer plays in the game or sits it out, as the draw had it.
  const own = owner.locator('[data-own-game]').getByRole('button', { name: 'Enter score' })
  if (await own.isVisible()) {
    await own.click()
    await fillScore(owner, ['70', '55'])
  } else await enterScore(owner, openFixture(owner, names[1], names[2]), ['70', '55'])
  await expect(owner.getByText('5 of 6', { exact: true })).toBeVisible()
  await owner.getByRole('button', { name: 'Start round 2' }).click()
  await expect(owner.locator('[data-round="2"]')).toBeVisible()
  await screenshot(owner, 'league-elimination-round.png', { fullPage: true })
})

test('an ended round robin stays readable in the history and another can start', async ({ browser }) => {
  const contexts = await Promise.all([
    browser.newContext({ viewport: { width: 1440, height: 1000 } }),
    browser.newContext(),
    browser.newContext(),
  ])
  const [owner, second, third] = await Promise.all(contexts.map((context) => context.newPage()))
  const names = ['League host', 'League second', 'League third'].map(uniqueName)
  await signUp(owner, names[0])
  await signUp(second, names[1])
  await signUp(third, names[2])
  await createGroup(owner, uniqueName('League group'))
  const url = owner.url().split('?')[0]
  await joinGroup(second, url)
  await joinGroup(third, url)
  await owner.goto(url)
  await startLeague(owner)
  for (const page of [owner, second, third]) {
    // Starting it opened the fixtures for the owner.
    if (page !== owner) await page.goto(`${url}#fixtures`, { waitUntil: 'networkidle' })
    const join = page.locator('[data-group-league]').getByRole('button', { name: 'Join', exact: true })
    if (page === second) {
      await page.route('**/_serverFn/**', (route) => (route.request().method() === 'POST' ? route.abort('failed') : route.continue()))
      await join.click()
      await expect(page.locator('[data-group-league]').getByRole('alert')).toBeVisible()
      await page.unroute('**/_serverFn/**')
    }
    await join.click()
    await expect(page.locator('[data-group-league]').getByRole('button', { name: 'Leave', exact: true })).toBeVisible()
  }
  await owner.reload()
  await owner.getByRole('button', { name: 'Publish' }).click()
  await owner.getByRole('alertdialog').getByRole('button', { name: 'Publish' }).click()
  // An organizer outside a fixture records the score of a game that wasn't tracked here.
  await enterScore(owner, openFixture(owner, names[1], names[2]), ['70', '55'], { refusedOnce: true })
  // Each player's row shows it from their side.
  await expect(owner.locator('[data-round-picture]').getByRole('link', { name: /: won 70–55$/ })).toHaveCount(1)
  await expect(owner.locator('[data-round-picture]').getByRole('link', { name: /: lost 55–70$/ })).toHaveCount(1)
  await screenshot(owner, 'league-entered-score.png', { fullPage: true })
  await owner.getByRole('button', { name: 'More for the fixtures' }).click()
  await owner.getByRole('menuitem', { name: 'End game' }).click()
  await owner.getByRole('alertdialog').getByRole('button', { name: 'End game' }).click()
  await expect(owner.locator('[data-group-league]')).toHaveCount(0)
  const past = owner.getByRole('dialog', { name: /the round robin/ })
  await retryUntilVisible(past, () => owner.locator('[data-past-league]').getByRole('button').click({ timeout: 1_000 }))
  await expect(past.getByRole('rowheader').filter({ hasText: names[2] })).toBeVisible()
  await screenshot(owner, 'past-leagues.png', { fullPage: true })
  await past.getByRole('button', { name: 'Close', exact: true }).click()
  await expect((await openNewBattle(owner)).getByRole('button', { name: /^Round robin/ })).toBeEnabled()
})

test('a round robin seals every list before it starts and plays its fixtures with them', async ({ browser }) => {
  test.setTimeout(240_000)
  const contexts = await Promise.all([
    browser.newContext({ viewport: { width: 1440, height: 1000 } }),
    browser.newContext(),
    browser.newContext(),
  ])
  const [owner, second, third] = await Promise.all(contexts.map((context) => context.newPage()))
  await installInspector(owner)
  const names = ['Sealed league host', 'Sealed league second', 'Sealed league third'].map(uniqueName)
  for (const [index, page] of [owner, second, third].entries()) {
    await signUp(page, names[index])
    await sealableRoster(page, `League army ${index}`)
  }
  await createGroup(owner, uniqueName('Sealed league group'))
  const url = owner.url().split('?')[0]
  await joinGroup(second, url)
  await joinGroup(third, url)
  await owner.goto(url)
  await startLeague(owner, { sealed: true })
  const league = (page: Page) => page.locator('[data-group-league]')
  for (const [index, page] of [owner, second, third].entries()) {
    await page.goto(url)
    await expect(league(page)).toBeVisible()
    await expect(page.getByRole('button', { name: 'Join', exact: true })).toHaveCount(0)
    const chooser = page.getByRole('dialog', { name: 'Seal a roster' })
    await retryUntilVisible(chooser, () => league(page).getByRole('button', { name: 'Seal a list to join' }).click({ timeout: 1_000 }))
    await chooser.locator(`[data-roster="League army ${index}"]`).click()
    await chooser.getByRole('button', { name: `Seal League army ${index}` }).click()
    await expect(league(page).getByRole('button', { name: 'Swap your list' })).toBeVisible()
  }
  // Nobody sees another player's list before the league is published.
  await expect(owner.getByText('League army 1')).toHaveCount(0)
  await owner.reload()
  await expect(league(owner).locator(`[data-person="${names[2]}"]`).getByText('Sealed', { exact: true })).toBeVisible()
  await expect(league(owner).locator(`[data-person="${names[0]}"]`).getByText('League army 0')).toBeVisible()
  await league(owner).getByRole('button', { name: 'Publish' }).click()
  await owner.getByRole('alertdialog').getByRole('button', { name: 'Publish' }).click()
  const lists = owner.locator('[data-league-lists]')
  // A running league names each player's sealed list.
  await expect(lists.getByText('League army 1', { exact: false })).toBeVisible()
  // An organizer sends a list back while the league runs, and its player seals a replacement.
  await lists.getByRole('button', { name: `Unseal ${names[2]}’s roster` }).click()
  await owner.getByRole('alertdialog').getByRole('button', { name: 'Unseal roster' }).click()
  await expect(lists.getByText('No roster yet. Someone in the group unsealed it for a replacement.')).toBeVisible()
  await expect(owner.locator('[data-fixture]').getByText('No list').first()).toBeVisible()
  await third.goto(`${url}#fixtures`)
  const replacement = third.getByRole('dialog', { name: 'Seal a roster' })
  await retryUntilVisible(replacement, () => third.getByRole('button', { name: 'Seal a replacement' }).click({ timeout: 1_000 }))
  await replacement.locator('[data-roster="League army 2"]').click()
  await replacement.getByRole('button', { name: 'Seal League army 2' }).click()
  await expect(third.locator('[data-league-lists]').getByText('League army 2', { exact: false })).toBeVisible()
  // A score entered for a game nobody started starts its battle with the sealed lists, as a player's start would.
  await enterScore(owner, openFixture(owner, names[1], names[2]), ['64', '40'])
  await expect(owner.locator('[data-round-picture]').getByRole('link', { name: /: won 64–40$/ })).toHaveCount(1)
  await owner.goto(url)
  await league(owner).getByRole('button', { name: 'Start battle' }).click()
  await owner.waitForURL(/\/battles\/[^/]+$/)
  const uiBattleId = await battleIdFor(lastPathSegment(owner.url()))
  await owner.goto(url)
  // The assistant takes the other playable fixture and its sealed-list arguments from the group read.
  await expect.poll(() => agentTools(owner)).toContain('get_my_group')
  const result = await call(owner, 'get_my_group', { token: lastPathSegment(url) })
  const leagueResult = result.structuredContent?.league as {
    yourFixtures: { startTool: string | null; start: Record<string, unknown> | null }[]
  }
  const fixture = leagueResult.yourFixtures.find(({ start }) => start !== null)!
  expect(fixture.startTool).toBe('start_event_battle')
  const starting = call(owner, fixture.startTool!, fixture.start!)
  await owner
    .getByRole('dialog', { name: /^Start my .*battle$/ })
    .getByRole('button', { name: 'Approve change' })
    .click()
  const started = await starting
  expect(started.isError).not.toBe(true)
  const battleId = await battleIdFor(started.structuredContent!.token as string)
  expect(battleId).not.toBe(uiBattleId)
  for (const id of [battleId, uiBattleId]) {
    const commands = await productSql<{ seq: number; body: string }>`SELECT seq, body FROM commands WHERE battle_id = ${id}`
    const kinds = commands.toSorted((a, b) => a.seq - b.seq).map((row) => (JSON.parse(row.body) as Command).kind)
    expect(kinds.slice(0, 2)).toEqual(['set-battle-group', 'configure-battle'])
    expect(kinds).toContain('lock-sealed-event-rosters')
  }
})

/** Starts a league from New battle, sealing lists before it starts when asked, which leaves the page on what it started. */
async function startLeague(page: Page, { sealed = false } = {}) {
  const dialog = await openGroupGame(page, 'Round robin')
  if (sealed) {
    await openSettings(dialog)
    await dialog.getByRole('switch', { name: 'Seal lists before it starts' }).click()
  }
  await dialog.getByRole('button', { name: 'Start game' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.locator('[data-group-league]')).toBeVisible()
}

async function openNewBattle(page: Page) {
  const dialog = page.getByRole('dialog', { name: 'New battle', exact: true })
  await retryUntilVisible(dialog, () => pressNewBattle(page))
  return dialog
}

/** Opens one of the games a group plays from New battle, which then goes by that game's name. */
async function openGroupGame(page: Page, name: 'Hidden lists' | 'Round robin' | 'Last list standing') {
  await (await openNewBattle(page)).getByRole('button', { name: new RegExp(`^${name}`) }).click()
  const dialog = page.getByRole('dialog', { name, exact: true })
  await expect(dialog).toBeVisible()
  return dialog
}

const openSettings = (dialog: Locator) => dialog.getByRole('button', { name: /^Settings/ }).click()

const setUpHiddenListGame = (page: Page) => openGroupGame(page, 'Hidden lists')
