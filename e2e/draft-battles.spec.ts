import type { Page } from '@playwright/test'
import { expect, test } from './test'
import {
  attachRoster,
  chooseBattleSize,
  chooseFaction,
  beginBattle,
  seededRoster,
  followLink,
  joinBattle,
  newBattle,
  playBothSides,
  closeSetup,
  openSetup,
  setupRow,
  sideCard,
  shareBattleLink,
  signUp,
  uniqueName,
  playerPanel,
} from './account'

/** A node of the seroval tree a server function's answer carries: objects, arrays and strings here. */
type SerovalNode = { t: number; s?: unknown; a?: SerovalNode[]; p?: { k: string[]; v: SerovalNode[] } }
const property = (node: SerovalNode, key: string) => node.p?.v[node.p.k.indexOf(key)]
/** Every frame of TanStack Start's framed answer opens with a type byte, a 4-byte stream id and a 4-byte length. */
const FRAME_HEADER = 9

/**
 * Keeps only the named layout in a serialized terrain answer, and says whether it found exactly one. The server wraps
 * the handler's value as `{ result }`; the bare shape is accepted too. The Colosseum is the first layout, so any
 * seroval reference the kept one defines stays in the tree.
 */
function keepOnlyLayout(answer: SerovalNode, name: string) {
  const layouts = property(property(answer, 'result') ?? answer, 'layouts')
  const kept = layouts?.a?.filter((layout) => property(layout, 'name')?.s === name)
  if (!layouts || kept?.length !== 1) return false
  layouts.a = kept
  return true
}

/**
 * Serves only the named layout from every terrain read for King of the Colosseum, and counts the answers it trimmed.
 * Only reads from the browser pass here: a full page load gets its terrain from the server's own loader.
 */
async function serveOnlyLayout(page: Page, name: string) {
  let served = 0
  await page.route('**/_serverFn/**', async (route) => {
    const request = decodeURIComponent(route.request().url())
    if (route.request().method() !== 'GET' || !request.includes('"matchupIds"') || !request.includes('king-of-the-colosseum'))
      return route.fallback()
    const response = await route.fetch()
    const body = await response.body()
    const headers = { ...response.headers() }
    delete headers['content-length']
    delete headers['content-encoding']
    const contentType = headers['content-type'] ?? ''
    // An answer that completes at once comes back as one serialized JSON document.
    if (contentType.includes('application/json') && headers['x-tss-serialized']) {
      const answer = JSON.parse(body.toString()) as SerovalNode
      if (!keepOnlyLayout(answer, name)) return route.fulfill({ response })
      served++
      return route.fulfill({ response, headers, body: Buffer.from(JSON.stringify(answer)) })
    }
    // A streamed answer comes in frames, and the first JSON frame holds the value.
    const framed = contentType.includes('application/x-tss-framed') && body.length > FRAME_HEADER && body[0] === 0
    // An answer in any other shape goes through untouched, and the page then shows more than one Colosseum.
    if (!framed) return route.fulfill({ response })
    const length = body.readUInt32BE(5)
    const answer = JSON.parse(body.subarray(FRAME_HEADER, FRAME_HEADER + length).toString()) as SerovalNode
    if (!keepOnlyLayout(answer, name)) return route.fulfill({ response })
    const json = Buffer.from(JSON.stringify(answer))
    const header = Buffer.from(body.subarray(0, FRAME_HEADER))
    header.writeUInt32BE(json.length, 5)
    served++
    await route.fulfill({ response, headers, body: Buffer.concat([header, json, body.subarray(FRAME_HEADER + length)]) })
  })
  return () => served
}

