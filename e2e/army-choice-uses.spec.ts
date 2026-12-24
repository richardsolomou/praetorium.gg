import { expect, test, type Locator, type Page } from './test'
import { addUnit, desktopContext, playerPanel, retryUntilVisible, seededRoster, setupBattle, signUp, uniqueName } from './account'

const ARMY = 'Combat Doctrines for the army'
const CAPTAIN = 'Combat Doctrines for Captain'
const SQUAD = 'Combat Doctrines for Intercessor Squad'

/** An option's chip in a group of the side panel's row, as a screen reader names it: the option, then any rounds it was used in. */
const chip = (row: Locator, group: string, option: string) =>
  row.getByRole('group', { name: group, exact: true }).getByRole('button', { name: new RegExp(`^${option} Doctrine`) })

/** Opens a unit's datasheet from the Space Marines' Units list, and returns its In battle region. */
async function datasheet(page: Page, roster: string, unit: string) {
  const army = page.locator('[data-army-roster]')
  await retryUntilVisible(army, () =>
    playerPanel(page, 0)
      .getByRole('button', { name: `Units: ${roster}`, exact: true })
      .click(),
  )
  const select = army.locator(`[data-army-list] [data-unit="${unit}"] button[aria-pressed]`).first()
  await select.click()
  await expect(select).toHaveAttribute('aria-pressed', 'true')
  return army.locator('[data-army-loadout]').getByRole('region', { name: 'In battle' })
}
/** The army's row on a datasheet; a unit's own pick sits in a group of its own, named for the unit. */
const armyRow = (sheet: Locator) => sheet.getByRole('group', { name: 'Combat Doctrines', exact: true })

/**
 * Combat Doctrines is an army-wide pick a battle records round by round: the player's side panel records, replaces and
 * takes back this round's use, a Captain's Strategic Acumen gives it its own line, another unit gets one through For a
 * unit, the opponent reads the same uses without changing them, and a datasheet shows the army's latest use in place of
 * any pick the list keeps.
 */
test('a player records each round of an army-wide pick and the opponent reads it', async ({ browser }) => {
  const alice = await (await browser.newContext(desktopContext)).newPage()
  const bob = await (await browser.newContext(desktopContext)).newPage()
  await signUp(bob, uniqueName('Bob'))
  const bobRoster = await seededRoster(bob, { faction: 'Necrons', detachment: 'Awakened Dynasty', name: 'Necrons' })
  await signUp(alice, uniqueName('Alice'))
  const aliceRoster = await seededRoster(alice, { faction: 'Space Marines', detachment: 'Gladius Task Force', name: 'Space Marines' })
  await addUnit(alice, 'Captain')
  await addUnit(alice, 'Intercessor Squad')
  await setupBattle(alice, bob, { hostRoster: aliceRoster, guestRoster: bobRoster })

  const row = playerPanel(alice, 0)
  const devastator = chip(row, ARMY, 'Devastator')
  const tactical = chip(row, ARMY, 'Tactical')
  await expect(row.getByRole('heading', { name: /^Combat Doctrines/ })).toContainText('Round 1')
  await devastator.click()
  await expect(devastator).toHaveAttribute('aria-pressed', 'true')
  await expect(devastator).toHaveAccessibleName('Devastator Doctrine, used in round 1')
  // Another option replaces this round's use, and pressing the pressed one takes it back.
  await tactical.click()
  await expect(tactical).toHaveAttribute('aria-pressed', 'true')
  await expect(tactical).toHaveAccessibleName('Tactical Doctrine, used in round 1')
  await expect(devastator).toHaveAttribute('aria-pressed', 'false')
  await expect(devastator).toHaveAccessibleName('Devastator Doctrine')
  await tactical.click()
  await expect(tactical).toHaveAttribute('aria-pressed', 'false')
  await expect(tactical).toHaveAccessibleName('Tactical Doctrine')
  await devastator.click()
  await expect(devastator).toHaveAccessibleName('Devastator Doctrine, used in round 1')

  // The Captain's Strategic Acumen gives it a line of its own from the start, which the player can't remove.
  await expect(row.getByRole('group', { name: CAPTAIN, exact: true })).toBeVisible()
  await expect(row.getByRole('button', { name: "Remove Captain's Combat Doctrines" })).toHaveCount(0)

  // A line the player adds can be removed until it holds a use; after that the battle keeps it.
  await row.getByRole('button', { name: 'For a unit' }).click()
  await alice.getByRole('menuitem', { name: 'Intercessor Squad', exact: true }).click()
  const remove = row.getByRole('button', { name: "Remove Intercessor Squad's Combat Doctrines" })
  await expect(remove).toBeVisible()
  const assault = chip(row, SQUAD, 'Assault')
  await assault.click()
  await expect(assault).toHaveAccessibleName('Assault Doctrine, used in round 1')
  await expect(remove).toHaveCount(0)
  // The unit's use is its own: the army's stays as it was.
  await expect(devastator).toHaveAttribute('aria-pressed', 'true')

  // The opponent sees the same uses, with nothing to press.
  const read = playerPanel(bob, 0)
  const theirs = chip(read, ARMY, 'Devastator')
  await expect(theirs).toHaveAccessibleName('Devastator Doctrine, used in round 1')
  await expect(theirs).toHaveAttribute('aria-pressed', 'true')
  await expect(theirs).toBeDisabled()
  await expect(chip(read, SQUAD, 'Assault')).toHaveAccessibleName('Assault Doctrine, used in round 1')
  await expect(chip(read, SQUAD, 'Assault')).toBeDisabled()
  await expect(chip(read, CAPTAIN, 'Assault')).toBeDisabled()
  await expect(read.getByRole('button', { name: 'For a unit' })).toHaveCount(0)

  // A datasheet shows the army's latest use, which only the army's player can change there.
  const own = await datasheet(alice, aliceRoster, 'Intercessor Squad')
  await expect(armyRow(own).getByRole('button', { name: 'Devastator Doctrine', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(armyRow(own).getByRole('button', { name: 'Tactical Doctrine', exact: true })).toBeEnabled()
  // The squad's own use this round shows beside the army's, in its own group: Gladius Task Force's Adaptive Strategy
  // where the pinned VS Data records that Stratagem's pick for its target, else one For this unit.
  const squads = own.getByRole('group', {
    name: /^Combat Doctrines: (Adaptive Strategy, Stratagem|Combat Doctrines, this unit only)$/,
  })
  await expect(squads.getByRole('button', { name: 'Assault Doctrine', exact: true })).toHaveAttribute('aria-pressed', 'true')
  const opponents = await datasheet(bob, aliceRoster, 'Intercessor Squad')
  await expect(armyRow(opponents).getByRole('button', { name: 'Devastator Doctrine', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(armyRow(opponents).getByRole('button', { name: 'Tactical Doctrine', exact: true })).toBeDisabled()
})
