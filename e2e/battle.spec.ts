import type { Route } from '@playwright/test'
import { expect, test } from './test'
import {
  advance,
  retryUntilVisible,
  advanceButton,
  confirmScoring,
  attachRoster,
  createBattle,
  seededRoster,
  desktopContext,
  setupBattle,
  selectOrdinaryMissions,
  signUp,
  startBattle,
  takeTheTurn,
  uniqueName,
  expectNoPageOverflow,
  addUnit,
  practiceBattle,
  PHONE,
  uploadAvatar,
  playerPanel,
  rosteredPlayers,
  sideCard,
} from './account'
import { battleCommands, battleLog, lastPathSegment } from './storage'
import { expectNoHorizontalOverflow } from './builder.harness'
import { screenshot } from './screenshots'

test('Cleanse and Centre Ground prompt for scoring on the first turn', async ({ page }) => {
  await signUp(page, uniqueName('Standard secondaries'))
  const roster = await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Standard scoring roster' })
  await practiceBattle(page, roster)
  await startBattle(page, undefined, true, ['Cleanse', 'Centre Ground'])

  await playerPanel(page, 0).getByRole('button', { name: 'Read Cleanse', exact: true }).click()
  const card = page.getByRole('dialog', { name: 'Cleanse', exact: true })
  // A summary is loaded after the card opens, so its words are checked for being there rather than for what they say.
  const action = card.getByRole('listitem').filter({ hasText: /^Action/ })
  await expect(action.locator('[data-rule-summary]').first()).toHaveText(/\S/)
  await expect(card.locator('[data-rule-summary]').nth(1)).toHaveText(/\S/)
  await screenshot(page, 'battle-mission-action.png')
  await card.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(card).toBeHidden()

  // Showing every stratagem includes the ones for the other turn, refused.
  const waiting = playerPanel(page, 1)
  const insaneBravery = waiting.getByRole('button', { name: 'Use Insane Bravery' })
  await expect(insaneBravery).toHaveCount(0)
  await waiting.getByRole('button', { name: /not playable now$/ }).click()
  await expect(insaneBravery).toBeDisabled()

  const ongoing = playerPanel(page, 0)
  await expect(ongoing.locator('[data-secondary]')).toHaveCount(2)
  await expect(ongoing.locator('[data-secondary] [aria-label="Victory points by battle round"]')).toHaveCount(0)
  // The split is at 36rem, which follows the reader's text size.
  const splitWidth = 36 * (await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize)))
  for (const width of [820, 900, 1100, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await expect
      .poll(async () => {
        // The container query reads the box around the missions' grid.
        const panel = await ongoing.locator('[data-missions]').locator('xpath=../..').boundingBox()
        const missions = await ongoing.locator('[data-missions]').boundingBox()
        const stratagems = await ongoing.locator('[data-stratagems]').boundingBox()
        if (!panel || !missions || !stratagems) return false
        // Side by side only once that box is wide enough; narrower, the stratagem names would overlap their buttons.
        return panel.width >= splitWidth
          ? stratagems.x > missions.x + missions.width && Math.abs(stratagems.y - missions.y) < 1
          : stratagems.y > missions.y + missions.height
      })
      .toBe(true)
    await expectNoPageOverflow(page)
  }
  await page.setViewportSize(PHONE)
  await expectNoPageOverflow(page)
  await page.setViewportSize({ width: 1440, height: 900 })

  for (let step = 0; step < 5; step += 1) await advance(page)
  // Commands go out one at a time, so the service's answer to the request to pass means the phases before it are logged.
  const passRequested = page.waitForResponse(
    (response) => response.request().method() === 'POST' && Boolean(response.request().postData()?.includes('request-advance')),
  )
  await page.getByRole('button', { name: 'Pass the turn' }).click()
  const scoring = page.getByRole('dialog', { name: /^Scoring end of turn points/ })
  await expect(scoring.getByRole('button', { name: 'Cleanse plus 2', exact: true })).toBeVisible()
  await expect(scoring.getByRole('button', { name: 'Centre Ground plus 3', exact: true })).toBeVisible()
  // The dialog shows ahead of the service's answer, and a reload would drop a command still in flight.
  await passRequested
  await page.reload()
  await scoring.getByRole('button', { name: 'Cleanse plus 2', exact: true }).click()
  await scoring.getByRole('button', { name: 'Centre Ground plus 3', exact: true }).click()
  const confirm = scoring.locator('[data-slot="dialog-footer"]').getByRole('button').last()
  const unanswered = scoring.locator('section[data-due]:not([data-answered])')
  await expect(unanswered).toHaveCount(1)
  await expect(confirm).toHaveText('Nothing else scored')
  await page.setViewportSize(PHONE)
  const footer = scoring.locator('[data-slot="dialog-footer"]')
  const totalBox = (await footer.locator('output').boundingBox())!
  expect(totalBox.x + totalBox.width).toBeLessThanOrEqual(
    (await footer.getByRole('button', { name: 'Back', exact: true }).boundingBox())!.x,
  )
  await page.setViewportSize({ width: 1440, height: 900 })
  await unanswered.getByRole('button', { name: / scored nothing$/ }).click()
  await expect(confirm).toHaveText('Pass the turn')
  await expect(confirm).toBeEnabled()
  await expect(scoring.locator('[data-slot="dialog-footer"] output')).toHaveAccessibleName('Scoring 5 VP')
  await page.setViewportSize(PHONE)
  await expect(scoring).toBeVisible()
  await page.setViewportSize({ width: 360, height: 644 })
  await expect
    .poll(async () => {
      const dialogBox = (await scoring.boundingBox())!
      return Math.round(dialogBox.y + dialogBox.height)
    })
    .toBe(644)
  const body = scoring.locator('[data-slot="dialog-body"]')
  await expect.poll(async () => (await body.boundingBox())!.height / (await scoring.boundingBox())!.height).toBeGreaterThan(0.5)
  await body.hover()
  await page.mouse.wheel(0, 2000)
  await expect.poll(() => body.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
  await expect(footer.getByRole('button', { name: 'Undo latest action' })).toBeInViewport()
  await expect(footer.getByRole('button', { name: 'Back', exact: true })).toBeInViewport()
  await expect(footer.getByRole('button').last()).toBeInViewport()
  const footerBox = (await footer.boundingBox())!
  expect(footerBox.y + footerBox.height).toBeLessThanOrEqual(645)
  await expectNoPageOverflow(page)
  await page.mouse.wheel(0, -2000)
  await expect.poll(() => body.evaluate((element) => element.scrollTop)).toBe(0)
  await screenshot(page, 'scoring-mobile.png')
  await page.setViewportSize(PHONE)
  await scoring.getByRole('button', { name: 'Cleanse plus 2', exact: true }).scrollIntoViewIfNeeded()
  await confirmScoring(scoring, 'Pass the turn')
  await expect(page.getByRole('heading', { name: 'command phase' })).toBeVisible()
  await page
    .getByRole('dialog', { name: /secondary missions$/ })
    .getByRole('button', { name: 'Undo latest action' })
    .click()
  await expect(page.getByRole('heading', { name: 'end phase' })).toBeVisible()
  await page.getByRole('button', { name: 'Pass the turn', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'command phase' })).toBeVisible()
  // The new phase shows ahead of the service's answer too, so reload once the page would let a player leave without asking.
  await expect.poll(() => page.evaluate(() => window.dispatchEvent(new Event('beforeunload', { cancelable: true })))).toBe(true)
  await page.reload()
  await expect(playerPanel(page, 0).locator('[data-stat="secondary"]')).toHaveText('5')
  await page
    .getByRole('dialog', { name: /secondary missions$/ })
    .getByRole('button', { name: 'Minimize dialog' })
    .click()
  const side = playerPanel(page, 0)
  await side.getByRole('button', { name: 'Show 2 resolved missions', exact: true }).click()
  const cleanse = side.locator('[data-secondary]').filter({ has: page.getByRole('button', { name: 'Read Cleanse', exact: true }) })
  const centre = side.locator('[data-secondary]').filter({ has: page.getByRole('button', { name: 'Read Centre Ground', exact: true }) })
  await expect(cleanse.getByRole('listitem', { name: 'Round 1: 2 VP', exact: true })).toBeVisible()
  await expect(centre.getByRole('listitem', { name: 'Round 1: 3 VP', exact: true })).toHaveText('R1')
  await expect(cleanse.getByRole('listitem', { name: 'Round 2: not played', exact: true })).toHaveCount(0)
  await expect(side.locator('[data-missions] .chip:not([data-disposition])')).toHaveCount(0)
  await expect(side.locator('[data-missions]').getByText(/^(tactical|fixed)$/i)).toHaveCount(0)
  await page.setViewportSize({ width: 1440, height: 900 })
  await expectNoPageOverflow(page)
  await side.getByRole('button', { name: 'Remaining deck · 16' }).click()
  const remaining = page.getByRole('dialog', { name: 'Remaining secondary missions', exact: true })
  await expect(remaining.getByRole('button', { name: 'Read Cleanse', exact: true })).toHaveCount(0)
  await remaining.getByRole('button', { name: 'Read Beacon', exact: true }).click()
  const beacon = page.getByRole('dialog', { name: 'Beacon', exact: true })
  await expect(beacon).toBeVisible()
  await beacon.getByRole('button', { name: 'Close', exact: true }).click()
  await remaining.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(remaining).toBeHidden()
})

