import type { WebSocketRoute } from '@playwright/test'
import { expect, test, type Page } from './test'
import { takeTheTurn, PHONE, twoPlayerBattle } from './account'
import { screenshot } from './screenshots'
import { listen } from './realtime'

test('a battle stays in step across two devices', async ({ browser }) => {
  const alice = await (await browser.newContext()).newPage()
  const bob = await (await browser.newContext()).newPage()
  const socket = listen(bob)
  const { aliceName, bobName } = await twoPlayerBattle(alice, bob)

  await takeTheTurn(alice)
  await expect(panel(bob, 'Death Guard').locator('[data-stat="cp"]')).toHaveText('1')
  // Bob's screen followed the battle's channel rather than its five-second poll, told which command the log reached.
  expect(socket.heard(/^battle:/).some(({ data }) => typeof data.seq === 'number')).toBe(true)
  await bob.getByRole('button', { name: 'End the command phase' }).click()
  await expect(bob.getByRole('heading', { name: 'movement phase' })).toBeVisible()
  await expect(panel(bob, 'Necrons').locator('[data-stat="cp"]')).toHaveText('1')

  // Only the side's own players gain its command points; the table across reads the count.
  await expect(panel(bob, 'Necrons').getByRole('button', { name: '+1 CP' })).toHaveCount(0)
  // A press made before Alice's page hears Bob end her command phase is sent against an older history and comes back stale.
  await expect(alice.getByRole('heading', { name: 'movement phase' })).toBeVisible()
  await panel(alice, 'Necrons').getByRole('button', { name: '+1 CP' }).click()
  await expect(panel(alice, 'Necrons').locator('[data-stat="cp"]')).toHaveText('2')
  await expect(panel(bob, 'Necrons').locator('[data-stat="cp"]')).toHaveText('2')
  await expect(panel(alice, 'Necrons').getByRole('button', { name: 'Additional CP already gained this round' })).toBeDisabled()
  await alice.getByRole('button', { name: 'Undo latest action' }).click()
  await expect(panel(bob, 'Necrons').locator('[data-stat="cp"]')).toHaveText('1')
  await expect(panel(alice, 'Necrons').getByRole('button', { name: '+1 CP' })).toBeEnabled()

  await screenshot(alice, 'tracker-alice.png', { fullPage: true })
  await screenshot(bob, 'tracker-bob.png', { fullPage: true })
  await alice.setViewportSize(PHONE)
  // The same scoreboard as the desktop one, so a phone and a laptop cannot disagree
  // about the score. What each army is stays in its own panel rather than being said
  // a second time up here, where there is no room for it.
  const scoreboard = alice.getByRole('region', { name: 'Battle scoreboard' })
  await expect(scoreboard).toContainText(aliceName)
  await expect(scoreboard).toContainText(bobName)
  await expect(scoreboard).not.toContainText('Awakened Dynasty')
  await expect(panel(alice, 'Necrons')).toContainText('Awakened Dynasty')
  await screenshot(alice, 'tracker-phone.png', { fullPage: true })
  await alice.getByRole('tab', { name: 'Battle', exact: true }).click()
  await expect(alice.getByText(new RegExp(`${bobName} ends the command phase for ${aliceName}`))).toBeVisible()
  await screenshot(alice, 'tracker-events.png', { fullPage: true })

  // Pinned flush to the application tabs on mobile and the viewport otherwise. A
  // margin between fixed controls is invisible in the markup and obvious on a phone.
  for (const width of [390, 768, 1023]) {
    await alice.setViewportSize({ width, height: 844 })
    const tabs = alice.getByRole('navigation', { name: 'Application sections' })
    const boundary = (await tabs.isVisible())
      ? await tabs.evaluate((node) => node.getBoundingClientRect().top)
      : await alice.evaluate(() => window.innerHeight)
    const gap = await alice
      .locator('[data-turn-control]')
      .evaluate((node, bottom) => bottom - node.getBoundingClientRect().bottom, boundary)
    expect(gap, `turn control at ${width}px`).toBe(0)
  }
  await alice.setViewportSize(PHONE)
  await alice.getByRole('tab', { name: 'Battle', exact: true }).click()
  await alice.getByRole('button', { name: 'Battle options' }).click()
  await alice.getByRole('menuitem', { name: 'Concede battle', exact: true }).click()
  const concession = alice.getByRole('alertdialog', { name: 'Concede battle?' })
  const players = concession.getByRole('combobox', { name: 'Who is conceding?' })
  await expect(players.getByText(`${aliceName} (you)`, { exact: true })).toBeVisible()
  await alice.getByRole('button', { name: 'Keep playing' }).click()
  await expect(alice.getByRole('button', { name: /End the .+ phase/ })).toBeVisible()

  await alice.getByRole('button', { name: 'Battle options' }).click()
  await alice.getByRole('menuitem', { name: 'Concede battle', exact: true }).click()
  await players.click()
  await alice.getByRole('option', { name: bobName, exact: true }).click()
  await expect(players.getByText(bobName, { exact: true })).toBeVisible()
  await screenshot(concession, 'concede-phone.png')
  await concession.getByRole('button', { name: 'Concede battle', exact: true }).click()
  await expect(alice.getByRole('heading', { name: `${aliceName} wins by concession` })).toBeVisible()
  // The confetti is the winner's, on the winner's device: the player who conceded gets the result and nothing else.
  await expect(bob.locator('[data-victory="confetti"]')).toHaveCount(0)
})

