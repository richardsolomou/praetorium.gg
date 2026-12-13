import type { Browser } from '@playwright/test'
import { signUp } from '../e2e/account'
import { productOperator, seedRoster, userIdFor } from '../e2e/storage'

export async function makeFixture(browser: Browser, baseURL: string) {
  const desktop = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 } })
  try {
    const page = await desktop.newPage()
    const { email } = await signUp(page, 'Tab Render Lab')
    const userId = await userIdFor(email)
    const operator = await productOperator()
    const template = await operator.roster('preview-opponent-aeldari')
    if (!template) throw new Error('Missing local roster fixture')
    const rosterIds: string[] = []
    for (let index = 0; index < 25; index++) {
      const { id } = await seedRoster(email, {
        name: `Lab roster ${String(index + 1).padStart(2, '0')}`,
        automaticName: false,
        catalogueId: template.catalogueId,
        detachmentId: template.detachmentId,
        disposition: template.disposition,
        limit: template.limit,
        picks: template.picks,
        now: Date.now() - (24 - index) * 1_000,
      })
      rosterIds.push(id)
    }

    const live = await operator.battleByToken('preview-public-live')
    const finished = await operator.battleByToken('preview-public-finished')
    if (!live || !finished) throw new Error('Missing local battle fixtures')
    const opponentId = live.seats[1]!.id
    const battleTokens: string[] = []
    for (let index = 0; index < 20; index++) {
      const fixture = index < 12 ? finished : live
      let body = JSON.stringify(fixture.log.map(({ command }) => command))
      fixture.seats.forEach(({ id }, at) => (body = body.replaceAll(id, at ? 'PERF_OPPONENT' : userId)))
      const token = crypto.randomUUID()
      await operator.createBattle({
        id: token,
        token,
        userId,
        opponentIds: [opponentId],
        initialCommands: JSON.parse(body.replaceAll('PERF_OPPONENT', opponentId)),
        now: Date.now() - (19 - index) * 60_000,
      })
      battleTokens.push(token)
    }

    await page.goto('/factions')
    const faction = await page.locator('[data-faction="Aeldari"] a[href^="/factions/"]').first().getAttribute('href')
    if (!faction) throw new Error('Aeldari faction link missing')
    const list = `${faction}/datasheets`
    await page.goto(list)
    const links = page.locator(`main a[href^="${list}/"]`)
    await links.first().waitFor()
    const datasheetCount = await links.count()
    const preferred = links.filter({ hasText: /^Wraithknight/i })
    const datasheet = await ((await preferred.count()) ? preferred.first() : links.first()).getAttribute('href')
    if (!datasheet) throw new Error('Datasheet link missing')
    const datasheetName = (await ((await preferred.count()) ? preferred.first() : links.first()).innerText()).split('\n')[0]
    return {
      storageState: await desktop.storageState(),
      roster: `/rosters/${rosterIds.at(-1)}`,
      battle: `/battles/${battleTokens.at(-1)}`,
      faction,
      list,
      datasheet,
      details: { rosters: rosterIds.length, picks: JSON.parse(template.picks).length, battles: battleTokens.length, datasheetCount, datasheetName },
    }
  } finally {
    await desktop.close()
  }
}
