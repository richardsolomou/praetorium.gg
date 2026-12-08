import type { Page } from '@playwright/test'
import { expect, test } from './test'
import {
  attachRoster,
  chooseBattleSize,
  chooseFaction,
  chooseTracking,
  seededRoster,
  followLink,
  joinBattle,
  newBattle,
  playBothSides,
  setupStep,
  shareBattleLink,
  signUp,
  uniqueName,
  expandStep,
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
  const draft = host.getByRole('heading', { name: /^Set up the battle/ }).getByText('Draft', { exact: true })
  await expect(draft).toBeVisible()
  // Opponent is the first step and Tracking the second, though the log keeps Tracking's index first.
  const steps = host.locator('main ol > li')
  for (const [at, name] of ['Opponent', 'Tracking'].entries()) {
    const heading = steps.nth(at).getByRole('heading', { level: 2 })
    const number = steps.nth(at).locator('.step-number')
    await expect(heading).toHaveText(name)
    await expect(heading).toBeVisible()
    await expect(number).toHaveText(String(at + 1))
    await expect(number).toBeVisible()
  }
  // Guided is chosen from the start, so the Opponent step is open without answering Tracking.
  await expandStep(host, 'format')
  await expect(
    host.locator('#setup-format').getByRole('group', { name: 'How you track it' }).getByRole('button', { pressed: true }),
  ).toHaveText(/^Guided/)
  await expect(host.locator('#setup-opponent')).toHaveAttribute('data-locked', 'false')
  await chooseTracking(host)
  // Without friends, the opponent comes through a link, or the host tracks every side on this device.
  await expect(host.locator('#setup-opponent').getByRole('group', { name: 'How they join' }).getByRole('button')).toHaveText([
    /^Share a link/,
    /^Track on this device/,
  ])
  await attachRoster(host, hostRoster)

  // A draft with an army is offered back from the battles page, and stays out of the battles in progress.
  await host.goto('/battles')
  const resume = host.locator('[data-draft-resume]')
  await expect(resume).toHaveAttribute('href', path)
  await expect(host.locator(`[data-battle-shelf="In progress"] a[href="${path}"]`)).toHaveCount(0)
  await followLink(resume, url)

  await joinBattle(opponent, await shareBattleLink(host), 1)
  // Joining adds no command, so the host's page has to notice it before the opponent does anything else.
  await expect(host.locator('[data-face-off-side="1"]')).toContainText(opponentName)
  await attachRoster(opponent, opponentRoster)
  await expect(host.locator('[data-face-off-side="1"]').getByText(opponentRoster, { exact: true })).toBeVisible()
  await expect(draft).toHaveCount(0)

  await host.goto('/battles')
  await expect(host.locator(`[data-battle-shelf="In progress"] a[href="${path}"]`).first()).toBeVisible()
  await expect(host.locator('[data-draft-resume]')).toHaveCount(0)
})

