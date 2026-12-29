import { readFileSync } from 'node:fs'
import { type Browser, expect, type Page } from '@playwright/test'
import { eq } from 'drizzle-orm'
import { createBattle, startBattle } from '../../../e2e/account'
import type { RosterPick } from '../../../src/core/roster'
import { user } from '../../../src/db/authSchema'
import { connect } from '../../../src/db/database'
import { AccountRepository } from '../../../src/server/accountRepository'
import { ProductOperator } from '../../../src/server/productOperator'
import { ProductRepository } from '../../../src/server/productRepository'
import { rosterRow } from '../../../src/server/rosterPersistence'
import { PREVIEW_ACCOUNTS, PREVIEW_EMAIL, PREVIEW_TOURNAMENT_ROSTERS, PREVIEW_USERS, type PreviewRoster } from '../seedPreview/accounts'
import { assertLegalRosters } from '../seedPreview/snapshots'

type Start = Pick<RosterPick, 'startsIn' | 'embarkedIn'>
type DemoRoster = { id: string; from: string; name: string; email: string; starts?: Record<number, Start> }

const deepStrike: Start = { startsIn: 'deep-strike' }

/** First-place lists of four tournaments under names of their own, so a store picture names no player and no event. */
export const DEMO_ROSTERS = {
  opponent: { id: 'store-tyranids', from: 'preview-top-tyranids', name: 'Endless Tide', email: PREVIEW_USERS.opponent },
  necrons: { id: 'store-necrons', from: 'preview-top-necrons', name: 'Tomb World Rising', email: PREVIEW_EMAIL },
  chaos: { id: 'store-chaos-space-marines', from: 'preview-top-chaos-space-marines', name: 'Iron Pact', email: PREVIEW_EMAIL },
  // Last, so it heads the player's library.
  player: {
    id: 'store-grey-knights',
    from: 'preview-top-grey-knights',
    name: 'Silver Vigil',
    email: PREVIEW_EMAIL,
    // By position in the list: both Strike Squads ride in Razorbacks, one of them held in reserve.
    starts: {
      2: deepStrike,
      4: { embarkedIn: 6 },
      5: { embarkedIn: 7 },
      6: { startsIn: 'strategic-reserves' },
      8: deepStrike,
      9: deepStrike,
      11: { startsIn: 'strategic-reserves' },
    },
  },
} satisfies Record<string, DemoRoster>

/** Saves the lists to the seeded accounts, stopping where a points update has made one illegal. */
export async function saveDemoRosters() {
  const rosters = Object.values<DemoRoster>(DEMO_ROSTERS).map((demo) => {
    const source = PREVIEW_TOURNAMENT_ROSTERS.find(({ id }) => id === demo.from)
    if (!source) throw new Error(`No tournament list ${demo.from}; choose another for ${demo.name}`)
    const picks = source.picks.map((pick, index) => ({ ...pick, ...demo.starts?.[index] }))
    return { email: demo.email, roster: { ...source, id: demo.id, name: demo.name, picks } satisfies PreviewRoster }
  })
  await assertLegalRosters(rosters.map(({ roster }) => roster))
  const { DATABASE_URL } = JSON.parse(readFileSync('data-dev/hosted/services.json', 'utf8')) as { DATABASE_URL: string }
  const database = connect(DATABASE_URL)
  try {
    const repository = new ProductRepository(new AccountRepository(database), new ProductOperator(database))
    for (const { email, roster } of rosters) {
      const [owner] = await database.select({ id: user.id }).from(user).where(eq(user.email, email)).limit(1)
      if (!owner) throw new Error(`No ${email} account; run just dev on a seeded database first`)
      const row = rosterRow({ ...roster, prep: null })
      await repository.saveRoster({ ...row, userId: owner.id, visibility: 'private', source: 'editable', now: Date.now() })
    }
  } finally {
    await database.$client.end({ timeout: 5 })
  }
}