test('a live spectator sees the active clock advance', async ({ page }) => {
  await page.clock.install()
  await page.goto('/battles/preview-group-game-battle-doubles')
  await page.getByRole('tab', { name: 'Turn times', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Write a note' })).toHaveCount(0)

  const command = page.getByRole('row').filter({ has: page.getByRole('rowheader', { name: /^command$/i }) })
  const activeTime = command.getByRole('cell').first()
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 5_000)
  await expect(activeTime).toHaveText(/^\d+(?::\d{2}){1,2}$/)
  const elapsedSeconds = async () => (await activeTime.innerText()).split(':').reduce((seconds, part) => seconds * 60 + Number(part), 0)

  const before = await elapsedSeconds()
  await page.clock.runFor(3_000)
  await expect.poll(elapsedSeconds).toBe(before + 3)
  await expect(command.getByRole('cell').last()).toHaveText('0:00')
})

test('a dropped live connection reconnects without a new ticket and keeps the battle in step', async ({ browser }) => {
  const alice = await (await browser.newContext()).newPage()
  const bobContext = await browser.newContext()
  // Sockets the page holds open, so the test can drop them as a network failure would.
  const live = new Map<WebSocketRoute, WebSocketRoute>()
  await bobContext.routeWebSocket(/\/connection\/websocket/, (route) => {
    const server = route.connectToServer()
    live.set(route, server)
    route.onClose((code, reason) => {
      live.delete(route)
      void server.close({ code, reason })
    })
    server.onClose((code, reason) => {
      live.delete(route)
      void route.close({ code, reason })
    })
  })
  const bob = await bobContext.newPage()
  let tickets = 0
  bob.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/realtime/token') tickets += 1
  })
  await twoPlayerBattle(alice, bob)
  await takeTheTurn(alice)
  await expect(panel(bob, 'Death Guard').locator('[data-stat="cp"]')).toHaveText('1')

  const dropped = [...live]
  expect(dropped.length).toBeGreaterThan(0)
  const issued = tickets
  for (const [route, server] of dropped) {
    live.delete(route)
    await server.close()
    await route.close({ code: 1011, reason: 'test drop' })
  }
  await expect.poll(() => live.size).toBe(dropped.length)
  expect(tickets).toBe(issued)

  await panel(alice, 'Necrons').getByRole('button', { name: '+1 CP' }).click()
  await expect(panel(bob, 'Necrons').locator('[data-stat="cp"]')).toHaveText('2')
})

function panel(page: Page, army: string) {
  return page.locator('[data-panel="player"]').filter({ hasText: army })
}