test('a place you play goes back to the link after its army is chosen, and a draft is deleted from its row', async ({ browser }) => {
  const host = await (await browser.newContext()).newPage()
  await signUp(host, uniqueName('Played host'))
  const roster = await seededRoster(host, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Both armies' })
  await newBattle(host)
  const draft = host.getByRole('heading', { name: /^Set up the battle/ }).getByText('Draft', { exact: true })
  await chooseTracking(host)
  await playBothSides(host)
  await attachRoster(host, roster, { side: 0 })
  await attachRoster(host, roster, { side: 1 })
  await expect(draft).toHaveCount(0)

  const theirs = host.locator('[data-face-off-side="1"]')
  await theirs.getByRole('button', { name: 'Invite a player instead' }).click()
  await expect(theirs.getByRole('button', { name: 'Share a link' })).toBeVisible()
  await expect(draft).toBeVisible()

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
  await chooseTracking(host)
  await playBothSides(host)
  const dialog = host.getByRole('dialog', { name: 'Faction and detachment only' })
  const field = async (side: 0 | 1, faction: string, detachment: string) => {
    await host.locator(`[data-face-off-side="${side}"]`).getByRole('button', { name: 'Pick faction only' }).click()
    await expect(dialog).toBeVisible()
    // The first army names the size; the second plays at it.
    if (side === 0) await chooseBattleSize(dialog, /King of the Colosseum/)
    else await expect(dialog.getByRole('combobox', { name: 'Battle size' })).toHaveCount(0)
    await chooseFaction(dialog, faction)
    await dialog.getByRole('button', { name: `Select ${detachment}`, exact: true }).click()
    await dialog.getByRole('button', { name: 'Use this army' }).click()
    await expect(dialog).toBeHidden()
  }
  await field(0, 'Necrons', 'Awakened Dynasty')
  await field(1, 'Orks', 'War Horde')

  // Nothing is chosen for the table: the layout waits for a press, and only a chosen one can be cleared.
  const step = host.locator('#setup-battlefield')
  const select = step.getByRole('button', { name: 'Select King of the Colosseum 2.0', exact: true })
  // expandStep doesn't wait, so while the page is still rendering it can miss the Expand button and leave the step
  // closed. Retry until the layout shows, whether the step opened by itself or needed the press.
  const openBattlefield = () =>
    expect(async () => {
      await expandStep(host, 'battlefield')
      await expect(select).toBeVisible({ timeout: 1_000 })
    }).toPass({ timeout: 10_000 })
  await openBattlefield()
  const clear = step.getByRole('button', { name: 'Clear battlefield' })
  const colosseums = step.getByRole('button', { name: /^Select(?:ed)? King of the Colosseum/ })
  await expect(colosseums).toHaveCount(1)
  expect(served()).toBeGreaterThan(0)
  await expect(clear).toHaveCount(0)
  await select.click()
  await expect(step.getByRole('button', { name: 'Selected King of the Colosseum 2.0', exact: true })).toBeVisible()
  await expect(clear).toBeVisible()
  await clear.click()
  await expect(clear).toHaveCount(0)
  await expect(select).toBeVisible()
  // A cleared battlefield is not chosen again by itself, even when the step mounts afresh on a new page. A reload would
  // take its terrain from the server's loader, which offers every Colosseum, so the battle opens from the battles page.
  const before = served()
  await host.goto('/battles')
  await host.locator('html[data-hydrated]').waitFor({ state: 'attached' })
  await followLink(host.locator(`a[href="${new URL(url).pathname}"]`).first(), url)
  await openBattlefield()
  await expect(colosseums).toHaveCount(1)
  expect(served()).toBeGreaterThan(before)
  await expect(clear).toHaveCount(0)

  // Both detachments offer two Force Dispositions, so First turn stays locked until each side plays one.
  await setupStep(host, 'Mission')
  const mission = host.locator('#setup-mission')
  // Each side is asked for its choice, rather than told its matchup has no mission.
  await expect(mission).toContainText('Choose a Force Disposition to set the primary.')
  await expect(mission).not.toContainText('No mission for this matchup.')
  const priorityAssets = mission.getByRole('button', { name: /^Play Priority Assets for / })
  await priorityAssets.click()
  await expect(priorityAssets).toHaveAttribute('aria-pressed', 'true')
  await expect(mission).toContainText('Waiting for the other side’s Force Disposition.')
  // The locked step's controls are inert, so none of its buttons can be reached until the second side chooses.
  const firstTurnButtons = host.locator('#setup-first-turn').getByRole('group', { name: 'First turn' }).getByRole('button')
  await expect(firstTurnButtons).toHaveCount(0)
  await mission.getByRole('button', { name: 'Play Purge the Foe for Orks', exact: true }).click()
  await setupStep(host, 'Secondaries')
  await expect(host.locator('[data-secondary-deck-ready]').first()).toBeAttached()
  await expect(host.locator('[data-secondary-deck-ready="false"]')).toHaveCount(0)
  // Not recordFirstTurn, which answers Defender: this duel starts with both Battlefield and Defender unanswered.
  await setupStep(host, 'First turn')
  const first = firstTurnButtons.first()
  await expect(first).toBeEnabled()
  await first.click()
  await expect(host.locator('#setup-first-turn')).toHaveAttribute('data-complete', 'true')
  await host.getByRole('button', { name: 'Start battle' }).click()
  await expect(
    host
      .getByRole('dialog', { name: /secondary missions$/ })
      .or(host.getByRole('heading', { name: 'command phase' }))
      .first(),
  ).toBeVisible()
})
