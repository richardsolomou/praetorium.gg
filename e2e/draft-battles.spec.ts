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
  recordFirstTurn,
  setupStep,
  shareBattleLink,
  signUp,
  uniqueName,
  expandStep,
} from './account'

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
  await newBattle(host)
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
  await expandStep(host, 'battlefield')
  const step = host.locator('#setup-battlefield')
  const select = step.getByRole('button', { name: 'Select King of the Colosseum 2.0', exact: true })
  const clear = step.getByRole('button', { name: 'Clear battlefield' })
  await expect(select).toBeVisible()
  await expect(clear).toHaveCount(0)
  await select.click()
  await expect(step.getByRole('button', { name: 'Selected King of the Colosseum 2.0', exact: true })).toBeVisible()
  await expect(clear).toBeVisible()
  await clear.click()
  await expect(clear).toHaveCount(0)
  await expect(select).toBeVisible()
  // A cleared battlefield is not chosen again by itself, even when the step mounts afresh.
  await host.reload()
  await expandStep(host, 'battlefield')
  await expect(select).toBeVisible()
  await expect(clear).toHaveCount(0)

  await setupStep(host, 'Secondaries')
  await expect(host.locator('[data-secondary-deck-ready]').first()).toBeAttached()
  await expect(host.locator('[data-secondary-deck-ready="false"]')).toHaveCount(0)
  await recordFirstTurn(host)
  await host.getByRole('button', { name: 'Start battle' }).click()
  await expect(
    host
      .getByRole('dialog', { name: /secondary missions$/ })
      .or(host.getByRole('heading', { name: 'command phase' }))
      .first(),
  ).toBeVisible()
})
