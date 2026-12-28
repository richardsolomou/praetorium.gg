import { expect, test, type Page } from './test'
import {
  addUnit,
  chooseRosterDefault,
  makeWarlord,
  renameRoster,
  retryUntilVisible,
  sealableRoster,
  signUp,
  uniqueName,
  waitForRosterSave,
} from './account'
import { add } from './builder.harness'
import { groupFixture, hiddenListGameFixture, openSealChooser, revealFromGroup, sealFromGroup } from './groupGames'
import { screenshot } from './screenshots'
import { lastPathSegment, productOperator, productSql, userIdNamed } from './storage'

test.setTimeout(180_000)

const gameOn = (page: Page) => page.locator('[data-hidden-list-game]')

test('a player keeps or publishes the list they sealed once it is revealed', async ({ browser }) => {
  const ownerContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  const owner = await ownerContext.newPage()
  const opponent = await (await browser.newContext()).newPage()
  const [ownerName, opponentName] = [uniqueName('List keeper'), uniqueName('List opponent')]
  await signUp(owner, ownerName)
  await signUp(opponent, opponentName)
  await chooseRosterDefault(owner, 'Private')
  const [keptName, publishedName] = [uniqueName('Kept army'), uniqueName('Published army')]
  await sealableRoster(owner, keptName)
  // No thanks stays with its roster, so the second game seals another list to be asked about.
  await sealableRoster(owner, publishedName)
  const publishedUrl = owner.url()
  await sealableRoster(opponent, 'Opposing army')
  const ownerId = await userIdNamed(ownerName)
  const group = await groupFixture(ownerId, [await userIdNamed(opponentName)])
  const playGame = async (rosterName: string) => {
    const game = await hiddenListGameFixture(group, ownerId)
    await owner.goto(game.path)
    await sealFromGroup(owner, gameOn(owner), rosterName)
    await opponent.goto(game.path)
    await sealFromGroup(opponent, gameOn(opponent), 'Opposing army')
    await expect(owner.locator('[data-roster-sharing]')).toHaveCount(0)
    await owner.reload()
    await revealFromGroup(owner, gameOn(owner))
    return game
  }

  const first = await playGame(keptName)
  const sharing = owner.getByRole('region', { name: 'Roster sharing', exact: true })
  await expect(sharing.getByRole('heading', { name: `Share ${keptName}?` })).toBeVisible()
  await screenshot(owner, 'hidden-list-game-sharing.png')
  await sharing.getByRole('button', { name: 'No thanks', exact: true }).click()
  await expect(sharing).toHaveCount(0)
  // The answer follows the player to another device.
  const elsewhere = await (await browser.newContext({ storageState: await ownerContext.storageState() })).newPage()
  await elsewhere.goto(first.path)
  await expect(gameOn(elsewhere)).toContainText('Opposing army')
  await expect(elsewhere.getByRole('region', { name: 'Roster sharing', exact: true })).toHaveCount(0)

  const second = await playGame(publishedName)
  await expect(sharing.getByRole('heading', { name: `Share ${publishedName}?` })).toBeVisible()
  await owner.goto(publishedUrl)
  await addUnit(owner, 'Immortals')
  await owner.goto(second.path)
  await expect(sharing).toContainText('including any changes since you sealed it')
  // A press that lands before hydration does nothing, so press again until the prompt goes.
  await expect(async () => {
    if (await sharing.count()) await sharing.getByRole('button', { name: 'Make public', exact: true }).click()
    await expect(sharing).toHaveCount(0, { timeout: 5_000 })
  }).toPass({ timeout: 30_000 })
  expect((await (await productOperator()).roster(lastPathSegment(publishedUrl)))?.visibility).toBe('public')
  const visitor = await (await browser.newContext()).newPage()
  await visitor.goto(publishedUrl)
  await expect(visitor.locator('[data-unit="Immortals"]')).toBeVisible()
  // The sealed copy stays as it was sealed.
  await opponent.goto(`/rosters/${ownerId}?sealedEvent=${second.token}&event=${second.token}`)
  await expect(opponent.locator('[data-unit="Skorpekh Lord"]')).toBeVisible()
  await expect(opponent.locator('[data-unit="Immortals"]')).toHaveCount(0)
})

test('a sealed list on archived rules opens to the group only after the reveal', async ({ browser }) => {
  const owner = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage()
  const member = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage()
  const [ownerName, memberName] = [uniqueName('Archived owner'), uniqueName('Archived reader')]
  await signUp(owner, ownerName)
  await signUp(member, memberName)
  const ownerId = await userIdNamed(ownerName)
  const rosterName = uniqueName('Archived army')
  const id = crypto.randomUUID()
  const product = await productOperator()
  await product.saveRoster({
    id,
    userId: ownerId,
    name: rosterName,
    catalogueId: '470a-6daa-9014-12df',
    detachmentId: JSON.stringify(['9d23-833a-17cb-2d7d']),
    disposition: 'priority-assets',
    limit: 2_000,
    picks: '[]',
    prep: null,
    tags: '[]',
    waivedRules: '[]',
    visibility: 'private',
    source: 'editable',
    now: Date.now(),
  })
  await owner.goto(`/rosters/${id}`)
  await add(owner, 'Captain')
  await owner.locator('[data-unit="Captain"]').getByRole('button', { name: 'Captain', exact: true }).click()
  await makeWarlord(owner, 'Captain')
  const saved = (await product.roster(id))!
  await sealableRoster(member, 'Reader army')
  const game = await hiddenListGameFixture(await groupFixture(ownerId, [await userIdNamed(memberName)]), ownerId)
  await owner.goto(game.path)
  await sealFromGroup(owner, gameOn(owner), rosterName)
  const [entry] = await productSql<{ roster_snapshot: string }>`
    SELECT roster_snapshot FROM sealed_event_entries WHERE event_id = ${game.eventId} AND user_id = ${ownerId}`
  expect(JSON.parse(entry?.roster_snapshot ?? '{}').built.catalogueId).toBe(saved.catalogueId)

  await member.goto(game.path)
  await sealFromGroup(member, gameOn(member), 'Reader army')
  expect(await (await member.request.get(game.path)).text()).not.toContain(rosterName)
  const sealedUrl = `/rosters/${ownerId}?sealedEvent=${game.token}&event=${game.token}`
  await member.goto(sealedUrl)
  await expect(member.getByRole('heading', { name: 'No such roster', exact: true })).toBeVisible()

  await member.goto(game.path)
  await revealFromGroup(member, gameOn(member))
  await gameOn(member)
    .getByRole('link', { name: `View ${ownerName}’s roster`, exact: true })
    .click()
  await expect(member.locator('[data-unit="Captain"]')).toBeVisible()
  await member.reload()
  await expect(member.locator('[data-unit="Captain"]')).toBeVisible()
})

