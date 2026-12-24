import { expect, test, type Locator, type Page } from './test'
import { recordEvents, stubSupport } from './telemetry.harness'
import {
  addUnit,
  createRoster as newRoster,
  retryUntilVisible,
  signInAsPreview,
  signUp,
  uniqueName,
  visitorSetup,
  waitForRosterSave,
  chooseFaction,
  isRosterSave,
  PHONE,
} from './account'
import { add, attach, expectInsideHorizontalBounds, expectNoHorizontalOverflow } from './builder.harness'
import { chooseCombatUnit } from './combat'
import { screenshot } from './screenshots'
import manifest from '../package.json' with { type: 'json' }
import { encodeSimulatorState } from '../src/contracts/simulatorState'

async function openRostersToImport(page: Page, name: string) {
  await signUp(page, uniqueName(name))
  await page.goto('/rosters')
  // Pressing Import before hydration does nothing.
  await page.waitForLoadState('networkidle')
  await page.getByRole('button', { name: 'Import roster', exact: true }).waitFor()
  return recordEvents(page)
}

test.use({ serviceWorkers: 'block' })

test('apps reports assistant and store handoffs without their URLs', async ({ page }) => {
  await page.context().grantPermissions(['clipboard-write'])
  await page.goto('/apps')
  await page.waitForLoadState('networkidle')
  const events = await recordEvents(page)
  await page.getByRole('button', { name: 'Copy address', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Address copied', exact: true })).toBeVisible()
  await page.evaluate(() => {
    document.addEventListener('click', (event) => {
      if (event.target instanceof Element && event.target.closest('a[target="_blank"]')) event.preventDefault()
    })
  })
  await page.getByRole('link', { name: 'Download on the App Store' }).click()
  await page.getByRole('link', { name: 'Use in ChatGPT' }).click()
  await page.getByRole('link', { name: 'Add to Claude' }).click()
  await page.getByRole('link', { name: 'Get it on Google Play' }).click()
  await expect
    .poll(() => events.filter(({ name }) => name === 'mcp_address_copied' || name === 'app_link_opened'))
    .toEqual([
      { name: 'mcp_address_copied', properties: {} },
      { name: 'app_link_opened', properties: { destination: 'app-store' } },
      { name: 'app_link_opened', properties: { destination: 'chatgpt' } },
      { name: 'app_link_opened', properties: { destination: 'claude' } },
      { name: 'app_link_opened', properties: { destination: 'google-play' } },
    ])
})

test('search reports empty results, dismissal, and successful selection without the query', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Search Praetorium' }).waitFor()
  const events = await recordEvents(page)
  const search = page.getByPlaceholder('Search everything…')
  await retryUntilVisible(search, () => page.getByRole('button', { name: 'Search Praetorium' }).click())
  await search.fill('private query zzzxyz987')
  await expect
    .poll(() => events.filter((event) => event.name === 'global_search_completed'))
    .toEqual([{ name: 'global_search_completed', properties: { outcome: 'success', result_count: 0 } }])
  await page.keyboard.press('Escape')
  await expect
    .poll(() => events.findLast((event) => event.name === 'global_search_closed'))
    .toEqual({
      name: 'global_search_closed',
      properties: { selected: false, has_query: true, search_started: true, result_count: 0, pending: false, failed: false },
    })
  await page.getByRole('button', { name: 'Search Praetorium' }).click()
  await page.getByPlaceholder('Search everything…').fill('Factions')
  await expect.poll(() => events.filter((event) => event.name === 'global_search_completed').length).toBe(2)
  await page.getByRole('option', { name: 'Factions Datasheets and detachment references', exact: true }).click()
  await expect.poll(() => events.findLast((event) => event.name === 'global_search_closed')?.properties.selected).toBe(true)
  expect(JSON.stringify(events)).not.toContain('private query')
})

test('search intent requires a usable query and survives clearing it without recording its contents', async ({ page }) => {
  await page.goto('/')
  const events = await recordEvents(page)
  const search = page.getByPlaceholder('Search everything…')
  const open = () => retryUntilVisible(search, () => page.getByRole('button', { name: 'Search Praetorium' }).click())
  const dismiss = async () => {
    await page.keyboard.press('Escape')
    await expect(search).not.toBeVisible()
  }
  const started = () => events.filter((event) => event.name === 'global_search_started')
  const closed = () => events.filter((event) => event.name === 'global_search_closed')
  await open()
  await dismiss()
  await expect.poll(() => closed().at(-1)?.properties.search_started).toBe(false)
  await open()
  await search.fill(' a ')
  await dismiss()
  await expect.poll(() => closed().length).toBe(2)
  expect(started()).toEqual([])
  await open()
  await search.fill('private search')
  await expect.poll(started).toEqual([{ name: 'global_search_started', properties: {} }])
  await search.fill('')
  await search.fill('Factions')
  await expect(page.getByRole('option', { name: 'Factions Datasheets and detachment references', exact: true })).toBeVisible()
  await search.fill('')
  await dismiss()
  await expect.poll(() => closed().at(-1)?.properties).toMatchObject({ has_query: false, search_started: true, selected: false })
  expect(started()).toHaveLength(1)
  await open()
  await search.fill('Factions')
  await expect.poll(started).toHaveLength(2)
  await page.getByRole('option', { name: 'Factions Datasheets and detachment references', exact: true }).click()
  await expect.poll(() => events.find((event) => event.name === 'global_search_result_opened')?.properties.search_started).toBe(true)
  await expect(page).toHaveURL('/factions')
  await expect(page.getByRole('heading', { name: 'Factions', exact: true })).toBeVisible()
  // The picked result's palette is still animating out, and reopening onto it would skip the click.
  await expect(search).not.toBeVisible()
  await open()
  await search.fill('private search')
  await expect.poll(started).toHaveLength(3)
  await search.fill('')
  await page
    .getByRole('region', { name: 'Recent' })
    .getByRole('button', { name: /^Factions / })
    .click()
  await expect
    .poll(() =>
      events
        .filter((event) => event.name === 'global_search_result_opened')
        .map(({ properties }) => ({ recent: properties.recent, search_started: properties.search_started })),
    )
    .toEqual([
      { recent: false, search_started: true },
      { recent: true, search_started: true },
    ])
  await expect(search).not.toBeVisible()
  expect(JSON.stringify(events)).not.toMatch(/private search|Factions/)
})

test('a failed search reports an error rather than a successful empty search', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Search Praetorium' }).waitFor()
  const events = await recordEvents(page)
  await page.route('**/_serverFn/**', (route) => route.abort())
  const search = page.getByPlaceholder('Search everything…')
  await retryUntilVisible(search, () => page.getByRole('button', { name: 'Search Praetorium' }).click())
  await search.fill('Necrons')
  await expect
    .poll(() => events.filter((event) => event.name === 'global_search_completed'))
    .toEqual([{ name: 'global_search_completed', properties: { outcome: 'error', result_count: 0 } }])
  await page.keyboard.press('Escape')
  // Other reads on the page fail too and report themselves, so the last event need not be this one.
  await expect.poll(() => events.findLast((event) => event.name === 'global_search_closed')?.properties.failed).toBe(true)
})