test('a double tap on the turn control ends one phase', async ({ page }) => {
  await signUp(page, uniqueName('Double tap'))
  const roster = await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Double tap roster' })
  await practiceBattle(page, roster)
  await startBattle(page)
  // With the rules on the device, the next phase shows before the service answers and puts its button under the same finger.
  await expect.poll(() => page.evaluate(() => window.PraetoriumReferenceCache?.version), { timeout: 60_000 }).toBe(2)
  const heading = page.locator('[data-scoreboard] h1')
  await expect(heading).toContainText('command phase')
  // Taking the turn holds the controls for the double-tap window too.
  await expect(advanceButton(page)).toBeEnabled()
  const box = (await advanceButton(page).boundingBox())!
  const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  // Before the first tap's result shows; timed in the page, since two driver round trips on a loaded CI runner can outlast the double-tap window.
  await page.evaluate(
    ({ x, y }) =>
      new Promise<void>((resolve) => {
        const tapAt = () => (document.elementFromPoint(x, y) as HTMLElement).click()
        tapAt()
        window.setTimeout(() => {
          tapAt()
          resolve()
        }, 30)
      }),
    point,
  )
  await expect(advanceButton(page)).toBeEnabled()
  await expect(heading).toContainText('movement phase')
  // Tap at the same spot as soon as the next phase renders. A driver round trip can outlast the guard.
  await heading.evaluate(
    (element, { x, y }) =>
      new Promise<void>((resolve, reject) => {
        const tapAt = () => (document.elementFromPoint(x, y) as HTMLElement | null)?.click()
        const observer = new MutationObserver(() => {
          if (!element.textContent?.includes('shooting phase')) return
          observer.disconnect()
          window.clearTimeout(deadline)
          const next = [...document.querySelectorAll('[data-turn-control] button')].find(
            (button) => button.textContent?.trim() === 'End the shooting phase',
          )
          const nextBox = next?.getBoundingClientRect()
          if (!nextBox || x < nextBox.left || x > nextBox.right || y < nextBox.top || y > nextBox.bottom) {
            reject(new Error('The next phase control is not under the same point'))
            return
          }
          // A disabled control can let the tap hit the element behind it.
          tapAt()
          resolve()
        })
        const deadline = window.setTimeout(() => {
          observer.disconnect()
          reject(new Error('The shooting phase did not render'))
        }, 15_000)
        observer.observe(element, { childList: true, characterData: true, subtree: true })
        tapAt()
      }),
    point,
  )
  await expect(advanceButton(page)).toBeEnabled()
  await expect(heading).toContainText('shooting phase')
  await page.reload()
  await expect(heading).toContainText('shooting phase')
})