test('a game refuses Legends until its house rules allow them', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  const name = uniqueName('House rules host')
  await signUp(page, name)
  const rosterName = uniqueName('Legends list')
  await sealableRoster(page, rosterName)
  await page.getByRole('button', { name: 'Legends', exact: true }).click()
  await page.getByLabel('Add a unit').fill('Tesseract Ark')
  await waitForRosterSave(page, () => page.getByRole('button', { name: 'Add Tesseract Ark [Legends]', exact: true }).click())
  const ownerId = await userIdNamed(name)
  await page.goto((await hiddenListGameFixture(await groupFixture(ownerId), ownerId)).path)
  await openSealChooser(page, gameOn(page))
  const chooser = page.getByRole('dialog', { name: 'Seal a roster' })
  await chooser.locator(`[data-roster="${rosterName}"]`).click()
  await chooser.getByRole('button', { name: `Seal ${rosterName}` }).click()
  await expect(chooser).toContainText('doesn’t allow Legends datasheets, such as Tesseract Ark.')
  await page.keyboard.press('Escape')
  await expect(chooser).toBeHidden()

  await gameOn(page).getByRole('button', { name: 'Hidden-list game options' }).click()
  await page.getByRole('menuitem', { name: 'Edit', exact: true }).click()
  const settings = page.getByRole('dialog', { name: 'Edit hidden-list game' })
  await expect(settings.getByRole('button', { name: 'House rules' })).toHaveAccessibleDescription('Matched play')
  await settings.getByRole('button', { name: 'House rules' }).click()
  await page.getByRole('menuitemcheckbox', { name: /^Legends/ }).click()
  await page.keyboard.press('Escape')
  await expect(settings.getByRole('button', { name: 'House rules' })).toHaveAccessibleDescription('Legends allowed')
  await settings.getByRole('button', { name: 'Save changes' }).click()
  await expect(settings).toBeHidden()
  await sealFromGroup(page, gameOn(page), rosterName)
})

test('only a changed roster in an open game offers replacement', async ({ page }) => {
  const name = uniqueName('Replacement host')
  await signUp(page, name)
  await sealableRoster(page, 'Original list')
  const rosterUrl = page.url()
  const ownerId = await userIdNamed(name)
  await page.goto((await hiddenListGameFixture(await groupFixture(ownerId), ownerId)).path)
  await sealFromGroup(page, gameOn(page), 'Original list')

  await page.goto(rosterUrl)
  await expect(page.getByLabel('List name')).toHaveValue('Original list')
  const update = page.locator('footer').getByRole('button', { name: 'Sealed roster out of date' })
  await expect(update).toHaveCount(0)
  await renameRoster(page, 'Updated list')
  await expect(update).toBeVisible()
  await renameRoster(page, 'Original list')
  await expect(update).toHaveCount(0)
  await renameRoster(page, 'Updated list')
  await update.click()
  await expect(page.getByText('Your changes are not in the sealed roster yet.')).toBeVisible()
  await page.getByRole('link', { name: 'Replace sealed roster' }).click()
  await sealFromGroup(page, gameOn(page), 'Updated list')
  await page.goto(rosterUrl)
  await expect(page.getByLabel('List name')).toHaveValue('Updated list')
  await expect(update).toHaveCount(0)
})

test('a player who leaves a team game takes their list and can join again', async ({ page }) => {
  const name = uniqueName('Returning player')
  await signUp(page, name)
  await sealableRoster(page, 'Doubles list', { limit: 1_000 })
  const ownerId = await userIdNamed(name)
  await page.goto((await hiddenListGameFixture(await groupFixture(ownerId), ownerId, '2v2')).path)
  const join = gameOn(page).getByRole('button', { name: 'Join Team 1' })
  const seal = gameOn(page).getByRole('button', { name: 'Seal your list' })
  await retryUntilVisible(seal, () => join.click({ timeout: 1_000 }))
  await sealFromGroup(page, gameOn(page), 'Doubles list')
  await gameOn(page).getByRole('button', { name: 'Leave', exact: true }).click()
  await page.getByRole('alertdialog', { name: 'Leave this game?' }).getByRole('button', { name: 'Leave', exact: true }).click()
  await join.click()
  await expect(seal).toBeVisible()
})