test('each failed import reports only its reason and format, and a matched import reports review only for unmatched entries', async ({
  page,
}) => {
  const events = await openRostersToImport(page, 'Import analytics')
  // The automatic report goes to the administrators by email, never to analytics.
  const reports: string[] = []
  page.on('request', (request) => {
    const body = request.postData()
    if (request.url().includes('/_serverFn/') && body?.includes('Automatic report:')) reports.push(body)
  })
  const dialog = page.getByRole('dialog', { name: 'Import roster', exact: true })
  /** Submits `text` from a fresh import dialog, recording only the events it reports. */
  const importText = async (text: string) => {
    if (await dialog.isVisible()) {
      await page.keyboard.press('Escape')
      await expect(dialog).toBeHidden()
    }
    events.length = 0
    await page.getByRole('button', { name: 'Import roster', exact: true }).click()
    await page.getByLabel('Roster text').fill(text)
    await page.getByRole('button', { name: 'Import pasted roster' }).click()
  }

  await importText('private unmatched roster')
  await expect
    .poll(() => events)
    .toEqual([
      { name: 'roster_import_started', properties: { input: 'text' } },
      { name: 'roster_import_submitted', properties: { input: 'text' } },
      {
        name: 'roster_import_failed',
        properties: { reason: 'catalogue_unmatched', input: 'text', format: 'unrecognized' },
      },
    ])
  await expect
    .poll(() => reports)
    .toEqual([
      expect.stringMatching(
        /Automatic report: roster import failed \(no faction matched\) from pasted text\.[\s\S]*private unmatched roster/,
      ),
    ])

  // A New Recruit link that cannot be opened asks for the exported text and reports no list contents.
  await importText('https://www.newrecruit.eu/app/list/AbC123xyz')
  await expect(page.getByText('export the list as text and paste the text here.')).toBeVisible()
  await expect
    .poll(() => events)
    .toEqual([
      { name: 'roster_import_started', properties: { input: 'text' } },
      { name: 'roster_import_submitted', properties: { input: 'text' } },
      { name: 'roster_import_failed', properties: { reason: 'share_link', input: 'text', format: 'newrecruit' } },
    ])

  // A Listhammer link asks for the list text and sends no automatic report.
  await importText('https://listhammer.info/list/a1b2c3')
  await expect(
    page.getByText("Listhammer links can't be read. Open the list on Listhammer, copy its text, and paste that here.", { exact: true }),
  ).toBeVisible()
  await expect
    .poll(() => events)
    .toEqual([
      { name: 'roster_import_started', properties: { input: 'text' } },
      { name: 'roster_import_submitted', properties: { input: 'text' } },
      { name: 'roster_import_failed', properties: { reason: 'share_link', input: 'text', format: 'listhammer' } },
    ])
  expect(reports).toHaveLength(1)

  // A pasted roster file asks for the exported text and reports only its format.
  await importText('<?xml version="1.0"?>\n<roster name="Private roster file">')
  await expect(page.getByText('That looks like a .ros roster file')).toBeVisible()
  await expect
    .poll(() => events)
    .toEqual([
      { name: 'roster_import_started', properties: { input: 'text' } },
      { name: 'roster_import_submitted', properties: { input: 'text' } },
      { name: 'roster_import_failed', properties: { reason: 'structured_file', input: 'text', format: 'ros' } },
    ])

  await importText(`Private imported army (2000 Points)

Necrons
Awakened Dynasty
Strike Force (2,000 Points)

CHARACTER

Technomancer (70 Points)
  • Warlord

OTHER DATASHEETS

Private unknown unit (100 Points)
  • 1x Private weapon

Exported with BattleBase, Data Version: v20260812`)
  await expect
    .poll(() => events.filter((event) => event.name === 'roster_import_review_required'))
    .toEqual([{ name: 'roster_import_review_required', properties: { missing_count: 1, unplaced_count: 0 } }])
})