export async function signedInPage(browser: Browser, origin: string, email: string) {
  const account = PREVIEW_ACCOUNTS.find((candidate) => candidate.email === email)!
  const context = await browser.newContext({ baseURL: origin, viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' })
  const data = { email, password: account.password }
  const signedIn = await context.request.post('/api/auth/sign-in/email', { data, headers: { origin } })
  if (!signedIn.ok()) throw new Error(`Signing in failed with HTTP ${signedIn.status()}; run the preview seed first`)
  return context.newPage()
}

async function attach(page: Page, roster: string) {
  const picker = page.getByRole('dialog', { name: /roster$/ })
  await page
    .getByRole('button', { name: /^Choose army/ })
    .first()
    .click()
  await picker.getByPlaceholder('Search rosters…').fill(roster)
  await picker
    .getByRole('button', { name: new RegExp(`^${roster}`) })
    .first()
    .click()
  await expect(picker).toBeHidden({ timeout: 20_000 })
}

/** Two players' battle, played through its own screens to the Movement phase of `round`, so every score in it is one the app allows. */
export async function playDemoBattle(browser: Browser, origin: string, round: number) {
  const [player, opponent] = [
    await signedInPage(browser, origin, PREVIEW_EMAIL),
    await signedInPage(browser, origin, PREVIEW_USERS.opponent),
  ]
  const url = await createBattle(player, { opponent })
  await attach(player, DEMO_ROSTERS.player.name)
  await attach(opponent, DEMO_ROSTERS.opponent.name)
  await startBattle(player)
  const scoreboard = player.locator('[data-scoreboard]').first()
  const deadline = Date.now() + 5 * 60_000
  // The opponent scores nothing more often, so the picture has somebody ahead.
  const answered = { player: 0, opponent: 0 }
  const reached = new RegExp(`Round ${round}\\b[^]*Movement`, 'i')
  while (!reached.test(await scoreboard.innerText())) {
    if (Date.now() > deadline) throw new Error(`The battle never reached round ${round}: ${url}`)
    const moved = (await step(player, () => answered.player++ % 4 !== 3)) || (await step(opponent, () => answered.opponent++ % 2 === 0))
    if (!moved) await player.waitForTimeout(300)
  }
  // What the phase asks as it starts would open over the board, one question after another.
  for (const page of [player, opponent]) {
    let quiet = 0
    while (quiet < 4) {
      quiet = (await step(page, () => false, false)) ? 0 : quiet + 1
      await page.waitForTimeout(500)
    }
  }
  return url
}

const PROMPT_ANSWERS = [
  /^Continue to round/,
  /^(Take|Pass) the turn$/,
  /^End the phase$/,
  /^Draw at random$/,
  /^Keep (hand|all)$/,
  /^Gain \d+ CP$/,
  /^(Continue|Got it|Done|Skip)$/,
]

/** Answers what the player is asked, or ends their phase. False where it is the other player's move. */
async function step(page: Page, scores: () => boolean, endsPhase = true) {
  const press = async (button: ReturnType<Page['getByRole']>) =>
    button
      .click({ timeout: 2_000 })
      .then(() => page.waitForTimeout(400))
      .then(
        () => true,
        () => false,
      )
  const dialog = page.getByRole('dialog').last()
  if (await dialog.isVisible()) {
    for (const card of await dialog.locator('section[data-due]:not([data-answered])').all()) {
      const more = card.getByRole('button', { name: / plus \d+$|^More / }).first()
      const nothing = card.getByRole('button', { name: / scored nothing$/ })
      await press((await more.isVisible()) && scores() ? more : nothing)
    }
    for (const name of PROMPT_ANSWERS) {
      const answer = dialog.getByRole('button', { name }).first()
      if ((await answer.isVisible()) && (await answer.isEnabled())) return press(answer)
    }
    return false
  }
  if (!endsPhase) return false
  const end = page
    .getByRole('button', { name: /^(End the|Pass the turn|Take the turn)/ })
    .and(page.locator(':enabled'))
    .first()
  return (await end.isVisible()) ? press(end) : false
}
