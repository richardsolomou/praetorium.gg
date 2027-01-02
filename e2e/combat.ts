import { expect, type Locator, type Page, type Request, type Route } from '@playwright/test'
import { decodeSimulatorState } from '../src/contracts/simulatorState'
import { chooseUnit, retryUntilVisible } from './account'

declare global {
  interface Window {
    PraetoriumCombatGate?: { pending: (() => void)[]; release: () => void }
  }
}

export function isCombatCalculationRequest(request: Request) {
  const body = request.postData() ?? ''
  // A calculation sends its weapons, and an estimate made while the units load sends the matchup's allocation order.
  return (
    request.url().includes('/_serverFn/') &&
    body.includes('ranged') &&
    body.includes('melee') &&
    (body.includes('weapons') || body.includes('allocation'))
  )
}

export async function holdCombatCalculations(page: Page) {
  const waiting = Promise.withResolvers<void>()
  const hold = async (route: Route) => {
    try {
      if (isCombatCalculationRequest(route.request())) {
        await page.evaluate(() => window.PraetoriumCombatGate?.pending.push(() => {}))
        await waiting.promise
      }
      await route.continue()
    } catch (error) {
      if (!(error instanceof Error) || !error.message.includes('Route is already handled')) throw error
    }
  }
  await page.route('**/_serverFn/**', hold)
  await page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/unbound-method -- Reflect.apply binds the saved method to its worker.
    const original = Worker.prototype.postMessage
    const pending: (() => void)[] = []
    Worker.prototype.postMessage = function (message: unknown, ...args: unknown[]) {
      const send = () => Reflect.apply(original, this, [message, ...args])
      // A matchup settled whole on the device, or one of its phases worked out by itself.
      const calculation =
        message &&
        typeof message === 'object' &&
        ('kind' in message ? message.kind === 'settle' : 'ranged' in message || 'melee' in message)
      if (calculation) pending.push(send)
      else send()
    }
    window.PraetoriumCombatGate = {
      pending,
      release: () => {
        Worker.prototype.postMessage = original
        for (const send of pending) send()
        delete window.PraetoriumCombatGate
      },
    }
  })
  return {
    waitForStart: () => expect.poll(() => page.evaluate(() => window.PraetoriumCombatGate?.pending.length ?? 0)).toBeGreaterThan(0),
    release: async () => {
      waiting.resolve()
      await page.unroute('**/_serverFn/**', hold)
      await page.evaluate(() => window.PraetoriumCombatGate?.release())
    },
  }
}

export async function openCombatControls(scope: Page | Locator) {
  await closeCombatBreakdown(scope)
  for (const selector of ['[data-manual-modifiers]', '[data-combat-buffs]']) {
    for (const details of await scope.locator(selector).all()) {
      if (!(await details.evaluate((element) => (element as HTMLDetailsElement).open))) await details.locator('summary').click()
    }
  }
}

/** Opens the results bar; beside the units everything in it already shows, and there is nothing to press. */
export async function openCombatBreakdown(scope: Page | Locator) {
  await expect(scope.locator('[data-results-summary]')).toBeVisible()
  await pressBreakdown(scope, 'false')
}

async function pressBreakdown(scope: Page | Locator, from: 'true' | 'false') {
  const toggle = scope.locator('[data-breakdown-toggle]')
  if ((await toggle.isVisible()) && (await toggle.getAttribute('aria-expanded')) === from) await toggle.click()
}

export async function chooseCombatUnit(page: Page, side: string, faction: string, name: string) {
  await chooseUnit(page, side, faction, name)
  // A faction's first unit loads its catalogue on the server, which a loaded runner can take past the default wait.
  await expect(page.getByRole('region', { name: side, exact: true }).getByRole('button', { name: 'Loadout', exact: true })).toBeEnabled({
    timeout: 30_000,
  })
  await openCombatControls(page)
}

export async function chooseRosterUnit(page: Page, side: string, roster: string | RegExp, unit?: RegExp) {
  await openRosterList(page, side)
  await page.getByRole('option', { name: roster }).click()
  const listed = page
    .getByRole('listbox')
    .getByRole('option')
    .filter({ hasNotText: /^The whole roster$/ })
  await (unit ? listed.filter({ hasText: unit }) : listed).first().click()
}

export async function compareWholeRoster(page: Page, side: 'Attacker' | 'Defender', roster: string) {
  await openRosterList(page, side)
  await page.getByRole('option', { name: roster, exact: true }).click()
  await page.getByRole('option', { name: 'The whole roster', exact: true }).click()
}

export async function openRosterList(page: Page, side: string) {
  // A side with no unit yet has the way in under its picker; otherwise it heads the picker's own list.
  const direct = page.getByRole('region', { name: side, exact: true }).getByRole('button', { name: 'From a roster', exact: true })
  const picker = page.getByRole('combobox', { name: `${side} unit`, exact: true })
  const fromRoster = page.getByRole('button', { name: /^From a roster/ })
  await expect(picker).toBeVisible()
  await retryUntilVisible(page.getByPlaceholder(/^Search rosters/), async () => {
    if (await direct.isVisible()) return direct.click()
    if (!(await fromRoster.isVisible())) await picker.click()
    await fromRoster.click({ timeout: 2_000 }).catch(() => undefined)
  })
}

export async function combatEstimate(scope: Page | Locator, phase: 'Shooting' | 'Melee') {
  await openCombatControls(scope)
  await openCombatBreakdown(scope)
  return scope.getByRole('region', { name: `${phase} estimate`, includeHidden: true })
}

export async function combatDamage(scope: Page | Locator, phase: 'Shooting' | 'Melee') {
  return (await combatEstimate(scope, phase)).locator('.readout').first()
}

export async function closeCombatBreakdown(scope: Page | Locator) {
  await pressBreakdown(scope, 'true')
}

/** The simulator state the page's address carries, or undefined when it carries none that parses. */
export const simulatorState = (page: Page) => decodeSimulatorState(new URL(page.url()).searchParams.get('s') ?? undefined)

export async function combatSettled(scope: Page | Locator) {
  for (const name of ['Shooting results', 'Melee results', 'Combined estimate'])
    await expect(scope.getByRole('region', { name, exact: true })).toHaveAttribute('aria-busy', 'false')
}