test('a battle prompt on a phone covers the application tabs until it is minimized', async ({ page }) => {
  await signUp(page, uniqueName('Native controls'))
  const roster = await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Native battle roster' })
  await practiceBattle(page, roster)
  await startBattle(page)

  // On its side, a phone still has room for the battle between the bars. Playwright's own scrolling stops under one of them.
  await page.setViewportSize({ width: PHONE.height, height: PHONE.width })
  const units = page.getByRole('button', { name: 'Units: Native battle roster' })
  await units.evaluate((button) => {
    const edge = (selector: string, side: 'top' | 'bottom') => document.querySelector(selector)!.getBoundingClientRect()[side]
    const box = button.getBoundingClientRect()
    const gap = (edge('[data-mobile-app-header]', 'bottom') + edge('[data-turn-control]', 'top')) / 2
    window.scrollBy({ top: box.top + box.height / 2 - gap, behavior: 'instant' })
  })
  await units.click({ timeout: 5_000 })
  const sidewaysArmy = page.locator('[data-army-roster]')
  await expect(sidewaysArmy).toBeVisible()
  await sidewaysArmy.getByRole('button', { name: 'Close' }).click()
  await expect(sidewaysArmy).toBeHidden()

  await page.setViewportSize(PHONE)
  await page.evaluate(() => {
    document.documentElement.dataset.nativeApp = 'true'
  })

  const turnControl = page.locator('[data-turn-control]')
  const applicationTabs = page.getByRole('navigation', { name: 'Application sections' })
  await expect(turnControl).toBeVisible()
  await expect(applicationTabs).toBeVisible()
  const controlBox = await turnControl.boundingBox()
  const tabsBox = await applicationTabs.boundingBox()
  expect(controlBox && tabsBox).toBeTruthy()
  expect(controlBox!.y + controlBox!.height).toBeLessThanOrEqual(tabsBox!.y)

  const battleUrl = page.url()
  for (let step = 0; step < 5; step += 1) await advance(page)
  await page.getByRole('button', { name: 'Pass the turn' }).click()
  const scoring = page.getByRole('dialog', { name: /^Scoring end of turn points/ })
  await expect(scoring).toBeVisible()
  await expect
    .poll(async () => {
      const box = await scoring.boundingBox()
      return box && Math.round(box.y + box.height)
    })
    .toBe(PHONE.height)

  const cpGain = page
    .locator('[data-panel="player"] button')
    .filter({ hasText: /\+1 CP|CP gain used/ })
    .first()
  const cpGainBefore = await cpGain.boundingBox()
  expect(cpGainBefore).toBeTruthy()
  await scoring.getByRole('button', { name: 'Minimize dialog' }).click()
  await expect(scoring).toBeHidden()
  await expect(page.locator('[data-minimized-battle-prompt]')).toContainText('Finish this prompt to continue')
  await expect(cpGain).toBeDisabled()
  const cpGainAfter = await cpGain.boundingBox()
  expect(cpGainAfter).toBeTruthy()
  expect(cpGainAfter!.x).toBe(cpGainBefore!.x)
  expect(cpGainAfter!.y).toBe(cpGainBefore!.y)
  const stickyHeader = page.locator('[data-battle-sticky-header]')
  const sidePanel = page.locator('[data-panel="player"]').first()
  const tabs = stickyHeader.getByRole('tablist')
  const headerBox = await stickyHeader.boundingBox()
  const panelBox = await sidePanel.boundingBox()
  expect(headerBox && panelBox).toBeTruthy()
  expect(panelBox!.y - (headerBox!.y + headerBox!.height)).toBeLessThan(24)
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  await expect.poll(async () => (await tabs.boundingBox())?.y).toBeGreaterThanOrEqual(0)
  await expect(advanceButton(page)).toBeDisabled()

  await units.click()
  const army = page.locator('[data-army-roster]')
  await expect(army).toBeVisible()
  await army.getByRole('button', { name: 'Close' }).click()
  await expect(army).toBeHidden()
  await expect(page.locator('[data-minimized-battle-prompt]')).toHaveCount(1)
  await page.getByRole('button', { name: 'Return to prompt' }).click()
  await expect(scoring).toBeVisible()

  await scoring.getByRole('button', { name: 'Minimize dialog' }).click()
  await applicationTabs.getByRole('link', { name: 'Rosters' }).click()
  await expect(page).toHaveURL(/\/rosters/)
  await applicationTabs.getByRole('link', { name: 'Battles' }).click()
  await expect(page).toHaveURL(battleUrl)
  // Coming back can find the battle as it was left, still minimized, or opened anew.
  await expect(scoring.or(page.getByRole('button', { name: 'Return to prompt' })).first()).toBeVisible()
})