test('a connected legacy shell import reports saving only after the write succeeds, including a retry', async ({ page }) => {
  await page.addInitScript(() => {
    window.PraetoriumNative = { bridgeVersion: 3, capabilities: [] }
  })
  const events = await openRostersToImport(page, 'Import retry analytics')
  await page.route('**/_serverFn/**', (route) =>
    isRosterSave(route.request()) ? route.fulfill({ status: 503, body: 'save unavailable' }) : route.continue(),
  )
  await page.getByRole('button', { name: 'Import roster', exact: true }).click()
  await page.getByLabel('Roster text').fill(`Private imported army (2000 Points)

Necrons
Awakened Dynasty
Strike Force (2,000 Points)

CHARACTER

Technomancer (70 Points)
  • Warlord

Exported with BattleBase, Data Version: v20260812`)
  await page.getByRole('button', { name: 'Import pasted roster' }).click()
  await page.getByRole('dialog', { name: 'Import roster', exact: true }).getByRole('button', { name: 'Import roster', exact: true }).click()
  await expect.poll(() => events.at(-1)).toEqual({ name: 'roster_import_save_failed', properties: { reason: 'request' } })
  expect(events.filter((event) => event.name === 'roster_import_saved')).toEqual([])
  await page.unroute('**/_serverFn/**')
  await page.getByRole('dialog', { name: 'Import roster', exact: true }).getByRole('button', { name: 'Import roster', exact: true }).click()
  await expect
    .poll(() => events.filter((event) => event.name === 'roster_import_saved'))
    .toEqual([{ name: 'roster_import_saved', properties: { source: 'battlebase', pick_count: 1 } }])
  expect(JSON.stringify(events)).not.toContain('Private imported army')
  expect(events.filter((event) => event.name === 'roster_import_review_required')).toEqual([])
})

test('building reports embarks, the roster layout and menu choices without naming units', async ({ page }) => {
  test.setTimeout(240_000)
  await signUp(page, uniqueName('Embark telemetry'))
  await newRoster(page, { faction: 'Space Marines', detachment: /Gladius Task Force/ })
  for (const name of ['Intercessor Squad', 'Rhino', 'Captain']) await addUnit(page, name)
  await attach(page, 'Captain', 'Intercessor Squad')
  const events = await recordEvents(page)

  const bar = page.getByRole('region', { name: 'Intercessor Squad', exact: true }).locator('[data-unit-actions]')
  await bar.getByRole('button', { name: 'Embark unit in transport: Intercessor Squad', exact: true }).click()
  await waitForRosterSave(
    page,
    () => page.getByRole('menuitem', { name: 'Embark Intercessor Squad in Rhino', exact: true }).click(),
    'embarkedIn',
  )
  await waitForRosterSave(page, () => bar.getByRole('button', { name: 'Remove', exact: true }).click(), 'embarkedIn')
  await page.getByRole('button', { name: 'Roster actions' }).click()
  await page.getByRole('menuitemcheckbox', { name: 'Group attached units' }).click()
  await page.getByRole('button', { name: 'Roster actions' }).click()
  await page.getByRole('menuitemcheckbox', { name: 'Show as list' }).click()
  await page.getByRole('button', { name: 'Roster actions' }).click()
  await page.getByRole('menuitem', { name: 'Edit roster setup', exact: true }).click()
  await page.keyboard.press('Escape')

  await expect
    .poll(() => events.filter((event) => /^roster_(embark|arrangement|layout|setup)_/.test(event.name)))
    .toEqual([
      { name: 'roster_embark_updated', properties: { embarked: true } },
      { name: 'roster_embark_updated', properties: { embarked: false } },
      { name: 'roster_arrangement_changed', properties: { arrangement: 'role' } },
      { name: 'roster_layout_changed', properties: { layout: 'list' } },
      { name: 'roster_setup_opened', properties: {} },
    ])
})