test('a draft battle fills through its link and leaves the drafts once every army is in', async ({ browser }) => {
  const host = await (await browser.newContext()).newPage()
  const opponent = await (await browser.newContext()).newPage()
  const opponentName = uniqueName('Draft opponent')
  await signUp(opponent, opponentName)
  const opponentRoster = await seededRoster(opponent, { faction: 'Death Guard', detachment: 'Shamblerot Vectorium', name: 'Joining army' })
  await signUp(host, uniqueName('Draft host'))
  const hostRoster = await seededRoster(host, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Drafting army' })

  const url = await newBattle(host)
  const path = new URL(url).pathname
  // The battle page itself opens, with nothing required and the pack, size and clock already answered.
  await expect(host.getByRole('heading', { name: 'Not started', exact: true })).toBeVisible()
  await expect(host.locator('[data-start-battle]')).toContainText('9 left to set up')
  for (const id of ['pack', 'size', 'clock', 'format']) await expect(setupRow(host, id)).toHaveAttribute('data-done', 'true')
  await attachRoster(host, hostRoster)
  // The opponent comes through a link or from the host’s friends and groups, or the host tracks every side on this device.
  await expect(setupRow(host, 'place-1').getByRole('button')).toHaveText([/Share a link/, /Friends/, /Track here/])

  // A draft with an army is offered back from the battles page, and stays out of the battles in progress.
  await host.goto('/battles')
  const resume = host.locator('[data-draft-resume]')
  await expect(resume).toHaveAttribute('href', path)
  await expect(resume).toContainText('Needs an opponent')
  await expect(host.locator(`[data-battle-shelf] a[href="${path}"]`)).toHaveCount(0)
  await followLink(resume, url)

  await joinBattle(opponent, await shareBattleLink(host), 1)
  // Joining adds no command, so the host's page has to notice it before the opponent does anything else.
  await expect(sideCard(host, 1)).toContainText(opponentName)
  await attachRoster(opponent, opponentRoster)
  await expect(sideCard(host, 1).getByText(opponentRoster, { exact: true })).toBeVisible()

  await host.goto('/battles')
  await expect(host.locator(`[data-battle-shelf="In progress"] a[href="${path}"]`)).toBeVisible()
  await expect(host.locator('[data-draft-resume]')).toHaveCount(0)
})

test('a place you play goes back to the link after its army is chosen, and a draft is deleted from its row', async ({ browser }) => {
  const host = await (await browser.newContext()).newPage()
  await signUp(host, uniqueName('Played host'))
  const roster = await seededRoster(host, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Both armies' })
  await newBattle(host)
  await playBothSides(host)
  await attachRoster(host, roster, { side: 0 })
  await attachRoster(host, roster, { side: 1 })

  await sideCard(host, 1)
    .getByRole('button', { name: /^Change .+’s place$/ })
    .click()
  const players = host.getByRole('dialog', { name: 'Players', exact: true })
  await players.getByRole('button', { name: 'Invite players instead' }).click()
  await closeSetup(host.getByRole('dialog', { name: 'Add your opponent', exact: true }))
  await expect(setupRow(host, 'place-1').getByRole('button', { name: 'Share a link' })).toBeVisible()

  await host.goto('/battles')
  await host.locator('[data-draft-resume]').click({ button: 'right' })
  await host.getByRole('menuitem', { name: 'Delete battle' }).click()
  await host.getByRole('alertdialog', { name: 'Delete battle?' }).getByRole('button', { name: 'Delete battle' }).click()
  await expect(host.locator('[data-draft-resume]')).toHaveCount(0)
})

test('a faction-only King of the Colosseum duel leaves its battlefield optional, and a cleared one stays cleared', async ({ browser }) => {
  const host = await (await browser.newContext()).newPage()
  await signUp(host, uniqueName('Colosseum host'))
  // With one Colosseum on offer, a battle whose battlefield isn't optional would choose it by itself.
  const served = await serveOnlyLayout(host, 'King of the Colosseum 2.0')
  const url = await newBattle(host)
  await playBothSides(host)
  const dialog = host.getByRole('dialog', { name: 'Faction and detachment only' })
  const field = async (side: 0 | 1, faction: string, detachment: string) => {
    await host.locator('[data-setup-checklist]').getByRole('button', { name: 'Pick faction only' }).click()
    await expect(dialog).toBeVisible()
    // The first army names the size; the second plays at it.
    if (side === 0) await chooseBattleSize(dialog, /King of the Colosseum/)
    else await expect(dialog.getByRole('button', { name: /^Battle size: / })).toHaveCount(0)
    await chooseFaction(dialog, faction)
    await dialog.getByRole('button', { name: `Select ${detachment}`, exact: true }).click()
    await dialog.getByRole('button', { name: 'Use this army' }).click()
    await expect(dialog).toBeHidden()
  }
  await field(0, 'Necrons', 'Awakened Dynasty')
  await field(1, 'Orks', 'War Horde')

  // Nothing is chosen for the table: the layout waits for a press, and only a chosen one can be cleared.
  const row = setupRow(host, 'battlefield')
  let layouts = await openSetup(host, 'battlefield')
  const colosseums = () => layouts.getByRole('button', { name: /^Select(?:ed)? King of the Colosseum/ })
  await expect(colosseums()).toHaveCount(1)
  expect(served()).toBeGreaterThan(0)
  await expect(layouts.getByRole('button', { name: 'Clear battlefield' })).toHaveCount(0)
  await layouts.getByRole('button', { name: 'Select King of the Colosseum 2.0', exact: true }).click()
  await expect(layouts).toBeHidden()
  await expect(row).toHaveAttribute('data-done', 'true')
  layouts = await openSetup(host, 'battlefield')
  await layouts.getByRole('button', { name: 'Clear battlefield' }).click()
  await expect(layouts.getByRole('button', { name: 'Clear battlefield' })).toHaveCount(0)
  await closeSetup(layouts)
  await expect(row).toHaveAttribute('data-done', 'false')
  // A cleared battlefield is not chosen again by itself, even when its dialog opens afresh on a new page. A reload would
  // take its terrain from the server's loader, which offers every Colosseum, so the battle opens from the battles page.
  const before = served()
  await host.goto('/battles')
  await host.locator('html[data-hydrated]').waitFor({ state: 'attached' })
  await followLink(host.locator(`a[href="${new URL(url).pathname}"]`).first(), url)
  layouts = await openSetup(host, 'battlefield')
  await expect(colosseums()).toHaveCount(1)
  expect(served()).toBeGreaterThan(before)
  await expect(layouts.getByRole('button', { name: 'Clear battlefield' })).toHaveCount(0)
  await closeSetup(layouts)

  // Both detachments offer two Force Dispositions, so the missions wait until each side plays one.
  await expect(setupRow(host, 'missions')).toHaveAttribute('data-done', 'false')
  const missions = await openSetup(host, 'missions')
  // Each side is asked for its choice, rather than told its matchup has no mission.
  await expect(missions).toContainText('Choose a Force Disposition to set the primary.')
  await expect(missions).not.toContainText('No mission for this matchup.')
  const priorityAssets = missions.getByRole('button', { name: /^Play Priority Assets for / })
  await priorityAssets.click()
  await expect(priorityAssets).toHaveAttribute('aria-pressed', 'true')
  await expect(missions).toContainText('Waiting for the other side’s Force Disposition.')
  await missions.getByRole('button', { name: 'Play Purge the Foe for Orks', exact: true }).click()
  await expect(missions).not.toContainText('Waiting for the other side’s Force Disposition.')
  await missions.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(setupRow(host, 'missions')).toHaveAttribute('data-done', 'true')
  await expect(host.locator('[data-start-battle]')).not.toContainText('Dealing')
  // Both the battlefield and the attacker are left out, and the battle starts with its missions dealt all the same.
  await beginBattle(host)
  await expect(
    host
      .getByRole('dialog', { name: /secondary missions$/ })
      .or(host.getByRole('heading', { name: 'command phase' }))
      .first(),
  ).toBeVisible()
})

test('a battle starts with nobody and nothing in, and deals its missions once both armies are', async ({ page }) => {
  await signUp(page, uniqueName('Early starter'))
  const roster = await seededRoster(page, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Late army' })
  await newBattle(page)
  await beginBattle(page)
  await expect(page.getByRole('heading', { name: 'command phase' })).toBeVisible()
  await expect(page.locator('[data-still-to-set-up]')).toContainText('Not fully set up')
  await playerPanel(page, 0)
    .getByRole('button', { name: /^More primary VP for / })
    .click()
  await expect(playerPanel(page, 0).locator('[data-stat="vp"]')).toHaveText('1')

  await attachRoster(page, roster, { side: 0 })
  await attachRoster(page, roster, { side: 1 })
  const offer = page.locator('[data-deal-missions="offer"]')
  await expect(offer).toContainText('Both armies are in. Deal the mission cards?')
  await offer.getByRole('button', { name: 'Keep scoring by hand' }).click()
  await page.getByRole('button', { name: 'Deal them instead' }).click()
  await offer.getByRole('button', { name: 'Deal mission cards' }).click()
  const draw = page.getByRole('dialog', { name: /secondary missions$/ })
  await expect(draw).toBeVisible()
  await expect(page.locator('[data-hand-scored]')).toContainText('1 VP entered by hand')

  // One undo takes the cards back for both sides, and only a press deals them again.
  await draw.getByRole('button', { name: 'Undo latest action' }).click()
  await expect(offer).toBeVisible()
  await expect(playerPanel(page, 0).locator('[data-stat="vp"]')).toHaveText('1')
})