test('a tactical hand pays out when the card says', async ({ browser }) => {
  const alice = await (await browser.newContext(desktopContext)).newPage()
  const bob = await (await browser.newContext(desktopContext)).newPage()
  const aliceName = uniqueName('Alice')
  const bobName = uniqueName('Bob')

  await signUp(bob, bobName)
  const bobRoster = await seededRoster(bob, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Necrons' })
  await signUp(alice, aliceName)
  await uploadAvatar(alice)
  const aliceRoster = await seededRoster(alice, { faction: 'Death Guard', detachment: 'Shamblerot Vectorium', name: 'Death Guard' })
  await addUnit(alice, 'Lord of Virulence')
  await setupBattle(alice, bob, { hostRoster: aliceRoster, guestRoster: bobRoster })

  const hand = alice.locator('[data-panel="player"]').filter({ hasText: 'Death Guard' }).locator('[data-secondary]')
  await expect(hand).toHaveCount(2)
  // The same two cards on the other device: a hand is public once it is drawn.
  const drawn = await hand.evaluateAll((cards) => cards.map((card) => card.getAttribute('data-secondary')))
  for (const key of drawn) await expect(bob.locator(`[data-secondary="${key}"]`)).toBeVisible()

  const spectator = await (await browser.newContext(desktopContext)).newPage()
  await spectator.goto(alice.url())
  const spectatorMission = spectator
    .locator('[data-secondary]')
    .getByRole('button', { name: /^Read / })
    .first()
  await expect(spectatorMission).toBeVisible()
  const missionName = (await spectatorMission.getAttribute('aria-label'))?.replace(/^Read /, '')
  await retryUntilVisible(spectator.getByRole('dialog', { name: missionName }), () => spectatorMission.click())
  await expect(spectator.getByText('Spectators can follow the score, armies, and event log without changing the battle.')).toHaveCount(0)

  // The side panel is the way out of a battle to whoever is playing it and to what
  // they brought. It is written there once: with both panels on screen at this width
  // the scoreboard is left to the score.
  const scoreboard = alice.getByRole('region', { name: 'Battle scoreboard' })
  const ownPanel = alice.locator('[data-panel="player"]').filter({ hasText: 'Death Guard' })
  const playerLink = ownPanel.getByRole('link', { name: aliceName })
  await expect(playerLink).toHaveAttribute('href', /^\/users\/[^/?]+$/)
  await expect(playerLink.locator('img')).toHaveAttribute('src', /\/avatars\/[0-9a-f]+\.jpg$/)
  await playerLink.hover()
  await expect(playerLink).toHaveCSS('text-decoration-line', 'none')
  await expect(playerLink.getByText(aliceName, { exact: true })).toHaveCSS('text-decoration-line', 'underline')
  const decorations = playerLink.locator('[aria-hidden="true"]')
  await expect(decorations).toHaveCount(1)
  for (const decoration of await decorations.all()) await expect(decoration).toHaveCSS('text-decoration-line', 'none')
  await expect(scoreboard.getByRole('link', { name: aliceRoster, exact: true })).toHaveCount(0)
  await expect(scoreboard.getByRole('link', { name: aliceName })).toBeHidden()
  await expect(ownPanel.getByRole('link', { name: aliceRoster, exact: true })).toHaveCount(0)
  await expect(ownPanel.getByRole('button', { name: `Units: ${aliceRoster}`, exact: true })).toHaveText('Units')
  const faction = ownPanel.getByRole('link', { name: 'Death Guard faction' })
  await expect(faction).toHaveAttribute('href', '/factions/death-guard')
  await expect(faction.locator('[data-faction-mark="death-guard"]')).toBeVisible()
  const detachment = ownPanel.getByRole('link', { name: 'Shamblerot Vectorium' })
  await expect(detachment).toHaveAttribute('href', '/factions/death-guard/detachments/shamblerot-vectorium')
  const factionColour = await faction.evaluate((link) => getComputedStyle(link).color)
  await expect(detachment).toHaveCSS('color', factionColour)
  const opponentPanel = bob.locator('[data-panel="player"]').filter({ hasText: 'Death Guard' })
  await expect(ownPanel.locator('[data-stat="cp"]')).toHaveText('1')
  const opponentUse = opponentPanel.locator('button[aria-label^="Use "]:not([disabled])').first()
  await expect(opponentUse).toBeVisible()
  const stratagem = (await opponentUse.getAttribute('aria-label'))?.replace(/^Use (.+) for \d+ CP$/, '$1') ?? ''
  await opponentUse.click()
  await expect(opponentPanel.locator('[data-stat="cp"]')).toHaveText('0')
  await expect(ownPanel.locator('[data-stat="cp"]')).toHaveText('0')
  await opponentPanel.getByRole('button', { name: `About ${stratagem}` }).click()
  await expect(bob.getByRole('dialog', { name: stratagem })).toContainText('used 1x this battle')
  await bob.keyboard.press('Escape')
  await expect(alice.getByText(`${bobName} uses ${aliceName}’s ${stratagem} for 1 CP`)).toBeVisible()
  await alice
    .locator('[data-battle-report-scroll]')
    .getByRole('button', { name: `About ${stratagem}` })
    .click()
  await expect(alice.getByRole('dialog', { name: stratagem })).toContainText('used 1x this battle')
  await alice.keyboard.press('Escape')
  await spectator.keyboard.press('Escape')
  await spectator
    .locator('[data-battle-report-scroll]')
    .getByRole('button', { name: `About ${stratagem}` })
    .click()
  await expect(spectator.getByRole('dialog', { name: stratagem }).locator('[data-rule-summary]')).toBeVisible()
  await spectator.keyboard.press('Escape')

  // Nothing is scoreable mid-turn, and a mission cannot be completed early either:
  // both arrive with the moment the card names.
  await expect(alice.getByRole('button', { name: /plus \d/ })).toHaveCount(0)
  await expect(alice.getByRole('button', { name: 'Achieve' })).toHaveCount(0)
  for (const phase of ['command', 'movement', 'shooting', 'charge', 'fight']) {
    await advance(alice)
    await expect(alice.getByRole('heading', { name: new RegExp(`${phase} phase`) })).toHaveCount(0)
  }

  // Passing the turn is the moment an end-of-turn card pays, so that is when it is offered.
  await alice.getByRole('button', { name: 'Pass the turn' }).click()
  const scoring = alice.getByRole('dialog', { name: /^Scoring end of turn points/ })
  const bobScoring = bob.getByRole('dialog', { name: /^Scoring end of turn points/ })
  await expect(scoring).toBeVisible()
  await expect(bobScoring).toBeVisible()
  await expect(scoring.getByRole('button', { name: 'Undo latest action' })).toBeEnabled()
  await scoring.getByRole('button', { name: 'Minimize dialog' }).click()
  await expect(scoring).toBeHidden()
  await expect(alice.locator('[data-scoreboard]')).toBeVisible()
  await expect(alice.locator('[data-turn-control]').getByRole('button', { name: 'Undo latest action' })).toBeDisabled()
  await expect(alice.locator('[data-turn-control] button').last()).toBeDisabled()
  await expect(alice.getByRole('button', { name: 'Battle options' })).toBeDisabled()
  await expect(ownPanel.getByRole('button', { name: /\+1 CP|Additional CP already gained this round/ })).toBeDisabled()
  await expect(alice.getByText('Finish the open prompt to continue.')).toBeVisible()
  await expect(ownPanel.locator('[data-stat="cp"]')).toHaveText('0')
  await ownPanel
    .getByRole('button', { name: /^Units: / })
    .first()
    .click()
  await expect(alice.locator('[data-army-roster] button[aria-label^="Mark "]').first()).toBeDisabled()
  await alice.keyboard.press('Escape')
  const readMission = ownPanel.getByRole('button', { name: /^Read / }).first()
  const inspectedMissionName = (await readMission.getAttribute('aria-label'))?.replace(/^Read /, '') ?? ''
  await readMission.click()
  const missionDetails = alice.getByRole('dialog', { name: inspectedMissionName })
  await expect(missionDetails).toBeVisible()
  await missionDetails.getByRole('button', { name: 'Minimize dialog' }).click()
  await expect(alice.locator('[data-minimized-battle-prompt]')).toHaveCount(2)
  await expect(alice.locator('[data-turn-control]').getByRole('button', { name: 'Undo latest action' })).toBeDisabled()
  await alice.getByRole('button', { name: 'Return to mission' }).click()
  await expect(missionDetails).toBeVisible()
  await alice.keyboard.press('Escape')
  await expect(alice.locator('[data-minimized-battle-prompt]')).toBeVisible()
  await alice.getByRole('button', { name: 'Return to prompt' }).click()
  await expect(scoring).toBeVisible()
  // Whichever cards the matchup dealt, a flat payout is a yes or no rather than
  // something that can be pressed twice for double the points.
  const answer = scoring.getByRole('button', { name: /plus \d+$/ }).first()
  const scored = Number((await answer.innerText()).replace(/[^0-9]/g, ''))
  await answer.click()
  await expect(scoring.locator('[data-slot="dialog-footer"] output')).toHaveAccessibleName(`Scoring ${scored} VP`)
  await scoring.getByRole('button', { name: 'Minimize dialog' }).click()
  await alice.getByRole('button', { name: 'Return to prompt' }).click()
  await expect(scoring.locator('[data-slot="dialog-footer"] output')).toHaveAccessibleName(`Scoring ${scored} VP`)
  await answer.click()
  await expect(scoring.locator('[data-slot="dialog-footer"] output')).toHaveAccessibleName('Scoring 0 VP')
  await answer.click()
  await scoring.getByRole('button', { name: 'Undo latest action' }).click()
  await expect(scoring).toBeHidden()
  await advance(alice)
  await alice.getByRole('button', { name: 'Pass the turn' }).click()
  // Undoing back past the prompt drops what was pressed on it.
  await expect(scoring.locator('[data-slot="dialog-footer"] output')).toHaveAccessibleName('Scoring 0 VP')
  await answer.click()
  await expect(scoring.locator('[data-slot="dialog-footer"] output')).toHaveAccessibleName(`Scoring ${scored} VP`)

  // Hold Bob's first submission so Alice deterministically wins this race.
  await expect.poll(() => bob.evaluate(() => window.PraetoriumReferenceCache?.version)).toBe(2)
  const answerName = await answer.getAttribute('aria-label')
  await bobScoring.getByRole('button', { name: answerName ?? '', exact: true }).click()
  const { promise: held, resolve: releaseBob } = Promise.withResolvers<void>()
  const { promise: submitted, resolve: sawBobSubmit } = Promise.withResolvers<void>()
  let holding = true
  await bob.route('**/*', async (route) => {
    if (holding && route.request().method() === 'POST') {
      holding = false
      sawBobSubmit()
      await held
    }
    await route.continue()
  })
  const bobConfirmation = confirmScoring(bobScoring, 'Pass the turn')
  await submitted
  try {
    await confirmScoring(scoring, 'Pass the turn')
    const discard = alice.getByRole('dialog', { name: 'Discard tactical secondaries?' })
    const bobDiscard = bob.getByRole('dialog', { name: 'Discard tactical secondaries?' })
    await expect(discard).toBeVisible()
    await expect(bobDiscard).toBeVisible()
    const discardedCard = await discard.locator('button[aria-pressed]').first().innerText()
    await discard.getByRole('button', { name: discardedCard, exact: true }).click()
    await discard.getByRole('button', { name: 'Discard 1 and gain 1 CP' }).click()
    const nextHand = alice.getByRole('dialog', { name: `${bobName}’s secondary missions` })
    await expect(nextHand).toBeVisible()
    await expect(alice.getByText(/discards .+ and gains 1 CP/)).toBeVisible()
    await nextHand.getByRole('button', { name: 'Select missions' }).click()
    const chosenMission = nextHand.locator('button[aria-label^="Select "]').first()
    const chosenMissionName = (await chosenMission.getAttribute('aria-label'))?.replace(/^Select /, '') ?? ''
    await chosenMission.click()

    await nextHand.getByRole('button', { name: 'Undo latest action' }).click()
    // The round's CP is already gained, so the rest of the hand isn't offered for discard again.
    await expect(alice.getByRole('button', { name: 'Pass the turn' })).toBeVisible()
    await expect(discard).toBeHidden()
    const turnUndo = alice.locator('[data-turn-control]').getByRole('button', { name: 'Undo latest action' })
    await turnUndo.click()
    await expect(discard).toBeVisible()
    await alice.setViewportSize(PHONE)
    await expectNoPageOverflow(alice)
    await expectNoHorizontalOverflow(discard.locator('[data-slot="dialog-body"]'))
    await discard.getByRole('button', { name: 'Minimize dialog' }).click()
    await expect(discard).toBeHidden()
    await expect(turnUndo).toBeDisabled()
    await alice.getByRole('button', { name: 'Return to prompt' }).click()
    await expect(discard.getByRole('button', { name: discardedCard, exact: true })).toBeVisible()
    await expect(discard.getByRole('button', { name: discardedCard, exact: true })).toHaveAttribute('aria-pressed', 'true')
    await discard.getByRole('button', { name: 'Discard 1 and gain 1 CP' }).click()
    await expect(nextHand).toBeVisible()
    await expect(nextHand.getByRole('button', { name: `Remove ${chosenMissionName}`, exact: true })).toBeVisible()
    await nextHand.getByRole('button', { name: 'Cancel selection' }).click()
    await alice.setViewportSize(desktopContext.viewport)
  } finally {
    releaseBob()
  }
  await bobConfirmation
  await bob.unroute('**/*')
  await expect(bob.getByRole('dialog', { name: 'Your secondary missions' })).toBeVisible()
  await expect(bob.getByText('Review saved changes', { exact: true })).toHaveCount(0)
  await expect(alice.getByRole('dialog', { name: `${bobName}’s secondary missions` })).toBeVisible()
  await expect(
    alice.getByRole('dialog', { name: `${bobName}’s secondary missions` }).getByRole('button', { name: 'Undo latest action' }),
  ).toBeEnabled()
  await takeTheTurn(alice)
  await expect(bob.getByRole('dialog', { name: 'Your secondary missions' })).toBeHidden()
  const bobSecondaryCards = bob
    .locator('[data-panel="player"]')
    .filter({ hasText: 'Necrons' })
    .locator('[data-secondary]')
    .getByRole('button', { name: /^Read / })
  await expect(bobSecondaryCards).toHaveCount(2)
  const selectedForBob = await bobSecondaryCards.allTextContents()
  await expect(alice.getByText(`${aliceName} selects ${selectedForBob.join(' and ')} for ${bobName}`, { exact: true })).toBeVisible()
  await expect(alice.getByText(`${aliceName} reviews the drawn missions for ${bobName}`, { exact: true })).toBeVisible()
  await expect(alice.getByText(new RegExp(`${bobName} marks `))).toHaveCount(0)
  // Both armies arrive battle ready, so every score carries the bonus the battle paid at the start.
  await expect(alice.locator('[data-side-score="0"] [data-stat="vp"]')).toHaveText(String(scored + 10))
  await expect(ownPanel.locator('[data-stat="cp"]')).toHaveText('2')
  // Nothing is ticked to finish a card: no control for it exists.
  await expect(alice.getByText('take it out of the hand')).toHaveCount(0)
  await expect(bob.locator('[data-side-score="0"] [data-stat="vp"]')).toHaveText(String(scored + 10))

  await expect(alice.getByText(/The battlefield is /)).toBeVisible()
  await alice.setViewportSize({ width: 1100, height: 900 })
  const stackedStratagemPosition = await ownPanel.locator('button[aria-label^="About "]').first().boundingBox()
  const stackedPrimaryPosition = await ownPanel.locator('[data-stat="primary"]').boundingBox()
  expect(stackedStratagemPosition && stackedPrimaryPosition).toBeTruthy()
  expect(stackedStratagemPosition!.y).toBeGreaterThan(stackedPrimaryPosition!.y)
  // The same panel on a phone, reached the same way. Only one panel is on screen at
  // a time there, so the scoreboard names the players again.
  await alice.setViewportSize(PHONE)
  await expect(faction).toBeVisible()
  await expect(detachment).toBeVisible()
  await expect(ownPanel.getByRole('button', { name: `Units: ${aliceRoster}`, exact: true })).toBeVisible()
  await expect(scoreboard.getByRole('link', { name: aliceName })).toBeVisible()
  const stratagemPosition = await ownPanel.locator('button[aria-label^="About "]').first().boundingBox()
  const primaryPosition = await ownPanel.locator('[data-stat="primary"]').boundingBox()
  expect(stratagemPosition && primaryPosition).toBeTruthy()
  expect(stratagemPosition!.y).toBeGreaterThan(primaryPosition!.y)
  const shownSecondaries = await ownPanel.locator('[data-secondary]').count()
  const resolvedToggle = ownPanel.getByRole('button', { name: /Show \d+ resolved missions?/ })
  const resolvedCount = Number((await resolvedToggle.innerText()).match(/\d+/)?.[0])
  await resolvedToggle.click()
  await expect(ownPanel.getByRole('button', { name: 'Hide resolved missions' })).toBeVisible()
  await expect(ownPanel.locator('[data-secondary]')).toHaveCount(shownSecondaries + resolvedCount)
  await playerLink.click()
  await expect(alice).toHaveURL(/\/users\/[^/?]+$/)
  await expect(alice.getByRole('heading', { name: aliceName })).toBeVisible()
})

test('paired secondary missions may be kept or put back as they are drawn', async ({ browser }) => {
  const alice = await (await browser.newContext(desktopContext)).newPage()
  const bob = await (await browser.newContext(desktopContext)).newPage()
  const { bobName, aliceRoster, bobRoster } = await rosteredPlayers(alice, bob)
  await createBattle(alice, { opponent: bob })
  await attachRoster(alice, aliceRoster)
  await attachRoster(bob, bobRoster)
  // The battlefield follows from both dispositions, so the host has to have seen both armies.
  await expect(sideCard(alice, 1).getByRole('button', { name: /Open$/ })).toContainText(bobRoster)
  // Bob takes the first turn, so his is the hand dealt as the battle opens.
  await startBattle(alice, bobName, false)

  const prompt = bob.getByRole('dialog', { name: 'Your secondary missions' })
  await expect(prompt).toBeVisible()
  await expect(alice.getByRole('dialog', { name: `${bobName}’s secondary missions` })).toBeVisible()
  await prompt.getByRole('button', { name: 'Select missions' }).click()
  await prompt.getByRole('button', { name: 'Select Cleanse', exact: true }).click()
  await prompt.getByRole('button', { name: 'Minimize dialog' }).click()
  await expect(bob.locator('[data-turn-control]').getByRole('button', { name: 'Undo latest action' })).toBeDisabled()
  await bob.getByRole('button', { name: 'Return to prompt' }).click()
  await expect(prompt.getByRole('button', { name: 'Remove Cleanse', exact: true })).toBeVisible()
  await prompt.getByRole('button', { name: 'Select Plunder', exact: true }).click()
  await prompt.getByRole('button', { name: 'Add selected missions' }).click()
  await expect(prompt.locator('[data-drawn]')).toHaveCount(2)
  await prompt.getByRole('button', { name: 'Minimize dialog' }).click()
  await expect(prompt).toBeHidden()
  await expect(bob.locator('[data-scoreboard]')).toBeVisible()
  await bob.getByRole('button', { name: 'Return to prompt' }).click()
  await expect(prompt.locator('[data-drawn]')).toHaveCount(2)
  await expect(prompt.getByText('You can put this back while its paired mission is active.')).toHaveCount(2)
  await expect(prompt.getByRole('button', { name: 'Take the turn' })).toBeEnabled()
  const firstCard = prompt.locator('[data-drawn]').first()
  const readCard = firstCard.getByRole('button', { name: /^Read / })
  const cardName = (await readCard.getAttribute('aria-label'))?.replace(/^Read /, '') ?? ''
  await readCard.click()
  const reference = bob.getByRole('dialog', { name: cardName })
  await expect(reference).toBeVisible()
  await bob.mouse.click(8, 400)
  await expect(reference).toBeHidden()
  await expect(prompt).toBeVisible()
  // A card that may go back says why, and putting it back deals another.
  const returnable = prompt.getByRole('button', { name: 'Put back and draw another' })
  const returned = await returnable
    .first()
    .isVisible()
    .catch(() => false)
  if (returned) {
    const before = await prompt.locator('[data-drawn]').evaluateAll((cards) => cards.map((card) => card.getAttribute('data-drawn')))
    await returnable.first().click()
    await prompt.getByRole('button', { name: 'Draw at random' }).click()
    await expect
      .poll(() => prompt.locator('[data-drawn]').evaluateAll((c) => c.map((d) => d.getAttribute('data-drawn'))))
      .not.toEqual(before)
  }
  const undoDraw = prompt.getByRole('button', { name: 'Undo latest action' })
  const confirmation = bob.getByRole('alertdialog', { name: 'Undo mission draw?' })
  await undoDraw.click()
  await expect(confirmation).toBeVisible()
  await confirmation.getByRole('button', { name: 'Keep missions' }).click()
  await expect(confirmation).toBeHidden()
  await expect(prompt.locator('[data-drawn]')).toHaveCount(2)

  const confirmUndo = async () => {
    await undoDraw.click()
    await expect(confirmation).toBeVisible()
    await confirmation.getByRole('button', { name: 'Undo draw' }).click()
  }
  await bob.setViewportSize(PHONE)
  await confirmUndo()
  await expect(prompt.locator('[data-drawn]')).toHaveCount(returned ? 1 : 0)
  await expect(prompt.getByRole('button', { name: 'Select missions' })).toBeVisible()
  if (returned) {
    await undoDraw.click()
    await expect(prompt.locator('[data-drawn]')).toHaveCount(2)
    await confirmUndo()
  }
  await expect(prompt.locator('[data-drawn]')).toHaveCount(0)
  await prompt.getByRole('button', { name: 'Select missions' }).click()
  await selectOrdinaryMissions(prompt)
  await prompt.getByRole('button', { name: 'Add selected missions' }).click()
  await expect(prompt.locator('[data-drawn]')).toHaveCount(2)
  // The hand is not something to dismiss: it is the one chance to see what was dealt.
  await bob.mouse.click(8, 400)
  await expect(prompt).toBeVisible()
  await expect(prompt.getByRole('button', { name: 'Close' })).toHaveCount(0)
  await bob.keyboard.press('Escape')
  await bob.getByRole('button', { name: 'Return to prompt' }).click()
  await expect(prompt.locator('[data-drawn]')).toHaveCount(2)

  await takeTheTurn(bob)
  await expect(prompt).toBeHidden()
  await bob.getByRole('button', { name: 'Undo latest action' }).click()
  await expect(confirmation).toBeVisible()
  await confirmation.getByRole('button', { name: 'Undo draw' }).click()
  await expect(prompt).toBeVisible()
  await expect(prompt.locator('[data-drawn]')).toHaveCount(0)
  await expect(prompt.getByRole('button', { name: 'Select missions' })).toBeVisible()
})

test('a pass answered slowly leaves settling the empty turn to the device that got there first', async ({ browser }) => {
  const alice = await (await browser.newContext(desktopContext)).newPage()
  const bob = await (await browser.newContext(desktopContext)).newPage()
  const bobName = uniqueName('Bob')
  await signUp(bob, bobName)
  const bobRoster = await seededRoster(bob, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Necrons' })
  await signUp(alice, uniqueName('Alice'))
  const aliceRoster = await seededRoster(alice, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Necrons' })
  await setupBattle(alice, bob, { hostRoster: aliceRoster, guestRoster: bobRoster })
  const token = lastPathSegment(alice.url())
  const { id } = await battleLog(alice)
  // A battle page reads the rules that show a pass ahead of the service only once the device has saved its download.
  await expect.poll(() => alice.evaluate(() => window.PraetoriumReferenceCache?.version), { timeout: 60_000 }).toBe(2)
  await alice.getByRole('navigation').getByRole('link', { name: 'Battles', exact: true }).first().click()
  await alice.locator(`a[href$="${token}"]`).first().click()
  await expect(alice.getByRole('button', { name: 'End the command phase' })).toBeVisible()
  for (let phase = 0; phase < 5; phase += 1) await advance(alice)
  // Each advance shows ahead of the service while its command queues, so the hold below would catch a phase end, not the pass.
  await expect(bob.getByRole('heading', { name: 'end phase' })).toBeVisible()

  // As on a slow phone: Alice's pass lands but its answer is late, so her device queues
  // settling Bob's empty turn behind it. Bob's device settles first, and Alice's realtime
  // refresh shows that before her pass's answer arrives.
  const hold = () => Promise.withResolvers<void>()
  const [passAnswer, aliceRefresh, bobSettle] = [hold(), hold(), hold()]
  const command = (route: Route, kind: string) =>
    route.request().method() === 'POST' && Boolean(route.request().postData()?.includes(`"${kind}"`))
  let passing = false
  await alice.route('**/_serverFn/**', async (route) => {
    if (command(route, 'advance')) {
      passing = true
      const response = await route.fetch()
      await passAnswer.promise
      return route.fulfill({ response })
    }
    if (passing && route.request().method() === 'GET' && route.request().url().includes(token)) await aliceRefresh.promise
    return route.fallback()
  })
  await bob.route('**/_serverFn/**', async (route) => {
    if (command(route, 'settle-opponent-turn')) await bobSettle.promise
    return route.fallback()
  })
  const note = alice.getByRole('button', { name: 'Add note' })
  await alice.getByRole('button', { name: 'Write a note' }).click()
  await alice.getByLabel('Battle note').fill('Held')
  await alice.getByRole('button', { name: 'Pass the turn' }).click()
  await confirmScoring(alice.getByRole('dialog', { name: /^Scoring end of turn points/ }), 'Pass the turn')
  await alice.getByRole('dialog', { name: 'Discard tactical secondaries?' }).getByRole('button', { name: 'Keep hand' }).click()
  // The pass shows Bob's turn ahead of the service, and the settlement queues as the controls settle.
  await expect(alice.locator('[data-scoreboard] h1')).toContainText('command phase')
  await expect(note).toBeEnabled()
  bobSettle.resolve()
  await expect.poll(async () => (await battleCommands(id)).some(({ body }) => body.kind === 'settle-opponent-turn')).toBe(true)
  const refreshed = alice.waitForResponse((response) => response.request().method() === 'GET' && response.url().includes(token))
  aliceRefresh.resolve()
  await refreshed
  const aliceSettles = alice.waitForResponse((response) => Boolean(response.request().postData()?.includes('settle-opponent-turn')))
  passAnswer.resolve()
  expect((await (await aliceSettles).text()).includes('nothing-to-settle')).toBe(false)
})
