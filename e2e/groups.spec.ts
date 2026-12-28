import { call, installInspector, names as agentTools } from './webmcpInspector'
import { recordEvents } from './telemetry.harness'
import { expect, test, type Locator, type Page, type Route } from './test'
import {
  befriend,
  createBattle,
  openSetup,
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

test.setTimeout(120_000)

/** Founds a group from the groups page and returns its address once its page shows. */
async function createGroup(page: Page, name: string) {
  await page.goto('/groups')
  const create = page.getByRole('dialog', { name: 'New group' })
  await retryUntilVisible(create, () => page.getByRole('button', { name: 'New group', exact: true }).click({ timeout: 1_000 }))
  await create.getByLabel('Name').fill(name)
  await create.getByRole('button', { name: 'Create group' }).click()
  await expect(page.getByRole('heading', { name })).toBeVisible()
  return page.url()
}

/** Joins a group from its page until the member list names the player. */
async function joinGroup(page: Page, groupUrl: string, name: string) {
  await page.goto(groupUrl)
  await retryUntilVisible(page.locator('[data-person]').filter({ hasText: name }), () =>
    page.getByRole('button', { name: 'Join group' }).click({ timeout: 1_000 }),
  )
}

const expectGroupBattle = (battleId: string) =>
  expect.poll(async () => (await productSql`SELECT group_id FROM group_battles WHERE battle_id = ${battleId}`).length).toBe(1)

test('group members choose their group at battle setup', async ({ browser }) => {
  const owner = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage()
  const member = await (await browser.newContext()).newPage()
  const ownerName = uniqueName('Group owner')
  const memberName = uniqueName('Group member')
  await signUp(owner, ownerName)
  await signUp(member, memberName)
  await befriend(owner, member)

  const groupName = uniqueName('Thursday group')
  const groupUrl = await createGroup(owner, groupName)

  await joinGroup(member, groupUrl, memberName)

  const battleUrl = await createBattle(owner, { opponent: member })
  const choice = await openSetup(owner, 'group')
  const group = choice.getByRole('combobox', { name: 'Record for a group' })
  await expect(group).toHaveText(/No group/)
  await retryUntilVisible(owner.getByRole('option', { name: groupName }), () => group.click())
  await owner.getByRole('option', { name: groupName }).click()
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

test('members who are not friends start a group game from the group page', async ({ browser }) => {
  const owner = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage()
  const member = await (await browser.newContext()).newPage()
  await signUp(owner, uniqueName('Group host'))
  const memberName = uniqueName('Group regular')
  await signUp(member, memberName)

  const groupName = uniqueName('Open night')
  const groupUrl = await createGroup(owner, groupName)
  await joinGroup(member, groupUrl, memberName)

  await owner.reload()
  await openNewGame(owner)
  await owner.getByRole('dialog', { name: 'New game', exact: true }).getByRole('button', { name: 'Start battle' }).click()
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
  await joinGroup(member, groupUrl, memberName)

  // The game is started, sealed, revealed and played without leaving the group page.
  await owner.reload()
  const dialog = await setUpHiddenListGame(owner)
  await dialog.getByRole('button', { name: 'Start game' }).click()
  await expect(owner).toHaveURL(/\/groups\/[^/?]+\?game=/)
  const gameToken = new URL(owner.url()).searchParams.get('game')!
  const game = owner.locator('[data-hidden-list-game]')
  await sealFromGroup(owner, game, 'Host army')
  await member.goto(groupUrl)
  await sealFromGroup(member, member.locator('[data-hidden-list-game]'), 'Regular army')

  await owner.reload()
  await expect(game.getByRole('button', { name: /^Simulate against/ })).toHaveCount(0)
  await game.getByRole('button', { name: 'Reveal lists' }).click()
  await owner.getByRole('alertdialog', { name: 'Reveal every list?' }).getByRole('button', { name: 'Reveal lists' }).click()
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
  await expect(owner.getByRole('heading', { name: 'New game', exact: true })).toHaveCount(0)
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

  // Hidden-list games stay off the tournaments page, and their own address opens them on the group, even once played.
  const token = lastPathSegment(groupUrl)
  await owner.goto('/tournaments')
  await expect(owner.getByRole('heading', { name: 'Tournaments', exact: true })).toBeVisible()
  await expect(owner.locator(`[data-sealed-event="${gameToken}"]`)).toHaveCount(0)
  await owner.goto(`/tournaments/${gameToken}`)
  await expect(owner).toHaveURL(new RegExp(`/groups/${token}\\?game=${gameToken}`))
  await expect(owner.locator(`[data-hidden-list-game="${gameToken}"]`)).toContainText('Regular army')
  // A battle still being played shows once on the tab, inside its game under Up next, besides the card's way back to it.
  await expect(owner.getByRole('tabpanel').locator(`a[href="${battlePath}"]`)).toHaveCount(1)
  await expect(owner.locator('[data-group-next]').getByRole('link', { name: 'Resume battle' })).toHaveAttribute('href', battlePath)
  const midnight = await owner.evaluate(() => {
    const date = new Date()
    date.setHours(24, 0, 0, 0)
    return date.getTime()
  })
  await owner.clock.fastForward(midnight - (await owner.evaluate(() => Date.now())) + 1)
  // An undated game has no day to end, so it stays under Up next after the reveal day rather than among the past games.
  await expect(
    owner.getByRole('heading', { name: 'Up next', exact: true }).locator('..').locator(`[data-hidden-list-game="${gameToken}"]`),
  ).toBeVisible()
  await expect(owner.getByRole('heading', { name: /^Past games/ })).toHaveCount(0)
  await expect(game.getByRole('button', { name: `Simulate against ${memberName}`, exact: true })).toBeVisible()
  await expect(game.locator(`a[href="${battlePath}"]`)).toBeVisible()
  await screenshot(owner, 'group-game-after-midnight.png', { fullPage: true })
  await game.locator(`a[href="${battlePath}"]`).click()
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
  for (const player of [ally, partner]) {
    await player.goto(groupUrl)
    await retryUntilVisible(player.getByRole('button', { name: 'Copy invite link' }), () =>
      player.getByRole('button', { name: 'Join group' }).click({ timeout: 1_000 }),
    )
  }

  await solo.reload()
  const dialog = await setUpHiddenListGame(solo)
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
  await game(solo).getByRole('button', { name: 'Reveal lists' }).click()
  await solo.getByRole('alertdialog', { name: 'Reveal every list?' }).getByRole('button', { name: 'Reveal lists' }).click()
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
  await page.goto('/groups/preview-group')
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
  // Past games fold above the battles, each showing its lists; the tab they once had leads there.
  await page.goto('/groups/preview-group?tab=games')
  await page.locator('[data-past-games] summary').click()
  const past = page.locator('[data-hidden-list-game="preview-group-game-duel-past"]')
  await expect(past.getByRole('button', { name: `Simulate against ${PREVIEW_OPPONENT_NAME}`, exact: true })).toBeVisible()
  await expect(past.getByRole('button', { name: /^Play / })).toHaveCount(0)
  await past.getByRole('button', { name: `Simulate against ${PREVIEW_OPPONENT_NAME}`, exact: true }).click()
  await expect(simulator.getByRole('group', { name: 'Attacking with', exact: true })).toContainText(PREVIEW_PLAYER_NAME)
  await expect(simulator.getByRole('group', { name: 'Defending with', exact: true })).toContainText(PREVIEW_OPPONENT_NAME)
  await simulator.getByRole('button', { name: 'Close', exact: true }).click()
  await page.goto('/groups/preview-group')
  await page.setViewportSize(PHONE)
  await game.scrollIntoViewIfNeeded()
  await screenshot(page, 'group-doubles-mobile.png')
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.getByRole('heading', { name: 'Up next', exact: true }).scrollIntoViewIfNeeded()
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
  // The page still names the previous game, so it follows it to the past games below.
  const past = page.getByRole('heading', { name: /^Past games/ }).locator('..')
  await expect(past.locator(`[data-hidden-list-game="${previous}"]`)).toBeVisible()
  await expect(past.getByRole('button', { name: 'Seal your list', exact: true })).toHaveCount(0)
  const next = page.getByRole('heading', { name: 'Up next', exact: true }).locator('..')
  await expect(next.locator(`[data-hidden-list-game="${current}"]`)).toBeVisible()
  await organizer.close()
  await screenshot(page, 'group-replaced-game.png', { fullPage: true })
})

test('a fixture starts its battle from the group page and links to it', async ({ page }) => {
  await signInAsPreview(page)
  await page.goto('/groups/preview-group', { waitUntil: 'networkidle' })
  await page.locator('[data-group-league]').getByRole('button', { name: 'Start battle', exact: true }).first().click()
  await page.waitForURL(/\/battles\/[^/]+$/)
  const token = lastPathSegment(page.url())
  await page.goto('/groups/preview-group')
  await expect(page.locator(`[data-group-league] a[href="/battles/${token}"]`)).toHaveText('Setting up')
})

test('New game keeps each kind’s settings, holds a failed start and offers a member only a battle', async ({ page }) => {
  await signInAsPreview(page)
  await page.goto('/groups/preview-group', { waitUntil: 'networkidle' })
  const dialog = await openNewGame(page)
  await expect(dialog.getByRole('button', { name: /^Round robin/ })).toBeDisabled()
  await dialog.getByRole('button', { name: /^Doubles/ }).click()
  await dialog.getByRole('button', { name: /^Hidden lists/ }).click()
  await expect(dialog.getByRole('button', { name: /^Doubles/ })).toHaveAttribute('aria-pressed', 'false')
  await dialog.getByRole('button', { name: /^One battle/ }).click()
  await expect(dialog.getByRole('button', { name: /^Doubles/ })).toHaveAttribute('aria-pressed', 'true')
  await dialog.getByRole('button', { name: /^Duel/ }).click()

  const refuse = (route: Route) => (route.request().method() === 'POST' ? route.abort() : route.fallback())
  await page.route('**/_serverFn/**', refuse)
  await dialog.getByRole('button', { name: 'Start battle' }).click()
  await expect(dialog.getByRole('alert')).toBeVisible()
  await page.unroute('**/_serverFn/**', refuse)
  await dialog.getByRole('button', { name: 'Start battle' }).click()
  await page.waitForURL(/\/battles\/[^/]+$/)

  // In a group somebody else runs there is nothing to choose between.
  await page.goto('/groups/preview-group-friday', { waitUntil: 'networkidle' })
  const member = await openNewGame(page)
  await expect(member.getByRole('button', { name: 'Start battle' })).toBeEnabled()
  await expect(member.getByRole('group', { name: 'What are you playing?' })).toHaveCount(0)
})

test('a group plays doubles with open lists from New game', async ({ page }) => {
  await signInAsPreview(page)
  await page.goto('/groups/preview-group', { waitUntil: 'networkidle' })
  const dialog = await openNewGame(page)
  await dialog.getByRole('button', { name: /^Doubles/ }).click()
  for (const [seat, name] of [
    ['Your ally', PREVIEW_ALLY_NAME],
    ['First opponent', PREVIEW_OPPONENT_NAME],
    ['Second opponent', PREVIEW_RIVAL_NAME],
  ]) {
    await dialog.getByRole('combobox', { name: seat }).click()
    await page.getByRole('option', { name, exact: true }).click()
  }
  await dialog.getByRole('button', { name: 'Start battle' }).click()
  await page.waitForURL(/\/battles\/[^/]+$/)
  const battleId = await battleIdFor(lastPathSegment(page.url()))
  await expectGroupBattle(battleId)
  expect(await productSql`SELECT user_id FROM battle_users WHERE battle_id = ${battleId}`).toHaveLength(4)
})

test('a last list standing game is played with the lists both players chose', async ({ page }) => {
  await signInAsPreview(page)
  await page.goto('/groups/preview-group-elimination', { waitUntil: 'networkidle' })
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
  await page.goto('/groups/preview-group-elimination')
  await expect(game.getByRole('link', { name: 'Resume battle' })).toHaveAttribute('href', `/battles/${battleToken}`)
})

test('an organizer runs last list standing from sealing to its second round', async ({ browser }) => {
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
  const setup = await openNewGame(owner)
  await setup.getByRole('button', { name: /^Last list standing/ }).click()
  await setup.getByRole('combobox', { name: 'Lists per player' }).click()
  await owner.getByRole('option', { name: '2 lists' }).click()
  await setup.getByRole('button', { name: /^No limit/ }).click()
  await setup.getByRole('button', { name: 'Start game' }).click()
  await expect(setup).toBeHidden()

  const publish = owner.locator('[data-group-league]').getByRole('button', { name: 'Publish' })
  for (const [index, page] of [owner, second, third].entries()) {
    await page.goto(url)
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

  // Whoever the draw seats, the organizer can bring the round to its end alone: their own choice, then anybody else's.
  const choose = async (button: Locator) => {
    const chooser = owner.getByRole('dialog', { name: /^Choose / })
    await retryUntilVisible(chooser, () => button.click({ timeout: 1_000 }))
    await chooser.getByRole('group').getByRole('button').first().click()
    await chooser.getByRole('button', { name: /^Bring / }).click()
    await expect(chooser).toBeHidden()
  }
  const own = owner.locator('[data-own-game]').getByRole('button', { name: 'Choose your list' })
  if (await own.isVisible()) await choose(own)
  const score = owner.getByRole('button', { name: /^Enter score for round 1/ })
  const stand = owner.getByRole('button', { name: /^Choose for / })
  await expect(async () => {
    if (await stand.count()) await choose(stand.first())
    await expect(score).toBeVisible({ timeout: 2_000 })
  }).toPass({ timeout: 60_000 })
  await score.click()
  const entry = owner.getByRole('dialog', { name: /score$/ })
  await entry.getByRole('textbox').first().fill('70')
  await entry.getByRole('textbox').last().fill('55')
  await entry.getByRole('button', { name: 'Save score' }).click()
  await expect(entry).toBeHidden()
  await expect(owner.getByText('5 of 6', { exact: true })).toBeVisible()
  await owner.getByRole('button', { name: 'Start round 2' }).click()
  await expect(owner.locator('[data-league-round="2"]')).toBeVisible()
  await screenshot(owner, 'league-elimination-round.png', { fullPage: true })
})

test('an ended round robin stays readable under past games and another can start', async ({ browser }) => {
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
  await joinGroup(second, url, names[1])
  await joinGroup(third, url, names[2])
  await owner.goto(url)
  await startLeague(owner)
  for (const page of [owner, second, third]) {
    // Links from when round robins had their own tab still open on them.
    await page.goto(`${url}?tab=league`, { waitUntil: 'networkidle' })
    const join = page.locator('[data-group-next]').getByRole('button', { name: 'Join', exact: true })
    if (page === second) {
      await page.route('**/_serverFn/**', (route) => (route.request().method() === 'POST' ? route.abort('failed') : route.continue()))
      await join.click()
      await expect(page.locator('[data-group-next]').getByRole('alert')).toBeVisible()
      await page.unroute('**/_serverFn/**')
    }
    await join.click()
    await expect(page.locator('[data-group-league]').getByRole('button', { name: 'Leave', exact: true })).toBeVisible()
  }
  await owner.reload()
  await owner.getByRole('button', { name: 'Publish' }).click()
  await owner.getByRole('alertdialog').getByRole('button', { name: 'Publish' }).click()
  // An organizer outside a fixture records the score of a game that wasn't tracked here.
  await openRounds(owner)
  const fixture = owner.locator('[data-fixture]').filter({ hasText: names[1] }).filter({ hasText: names[2] })
  await fixture.getByRole('button', { name: /^Enter score for round/ }).click()
  const score = owner.getByRole('dialog', { name: /score$/ })
  await score.getByRole('textbox').first().fill('70')
  await score.getByRole('textbox').last().fill('55')
  await screenshot(owner, 'league-enter-score.png')
  await score.getByRole('button', { name: 'Save score' }).click()
  await expect(score).toBeHidden()
  await expect(fixture.getByRole('link')).toHaveText('70 – 55')
  await screenshot(owner, 'league-entered-score.png', { fullPage: true })
  await owner.getByRole('button', { name: 'More for the fixtures' }).click()
  await owner.getByRole('menuitem', { name: 'End game' }).click()
  await owner.getByRole('alertdialog').getByRole('button', { name: 'End game' }).click()
  await expect(owner.locator('[data-group-league]')).toHaveCount(0)
  await owner.getByRole('tab', { name: 'Battles' }).click()
  await owner.locator('[data-past-games] summary').click()
  const past = owner.locator('[data-past-leagues]')
  await past.getByRole('button', { name: /\bended /i }).click()
  await expect(past.getByRole('table').getByText(names[2])).toBeVisible()
  await screenshot(owner, 'past-leagues.png', { fullPage: true })
  await expect((await openNewGame(owner)).getByRole('button', { name: /^Round robin/ })).toBeEnabled()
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
  await joinGroup(second, url, names[1])
  await joinGroup(third, url, names[2])
  await owner.goto(url)
  await startLeague(owner, { sealed: true })
  const league = (page: Page) => page.locator('[data-group-league]')
  for (const [index, page] of [owner, second, third].entries()) {
    await page.goto(url)
    await expect(page.locator('[data-group-next]').getByRole('button', { name: 'Go to seal a list' })).toBeVisible()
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
  // A running league's table names each player's sealed list.
  await expect(lists.getByText('League army 1', { exact: false })).toBeVisible()
  // An organizer sends a list back while the league runs, and its player seals a replacement.
  await lists.getByRole('button', { name: `Unseal ${names[2]}’s roster` }).click()
  await owner.getByRole('alertdialog').getByRole('button', { name: 'Unseal roster' }).click()
  await expect(lists.getByText('No roster yet. The organizer unsealed it for a replacement.')).toBeVisible()
  await openRounds(owner)
  await expect(owner.locator('[data-fixture]').filter({ hasText: names[2] }).getByText('Waiting for a list').first()).toBeVisible()
  await third.goto(url)
  const replacement = third.getByRole('dialog', { name: 'Seal a roster' })
  await retryUntilVisible(replacement, () => third.getByRole('button', { name: 'Seal a replacement' }).click({ timeout: 1_000 }))
  await replacement.locator('[data-roster="League army 2"]').click()
  await replacement.getByRole('button', { name: 'Seal League army 2' }).click()
  await expect(third.locator('[data-league-lists]').getByText('League army 2', { exact: false })).toBeVisible()
  // A score entered for a game nobody started starts its battle with the sealed lists, as a player's start would.
  const untracked = owner.locator('[data-fixture]').filter({ hasText: names[1] }).filter({ hasText: names[2] })
  await untracked.getByRole('button', { name: /^Enter score for round/ }).click()
  const score = owner.getByRole('dialog', { name: /score$/ })
  await score.getByRole('textbox').first().fill('64')
  await score.getByRole('textbox').last().fill('40')
  await score.getByRole('button', { name: 'Save score' }).click()
  await expect(score).toBeHidden()
  await expect(untracked.getByRole('link')).toHaveText('64 – 40')
  // What's waiting on the reader shows on the overview only.
  await owner.goto(url)
  await owner.locator('[data-group-next]').getByRole('button', { name: 'Start battle' }).click()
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
  await owner.getByRole('dialog', { name: 'Start my tournament battle' }).getByRole('button', { name: 'Approve change' }).click()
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

/** Every round but the current one is folded, so an organizer opens them to reach every fixture. */
async function openRounds(page: Page) {
  // Only a published league has the Fixtures heading, and publishing redraws the rounds, so wait for them first.
  await expect(page.getByRole('heading', { name: 'Fixtures', exact: true })).toBeVisible()
  for (const round of await page.locator('[data-league-round]').all())
    await round.evaluate((element) => ((element as HTMLDetailsElement).open = true))
}

/** Starts a league from New game, sealing lists before it starts when asked, which leaves the page on what it started. */
async function startLeague(page: Page, { sealed = false } = {}) {
  const dialog = await openNewGame(page)
  await dialog.getByRole('button', { name: /^Round robin/ }).click()
  if (sealed) await dialog.getByRole('switch', { name: 'Seal lists before it starts' }).click()
  await dialog.getByRole('button', { name: 'Start game' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.locator('[data-group-league]')).toBeVisible()
}

async function openNewGame(page: Page) {
  const dialog = page.getByRole('dialog', { name: 'New game', exact: true })
  await retryUntilVisible(dialog, () => page.getByRole('button', { name: 'New game', exact: true }).click({ timeout: 1_000 }))
  return dialog
}

/** Opens New game on a hidden-list game's settings. */
async function setUpHiddenListGame(page: Page) {
  const dialog = await openNewGame(page)
  await dialog.getByRole('button', { name: /^Hidden lists/ }).click()
  return dialog
}

/** Seals a saved roster from the group page's hidden-list game card, which also enters its player. */
async function sealFromGroup(page: Page, game: Locator, rosterName: string) {
  const chooser = page.getByRole('dialog', { name: 'Seal a roster' })
  await retryUntilVisible(chooser, () => game.getByRole('button', { name: /^(Seal|Swap) your list$/ }).click({ timeout: 1_000 }))
  await chooser.locator(`[data-roster="${rosterName}"]`).click()
  await chooser.getByRole('button', { name: `Seal ${rosterName}` }).click()
  await expect(chooser).toBeHidden()
  await expect(game.getByRole('button', { name: 'Swap your list' })).toBeVisible()
}