test('cancelled creation forms report intent without submissions, and opening the simulator reports its source', async ({ page }) => {
  await signUp(page, uniqueName('Feature analytics'))
  await page.goto('/rosters')
  await page.getByRole('button', { name: 'New roster', exact: true }).waitFor()
  const events = await recordEvents(page)
  const createRoster = page.getByRole('dialog', { name: 'Create roster' })
  await retryUntilVisible(createRoster, () => page.getByRole('button', { name: 'New roster', exact: true }).click())
  await createRoster.getByRole('button', { name: 'Cancel', exact: true }).click()
  await page.locator('[data-web-app-chrome]').getByRole('link', { name: 'Tournaments', exact: true }).click()
  await page.getByRole('button', { name: 'New tournament', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click()
  await page.locator('[data-web-app-chrome]').getByRole('link', { name: 'Simulator', exact: true }).click()
  await expect
    .poll(() => events.filter((event) => event.name.includes('_creation_') || event.name === 'combat_simulator_opened'))
    .toEqual([
      { name: 'roster_creation_started', properties: {} },
      { name: 'sealed_event_creation_started', properties: {} },
      { name: 'combat_simulator_opened', properties: { source: 'standalone' } },
    ])
})

test('a wrong password reports invalid credentials without the email', async ({ page }) => {
  const { email } = await signUp(page, uniqueName('Wrong password'))
  await page.context().clearCookies()
  await page.goto('/sign-in')
  await page.waitForLoadState('networkidle')
  const events = await recordEvents(page)
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill('a-wrong-password')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect
    .poll(() => events.filter((event) => event.name === 'account_authentication_failed'))
    .toEqual([{ name: 'account_authentication_failed', properties: { method: 'email', action: 'sign_in', reason: 'invalid_credentials' } }])
})

test('a page that fails to load reports one exception from the error page', async ({ page }) => {
  await page.route(/\/assets\/simulator-[^/]+\.js$/, (route) =>
    route.fulfill({ contentType: 'text/javascript', body: "throw new Error('Simulator failed to load')" }),
  )
  await page.goto('/')
  const simulator = page.locator('[data-web-app-chrome]').getByRole('link', { name: 'Simulator', exact: true })
  // A link pressed before hydration loads a new document that the recorder does not observe; the search button answers only after it.
  const search = page.getByPlaceholder('Search everything…')
  await retryUntilVisible(search, () => page.getByRole('button', { name: 'Search Praetorium' }).click())
  await page.keyboard.press('Escape')
  await expect(search).toBeHidden()
  const events = await recordEvents(page)
  await simulator.click()
  await expect(page.getByRole('heading', { name: 'Something went wrong' })).toBeVisible()
  await expect
    .poll(() => events.filter((event) => event.name === '$exception'))
    .toEqual([{ name: '$exception', properties: { message: 'Simulator failed to load', operation: 'route' } }])
})

test('a datasheet reader who starts a roster or the simulator is attributed to the reference page', async ({ page }) => {
  await page.goto('/factions/necrons/datasheets/imotekh-the-stormlord')
  await page.waitForLoadState('networkidle')
  const events = await recordEvents(page)
  await page.getByRole('button', { name: 'Add to roster', exact: true }).click()
  const setup = page.getByRole('dialog', { name: 'Create roster' })
  await setup.getByRole('button', { name: 'Select Awakened Dynasty' }).click()
  await setup.getByRole('group', { name: 'Force disposition' }).getByRole('button', { name: 'Take and Hold' }).click()
  await setup.getByRole('button', { name: 'Create roster' }).click()
  await expect
    .poll(() =>
      events.filter((event) =>
        ['roster_add_started', 'roster_creation_started', 'guest_roster_started', 'roster_unit_added'].includes(event.name),
      ),
    )
    .toEqual([
      { name: 'roster_add_started', properties: { reference: 'datasheet' } },
      { name: 'roster_creation_started', properties: { reference: 'datasheet' } },
      { name: 'guest_roster_started', properties: { limit: 2000, detachment_count: 1, reference: 'datasheet' } },
      { name: 'roster_unit_added', properties: { unit_count: 1, reference: 'datasheet' } },
    ])
  await page.goBack()
  await page.getByRole('button', { name: 'Simulate' }).click()
  await page.getByRole('menuitem', { name: 'As attacker' }).click()
  await expect
    .poll(() => events.filter((event) => event.name === 'combat_simulator_opened'))
    .toEqual([{ name: 'combat_simulator_opened', properties: { source: 'standalone', reference: 'datasheet' } }])
})

for (const [reference, path, signedIn, width] of [
  ['mission-pack', '/missions/chapter-approved-2026-2027', false, 390],
  ['mission-matchup', '/missions/chapter-approved-2026-2027/matchups/take-and-hold/disruption', true, 1440],
] as const) {
  test(`${reference} attributes setup and creation after clearing the handoff URL`, async ({ page }) => {
    if (signedIn) await signUp(page, uniqueName('Mission reference'))
    await page.setViewportSize({ width, height: 900 })
    await page.goto(path)
    await page.waitForLoadState('networkidle')
    const events = await recordEvents(page)
    const setup = page.getByRole('dialog', { name: 'Create roster' })
    await page.getByRole('link', { name: 'Build a roster', exact: true }).click()
    await expect(setup).toBeVisible()
    await expect(page).toHaveURL(/\/rosters$/)
    await chooseFaction(setup, 'Necrons')
    await setup.getByRole('button', { name: 'Select Awakened Dynasty' }).click()
    await setup.getByRole('group', { name: 'Force disposition' }).getByRole('button', { name: 'Take and Hold' }).click()
    await screenshot(page, `${reference}-setup.png`)
    await setup.getByRole('button', { name: 'Create roster', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Add your first unit', exact: true })).toBeVisible()
    if (width < 768) await page.getByRole('button', { name: 'Add units', exact: true }).click()
    await expect(page.getByLabel('Add a unit')).toBeVisible()
    if (signedIn) await addUnit(page, 'Necron Warriors')
    else {
      await add(page, 'Necron Warriors')
      await expect
        .poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('praetorium.guest-draft') ?? '{}').draft?.picks.length))
        .toBe(1)
    }
    await expect
      .poll(() =>
        events.filter((event) =>
          ['roster_creation_started', 'roster_creation_submitted', 'guest_roster_started', 'roster_unit_added'].includes(event.name),
        ),
      )
      .toEqual([
        { name: 'roster_creation_started', properties: { reference } },
        signedIn
          ? { name: 'roster_creation_submitted', properties: { reference } }
          : { name: 'guest_roster_started', properties: { reference, limit: 2000, detachment_count: 1 } },
        { name: 'roster_unit_added', properties: { unit_count: 1 } },
      ])
    await page.reload()
    await expect(page.locator('[data-unit="Necron Warriors"]')).toHaveCount(1)
  })
}

test('cancelling a mission setup does not attribute a later generic setup to it', async ({ page }) => {
  await page.goto('/missions/chapter-approved-2026-2027')
  await page.waitForLoadState('networkidle')
  const events = await recordEvents(page)
  await page.getByRole('link', { name: 'Build a roster', exact: true }).click()
  const setup = page.getByRole('dialog', { name: 'Create roster' })
  await setup.getByRole('button', { name: 'Cancel', exact: true }).click()
  await page.getByRole('button', { name: 'New roster', exact: true }).click()
  await expect(setup).toBeVisible()
  await expect
    .poll(() => events.filter((event) => event.name === 'roster_creation_started'))
    .toEqual([
      { name: 'roster_creation_started', properties: { reference: 'mission-pack' } },
      { name: 'roster_creation_started', properties: {} },
    ])
})

test('a guest save attempt reports the fielded units of the current draft', async ({ page }) => {
  const setup = await visitorSetup(page)
  await chooseFaction(setup, 'Necrons')
  await setup.getByRole('button', { name: 'Select Awakened Dynasty' }).click()
  await setup.getByRole('group', { name: 'Force disposition' }).getByRole('button', { name: 'Take and Hold' }).click()
  const events = await recordEvents(page)
  await setup.getByRole('button', { name: 'Create roster' }).click()
  await expect(page.getByLabel('Add a unit')).toBeVisible()
  const save = page.getByRole('button', { name: 'Save roster', exact: true })
  await expect(save).toBeDisabled()
  await add(page, 'Necron Warriors')
  await save.click()
  await expect
    .poll(() => events.filter((event) => event.name === 'guest_roster_save_started'))
    .toEqual([{ name: 'guest_roster_save_started', properties: { unit_count: 1 } }])
  await expect
    .poll(() => events.filter((event) => event.name === 'guest_roster_save_gate_viewed'))
    .toEqual([{ name: 'guest_roster_save_gate_viewed', properties: { unit_count: 1, action: 'create' } }])
  await page.getByRole('button', { name: 'Create account and save roster', exact: true }).click()
  await expect
    .poll(() => events.filter((event) => event.name === 'guest_roster_save_validation_failed').map((event) => event.properties.field))
    .toEqual(['name', 'email', 'password'])
  expect(events.filter((event) => event.name === 'account_authentication_started')).toEqual([])
  await page.getByRole('button', { name: 'I already have an account', exact: true }).click()
  await expect.poll(() => events.filter((event) => event.name === 'guest_roster_save_gate_viewed').length).toBe(1)
  await page.getByRole('link', { name: 'Back to your roster', exact: true }).click()
  await expect(page.locator('[data-unit="Necron Warriors"]').first()).toBeVisible()
  expect(events.filter((event) => event.name === 'guest_roster_save_gate_interacted').map((event) => event.properties.action)).toEqual([
    'switch_to_sign_in',
    'return_to_draft',
  ])
})

test('simulator setup checkpoints carry no unit contents', { tag: '@catalogue' }, async ({ page }) => {
  await page.goto('/simulator')
  await page.waitForLoadState('networkidle')
  const events = await recordEvents(page)
  await chooseCombatUnit(page, 'Attacker', 'Space Marines', 'Intercessor Squad')
  await expect
    .poll(() => events.filter((event) => event.name === 'combat_simulator_setup_progressed'))
    .toEqual([{ name: 'combat_simulator_setup_progressed', properties: { source: 'standalone', step: 'attacker_selected' } }])
  await chooseCombatUnit(page, 'Defender', 'Necrons', 'Necron Warriors')
  await expect
    .poll(() => events.filter((event) => event.name === 'combat_simulator_setup_progressed'))
    .toEqual([
      { name: 'combat_simulator_setup_progressed', properties: { source: 'standalone', step: 'attacker_selected' } },
      { name: 'combat_simulator_setup_progressed', properties: { source: 'standalone', step: 'defender_selected' } },
      { name: 'combat_simulator_setup_progressed', properties: { source: 'standalone', step: 'ready' } },
    ])
  await page.getByRole('button', { name: 'More attacker models', exact: true }).click()
  await expect(page.getByLabel('Attacker models', { exact: true })).toHaveText('10')
  expect(events.filter((event) => event.name === 'combat_simulator_setup_progressed')).toHaveLength(3)
  expect(JSON.stringify(events)).not.toMatch(/Intercessor|Warrior|catalogueId|entryId/)
})

test('example and recent matchup entry actions are attributed without their contents', { tag: '@catalogue' }, async ({ page }) => {
  await signUp(page, uniqueName('Recent simulations'))
  await page.goto('/simulator')
  await page.waitForLoadState('networkidle')
  const events = await recordEvents(page)
  await page.getByRole('button', { name: 'Try an example', exact: true }).click()
  const recent = page.getByRole('region', { name: 'Recent simulations', exact: true })
  const link = recent.getByRole('link', { name: 'Intercessor Squad + Captain + Lieutenant vs Lychguard + Overlord', exact: true })
  await expect(link).toBeVisible()
  await link.click()
  await expect
    .poll(() => events.filter((event) => ['combat_simulator_example_started', 'combat_simulator_recent_opened'].includes(event.name)))
    .toEqual([
      { name: 'combat_simulator_example_started', properties: {} },
      { name: 'combat_simulator_recent_opened', properties: { surface: 'simulator' } },
    ])
  expect(JSON.stringify(events)).not.toMatch(/Intercessor|Warrior|catalogueId|entryId/)
})

const SCREENSHOT = {
  name: 'screenshot.png',
  mimeType: 'image/png',
  buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'),
}
const SCREENSHOT_LINE = /\nScreenshot: (http:\/\/[^/]+\/api\/feedback-screenshots\/[0-9a-f-]{36})$/

/** Opens the factions page with the support service stubbed, once the page answers. */
async function supportOnFactions(page: Page, earlier = 0) {
  await page.goto('/factions')
  await page.getByRole('button', { name: 'Search Praetorium' }).waitFor()
  return stubSupport(page, earlier)
}

async function openFeedback(page: Page) {
  const dialog = page.getByRole('dialog', { name: 'Send feedback' })
  await retryUntilVisible(dialog, () =>
    page
      .getByRole('button', { name: /^Send feedback/ })
      .filter({ visible: true })
      .click(),
  )
  return dialog
}

const messageBox = (dialog: Locator) => dialog.getByLabel('Message', { exact: true })

test('a guest sends feedback, reads the reply and answers it', async ({ page }) => {
  const support = await supportOnFactions(page)
  const dialog = await openFeedback(page)
  await dialog.getByRole('button', { name: 'An idea' }).click()
  await messageBox(dialog).fill('  Group factions by alliance  ')
  await dialog.getByLabel('Email for a reply (optional)').fill('guest@example.com')
  await dialog.getByLabel('Attach screenshot').setInputFiles(SCREENSHOT)
  await expect(dialog.getByRole('img', { name: 'Attached screenshot' })).toBeVisible()
  await dialog.getByRole('button', { name: 'Send feedback', exact: true }).click()

  // Sending confirms in the same panel, over the page the player was on.
  const panel = page.getByRole('dialog')
  await expect(panel.getByRole('heading', { name: 'Thanks, it’s sent' })).toBeVisible()
  await expect(panel).toContainText('and we will email you')
  await expect(page).toHaveURL(/\/factions$/)
  const [ticket] = await support.tickets()
  const opening = ticket.messages[0].content
  expect(opening).toMatch(/^Group factions by alliance\n\nIdea · Praetorium \d+\.\d+\.\d+\nScreenshot: /)
  const attached = await page.request.get(SCREENSHOT_LINE.exec(opening)![1])
  expect(attached.status()).toBe(401)

  await support.reply(ticket.id, 'Done in the next release')
  await panel.getByRole('button', { name: 'View conversation' }).click()
  const conversation = panel.getByRole('region', { name: 'Conversation' })
  await expect(conversation.getByText('Done in the next release')).toBeVisible()
  await expect(conversation.getByText('Internal note')).toHaveCount(0)
  await conversation.getByLabel('Reply').fill('Thanks!')
  await conversation.getByRole('button', { name: 'Send reply' }).click()
  await expect(conversation.getByText('Thanks!')).toBeVisible()
  expect(
    (await support.tickets())[0].messages.filter((message) => message.author_type === 'customer').map((message) => message.content),
  ).toEqual([opening, 'Thanks!'])
})

test('a message being written stays when earlier conversations load behind it', async ({ page }) => {
  await page.goto('/factions')
  await page.getByRole('button', { name: 'Search Praetorium' }).waitFor()
  // Support has not answered yet, so there are no conversations to link to.
  const dialog = await openFeedback(page)
  await messageBox(dialog).fill('The picker will not scroll')
  await stubSupport(page, 1)

  await expect(dialog.getByRole('button', { name: 'Your conversations' })).toBeVisible()
  await expect(messageBox(dialog)).toHaveValue('The picker will not scroll')
})

test('an unread reply marks send feedback until the player reads it', async ({ page }) => {
  const support = await supportOnFactions(page)
  const dialog = await openFeedback(page)
  await messageBox(dialog).fill('The picker will not scroll')
  await dialog.getByRole('button', { name: 'Send feedback', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  // The reply comes once the app has read the conversation without it. Sent sooner, it could show between the check and the
  // press below, and that press would open the reply and mark it read.
  await openFeedback(page)
  await expect(dialog.getByRole('button', { name: 'Your conversations' })).toBeVisible()
  const [ticket] = await support.tickets()
  await support.reply(ticket.id, 'Fixed, thanks')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)

  // Opening feedback rereads the list once it is stale, and send feedback then leads to the reply. The open dialog
  // hides the rest of the page from the accessibility tree, and its own Send feedback stays on screen while it fades
  // out, so it is gone before the label is read or the rail pressed again.
  const sendFeedback = page.getByRole('button', { name: /^Send feedback/ }).filter({ visible: true })
  await retryUntilVisible(page.getByRole('button', { name: 'Send feedback, 1 new reply' }).filter({ visible: true }), async () => {
    await sendFeedback.click()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
  })
  await sendFeedback.click()
  await expect(page.getByRole('region', { name: 'Conversation' }).getByText('Fixed, thanks')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(sendFeedback).toHaveAccessibleName('Send feedback')
})

test('a long feedback history loads page by page as the player scrolls it', async ({ page }) => {
  await supportOnFactions(page, 45)
  const all = page.getByRole('dialog').getByRole('button', { name: 'Your conversations' })
  await retryUntilVisible(all, () =>
    page
      .getByRole('button', { name: /^Send feedback/ })
      .filter({ visible: true })
      .click(),
  )
  await all.click()

  const list = page.getByRole('dialog').getByRole('navigation', { name: 'Conversations' })
  const conversation = (subject: string) => list.getByRole('button').filter({ has: page.getByText(subject, { exact: true }) })
  await expect(conversation('Feedback 45')).toBeVisible()
  // Only the rows in view are rendered: fewer than the first page of 20, and not the oldest until the list reaches it.
  expect(await list.getByRole('button').count()).toBeLessThan(20)
  await expect(conversation('Feedback 1')).toHaveCount(0)
  await expect(async () => {
    await list.evaluate((element) => element.parentElement!.scrollTo({ top: element.parentElement!.scrollHeight }))
    await expect(conversation('Feedback 1')).toBeVisible({ timeout: 500 })
  }).toPass()
  await conversation('Feedback 1').click()
  await expect(page.getByRole('region', { name: 'Conversation' }).getByText('Feedback 1', { exact: true })).toBeVisible()
})

test('a reply appears in an open conversation without reloading it', async ({ page }) => {
  const support = await supportOnFactions(page)
  const dialog = await openFeedback(page)
  await messageBox(dialog).fill('Missions page is slow')
  await dialog.getByRole('button', { name: 'Send feedback', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'View conversation' }).click()
  const conversation = page.getByRole('region', { name: 'Conversation' })
  await expect(conversation.getByText('Missions page is slow')).toBeVisible()

  const [ticket] = await support.tickets()
  await support.reply(ticket.id, 'Looking into it')
  await expect(conversation.getByText('Looking into it')).toBeVisible({ timeout: 15_000 })
})

type SeededMessage = { content: string; author_type: 'customer' | 'human' }

/** Opens a conversation stubbed Support already holds, so a test reads its messages without waiting on a reply poll. */
async function openSeededConversation(page: Page, messages: SeededMessage[]) {
  const id = await page.evaluate((seeded) => {
    const ticket = crypto.randomUUID()
    const created_at = new Date().toISOString()
    const { tickets } = (window as unknown as { support: { tickets: unknown[] } }).support
    tickets.unshift({
      id: ticket,
      status: 'pending',
      unread: 0,
      messages: seeded.map((message) => ({ id: crypto.randomUUID(), created_at, is_private: false, ...message })),
    })
    return ticket
  }, messages)
  await page.evaluate((ticket) => {
    history.pushState({}, '', `/support?conversation=${ticket}`)
    dispatchEvent(new PopStateEvent('popstate'))
  }, id)
  const panel = page.getByRole('dialog')
  return { panel, conversation: panel.getByRole('region', { name: 'Conversation' }) }
}

test('an assistant’s report opens its simulator matchup from a chip', async ({ page }) => {
  await supportOnFactions(page)
  const intercessors = {
    catalogueId: 'e0af-67df-9d63-8fb7',
    pick: { catalogueId: 'e0af-67df-9d63-8fb7', entryId: '85b1-eb9a-17a6-e5be' },
    rules: {},
  }
  const state = encodeSimulatorState({ v: 1, sides: [intercessors, intercessors], swapped: false })
  // The report as send_feedback stores it, with the simulator link and data revision closing the message.
  const opening = [
    'Fights First is not calculated',
    '',
    `Simulator: https://praetorium.gg/simulator?s=${state}`,
    'Data: abc123',
    '',
    `Problem · Praetorium ${manifest.version} · via assistant`,
  ].join('\n')
  const { panel, conversation } = await openSeededConversation(page, [{ content: opening, author_type: 'customer' }])

  const chip = conversation.getByRole('link', { name: 'Open in simulator' })
  await expect(chip).toHaveAttribute('href', `/simulator?s=${state}`)
  await expect(panel.getByText(state)).toHaveCount(0)
  await expect(conversation.getByText('Data: abc123')).toBeVisible()

  const [simulator] = await Promise.all([page.waitForEvent('popup'), chip.click()])
  // The simulator canonicalizes s on load, so only the route is checked here; the chip's href above pins the state.
  await expect(simulator).toHaveURL(/\/simulator\?s=/)
  await expect(simulator.getByRole('region', { name: 'Attacker', exact: true })).toContainText('Intercessor Squad')
  await expect(simulator.getByRole('region', { name: 'Defender', exact: true })).toContainText('Intercessor Squad')
})

test('long unbroken words wrap inside a conversation on desktop and phone', async ({ page }) => {
  await supportOnFactions(page)
  const subject = `Damage${'w'.repeat(120)}`
  const pasted = `https://example.com/${'u'.repeat(300)}`
  const about = `Error${'X'.repeat(200)}`
  const datasheet = `Unit${'D'.repeat(200)}`
  const playerToken = `player${'b'.repeat(400)}`
  const teamToken = `team${'c'.repeat(400)}`
  const { panel, conversation } = await openSeededConversation(page, [
    {
      content: `${subject}\n\n${pasted}\n\nProblem · Praetorium ${manifest.version}\nAbout: ${about}\nDatasheet: ${datasheet}\nRecord: cat-1 / entry-1`,
      author_type: 'customer',
    },
    { content: playerToken, author_type: 'customer' },
    { content: `Can you run this?\n\n\`\`\`\n${teamToken}\n\`\`\``, author_type: 'human' },
  ])

  // A player's bubble overflowing to the left leaves every scrollWidth unchanged, so each part is measured too.
  const heading = panel.getByRole('heading', { name: /^Damagew/ })
  const parts = [
    heading,
    conversation.getByText(/^Damagew/),
    conversation.getByText(about, { exact: true }),
    conversation.getByText(datasheet, { exact: true }),
    conversation.getByText(playerToken, { exact: true }),
    conversation.getByText(teamToken, { exact: true }),
  ]
  const scroller = conversation.getByRole('log', { name: 'Messages' }).locator('..')
  for (const viewport of [{ width: 1280, height: 900 }, PHONE]) {
    await page.setViewportSize(viewport)
    for (const part of parts) {
      await expect(part).toHaveCount(1)
      await expectInsideHorizontalBounds(panel, part)
    }
    // The title clamps to two lines and clips, so without wrapping it would still sit inside the panel.
    await expectNoHorizontalOverflow(heading)
    await expectNoHorizontalOverflow(panel)
    await expectNoHorizontalOverflow(scroller)
  }
})

test('a link from a reply email opens that conversation over the support page', async ({ page }) => {
  const support = await supportOnFactions(page, 3)
  const [, linked] = await support.tickets()
  await support.reply(linked.id, 'We fixed it')

  // The stand-in lives in this page, so the link is followed in place rather than loaded fresh.
  await page.evaluate((id) => {
    history.pushState({}, '', `/support?conversation=${id}`)
    dispatchEvent(new PopStateEvent('popstate'))
  }, linked.id)

  const panel = page.getByRole('dialog')
  await expect(panel.getByRole('region', { name: 'Conversation' }).getByText('We fixed it')).toBeVisible()
  await expect(page).toHaveURL(/\/support$/)
})

test('a reply link opened in a browser that did not write it says where to open it', async ({ page }) => {
  // A guest's conversations belong to the browser that wrote them, so Support refuses to read this one here.
  await supportOnFactions(page)
  await page.evaluate((id) => {
    history.pushState({}, '', `/support?conversation=${id}`)
    dispatchEvent(new PopStateEvent('popstate'))
  }, crypto.randomUUID())

  const panel = page.getByRole('dialog')
  await expect(panel.getByRole('heading', { name: 'Conversation not found' })).toBeVisible()
  await expect(
    panel.getByText(
      'This browser can’t open it. Open the link in the browser you sent the feedback from, or sign in if you sent it while signed in.',
    ),
  ).toBeVisible()
  await expect(panel.getByRole('alert')).toHaveCount(0)
})

test('an administrator opens the screenshot attached to feedback', async ({ page }) => {
  await signInAsPreview(page)
  const support = await supportOnFactions(page)
  const dialog = await openFeedback(page)
  await expect(dialog.getByLabel('Email for a reply (optional)')).toHaveCount(0)
  await messageBox(dialog).fill('Attached the broken layout')
  await dialog.getByLabel('Attach screenshot').setInputFiles(SCREENSHOT)
  await expect(dialog.getByRole('img', { name: 'Attached screenshot' })).toBeVisible()
  await dialog.getByRole('button', { name: 'Send feedback', exact: true }).click()

  await expect(page.getByRole('dialog').getByRole('heading', { name: 'Thanks, it’s sent' })).toBeVisible()
  const [ticket] = await support.tickets()
  const attached = await page.request.get(SCREENSHOT_LINE.exec(ticket.messages[0].content)![1])
  expect([attached.status(), attached.headers()['content-type'], attached.headers()['cache-control']]).toEqual([
    200,
    expect.stringMatching(/^image\/(?:webp|jpeg)$/),
    'private, no-store',
  ])
})

test('feedback that cannot be sent keeps the message and offers the issue tracker', async ({ page }) => {
  await page.setViewportSize(PHONE)
  await page.goto('/factions')
  const dialog = await openFeedback(page)
  await messageBox(dialog).fill('The list will not scroll')
  await dialog.getByRole('button', { name: 'Send feedback', exact: true }).click()

  await expect(dialog.getByRole('alert').getByRole('link', { name: 'report it on GitHub' })).toHaveAttribute(
    'href',
    'https://github.com/richardsolomou/praetorium.gg/issues/new',
  )
  await expect(messageBox(dialog)).toHaveValue('The list will not scroll')
  await expect(page).toHaveURL(/\/factions$/)
  await expectNoHorizontalOverflow(dialog)
})
