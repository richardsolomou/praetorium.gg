import { expect, test, type Locator, type Page } from './test'
import { addUnit, desktopContext, playerPanel, retryUntilVisible, seededRoster, setupBattle, signUp, uniqueName } from './account'

const ARMY = 'Combat Doctrines for the army'
/** A unit's own pick on its datasheet, named by the rule that gives it, as "Strategic Acumen, this unit only". */
const OWN = /^Combat Doctrines: .+, this unit only$/

/** An option's chip in a group of the side panel's row, as a screen reader names it: the option, then any rounds it was used in. */
const chip = (row: Locator, group: string, option: string) =>
  row.getByRole('group', { name: group, exact: true }).getByRole('button', { name: new RegExp(`^${option} Doctrine`) })

/** Opens a unit's datasheet from the Space Marines' Units list, at its In battle picks. */
async function inBattle(page: Page, roster: string, unit: string) {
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

/** The army's pick of Combat Doctrines on a unit's datasheet. */
const datasheet = async (page: Page, roster: string, unit: string) =>
  (await inBattle(page, roster, unit)).getByRole('group', { name: 'Combat Doctrines', exact: true })

/**
 * Combat Doctrines is an army-wide pick a battle records round by round: the player's side panel records, replaces and
 * takes back this round's use, a Captain's Strategic Acumen records its own pick on its datasheet, the opponent reads the
 * same uses without changing them, and a datasheet shows the army's latest use in place of any pick the list keeps.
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

  // The Captain's Strategic Acumen is picked on its datasheet, and its pick leaves the army's as it was.
  const captain = await inBattle(alice, aliceRoster, 'Captain')
  const assault = captain.getByRole('group', { name: OWN }).getByRole('button', { name: 'Assault Doctrine', exact: true })
  await assault.click()
  await expect(assault).toHaveAttribute('aria-pressed', 'true')
  await expect(
    captain.getByRole('group', { name: 'Combat Doctrines', exact: true }).getByRole('button', { name: 'Devastator Doctrine', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true')

  // The opponent sees the same uses, with nothing to press.
  const read = playerPanel(bob, 0)
  const theirs = chip(read, ARMY, 'Devastator')
  await expect(theirs).toHaveAccessibleName('Devastator Doctrine, used in round 1')
  await expect(theirs).toHaveAttribute('aria-pressed', 'true')
  await expect(theirs).toBeDisabled()
  const theirAcumen = (await inBattle(bob, aliceRoster, 'Captain')).getByRole('group', { name: OWN })
  await expect(theirAcumen.getByRole('button', { name: 'Assault Doctrine', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(theirAcumen.getByRole('button', { name: 'Assault Doctrine', exact: true })).toBeDisabled()

  // A datasheet shows the army's latest use, which only the army's player can change there.
  const own = await datasheet(alice, aliceRoster, 'Intercessor Squad')
  await expect(own.getByRole('button', { name: 'Devastator Doctrine', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(own.getByRole('button', { name: 'Tactical Doctrine', exact: true })).toBeEnabled()
  const opponents = await datasheet(bob, aliceRoster, 'Intercessor Squad')
  await expect(opponents.getByRole('button', { name: 'Devastator Doctrine', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(opponents.getByRole('button', { name: 'Tactical Doctrine', exact: true })).toBeDisabled()
})
