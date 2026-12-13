import type { CDPSession, Page } from '@playwright/test'
import type { makeFixture } from './fixture'

async function followTab(page: Page, tab: string, href: string) {
  await page.locator('[data-native-app-tabs] a').filter({ hasText: tab }).tap()
  await page.waitForURL((url) => url.pathname.replace(/\/$/, '') === href.replace(/\/$/, ''))
}

const settled = (page: Page) => page.evaluate(() => new Promise<void>((resolve) => {
  requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 300)))
}))

export async function checkContainment(page: Page, cdp: CDPSession, fixture: Awaited<ReturnType<typeof makeFixture>>) {
  const selector = '[data-research-datasheet-row]'
  const metrics = () => page.evaluate((selector) => {
    const header = [...document.querySelectorAll<HTMLElement>('header, [data-native-app-chrome]')]
      .find((element) => element.offsetHeight && ['fixed', 'sticky'].includes(getComputedStyle(element).position) && element.getBoundingClientRect().top === 0)
    const inView = [...document.querySelectorAll<HTMLElement>(selector)].find((node) => {
      const box = node.getBoundingClientRect()
      return box.top >= 60 && box.bottom < 760
    })
    return {
      y: Math.round(window.scrollY), height: document.scrollingElement?.scrollHeight,
      firstRow: inView?.querySelector('a span')?.textContent?.trim().slice(0, 100), headerTop: header?.getBoundingClientRect().top ?? null,
    }
  }, selector)
  const target = page.locator(selector).last().locator('a')
  const name = (await target.locator('span').first().textContent() ?? '').trim()
  const initial = await metrics()
  const targetSkippedByContainment = await target.evaluate((element) => !element.checkVisibility({ contentVisibilityAuto: true }))
  await cdp.send('Accessibility.enable')
  const ax = await cdp.send('Accessibility.getFullAXTree')
  const offscreenLinkInAXTree = ax.nodes.some((node) => !node.ignored && node.role?.value === 'link' && node.name?.value?.includes(name))
  const found = await page.evaluate((name) => {
    window.getSelection()?.removeAllRanges()
    return (window as unknown as { find(text: string): boolean }).find(name)
  }, name)
  await settled(page)
  const afterFind = await metrics()
  // Real input cancels scroll restoration and crosses an unrealised range.
  await page.mouse.move(150, 500)
  await page.mouse.wheel(0, afterFind.y > 2_500 ? -2_000 : 2_500)
  await settled(page)
  const afterWheel = await metrics()
  await followTab(page, 'Home', '/')
  await followTab(page, 'Factions', fixture.list)
  await settled(page)
  const afterReturn = await metrics()
  await page.waitForTimeout(2_900)
  const afterRetries = await metrics()
  const css = await page.evaluate(() => document.documentElement.hasAttribute('data-research-css'))
  if (css) {
    await page.addInitScript(() => {
      const enable = () => document.documentElement?.setAttribute('data-research-css', '')
      if (document.documentElement) enable()
      else document.addEventListener('DOMContentLoaded', enable, { once: true })
    })
  }
  // An existing app hash, nested in a normal datasheet section. Try a document load and client navigation.
  await page.goto(fixture.datasheet + '#points')
  await page.locator('html[data-hydrated]').waitFor({ state: 'attached' })
  await settled(page)
  const anchorPosition = () => page.evaluate(() => {
    const target = document.getElementById('points')
    if (!target) return null
    const section = target.closest('section')!
    return {
      top: Math.round(target.getBoundingClientRect().top),
      scroll: Math.round(window.scrollY),
      hash: location.hash,
      containment: getComputedStyle(section).contentVisibility,
    }
  })
  const loadedWithHash = await anchorPosition()
  await page.evaluate(async () => {
    const w = window as unknown as { __TSR_ROUTER__: { navigate(options: { href: string }): Promise<void> } }
    await w.__TSR_ROUTER__.navigate({ href: location.pathname })
    await w.__TSR_ROUTER__.navigate({ href: location.pathname + '#points' })
  })
  await settled(page)
  return {
    initial, targetSkippedByContainment, offscreenLinkInAXTree, found, afterFind, afterWheel, afterReturn, afterRetries,
    loadedWithHash, navigatedToHash: await anchorPosition(),
  }
}

export async function checkRosterScroll(page: Page) {
  await followTab(page, 'Rosters', '/rosters')
  await page.getByRole('button', { name: 'Select', exact: true }).tap({ timeout: 5_000 })
  const toolbar = page.getByRole('toolbar', { name: 'Selected rosters' })
  const before = await toolbar.evaluate((node) => Math.round(node.getBoundingClientRect().top))
  await page.mouse.move(160, 550)
  await page.mouse.wheel(0, 1_300)
  await settled(page)
  const stuck = await toolbar.evaluate((node) => ({
    top: Math.round(node.getBoundingClientRect().top),
    position: getComputedStyle(node).position,
    scroll: Math.round(window.scrollY),
  }))
  await toolbar.getByRole('button', { name: 'Stop selecting' }).tap()
  await settled(page)
  const position = () => page.evaluate(() => {
    const row = [...document.querySelectorAll<HTMLElement>('main [data-roster]')].find((node) => {
      const box = node.getBoundingClientRect()
      return box.top >= 60 && box.bottom < 760
    })
    return { y: Math.round(window.scrollY), height: document.scrollingElement?.scrollHeight, row: row?.dataset.roster }
  })
  const left = await position()
  await followTab(page, 'Factions', '/factions')
  await followTab(page, 'Rosters', '/rosters')
  await settled(page)
  const returned = await position()
  await page.waitForTimeout(2_900)
  return { toolbar: { before, ...stuck }, left, returned, afterRetries: await position() }
}

export async function checkEarlyAccessibility(
  browser: import('@playwright/test').Browser,
  baseURL: string,
  fixture: Awaited<ReturnType<typeof makeFixture>>,
  css: boolean,
) {
  const context = await browser.newContext({
    baseURL, storageState: fixture.storageState, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
  })
  try {
    const page = await context.newPage()
    if (css) {
      await page.addInitScript(() => {
        const enable = () => document.documentElement?.setAttribute('data-research-css', '')
        if (document.documentElement) enable()
        else document.addEventListener('DOMContentLoaded', enable, { once: true })
      })
    }
    const cdp = await context.newCDPSession(page)
    await cdp.send('Accessibility.enable')
    await page.goto(fixture.list)
    await page.locator('html[data-hydrated]').waitFor({ state: 'attached' })
    const link = page.locator('[data-research-datasheet-row] a').last()
    const label = (await link.locator('span').first().textContent() ?? '').trim()
    const snapshot = async () => {
      const { nodes } = await cdp.send('Accessibility.getFullAXTree')
      const matches = nodes.filter((node) => String(node.name?.value ?? '').startsWith(label))
      return { exposedLink: matches.some((node) => !node.ignored && node.role?.value === 'link'), matchingNodes: matches.length }
    }
    const state = () => link.evaluate((node) => ({
      skipped: !node.checkVisibility({ contentVisibilityAuto: true }),
      focused: document.activeElement === node,
      scroll: Math.round(window.scrollY),
    }))
    const guardMatches = await page.evaluate(() => CSS.supports('(content-visibility: auto) and (contain-intrinsic-block-size: auto 3rem)'))
    const before = { ...await state(), ...await snapshot() }
    const found = await page.evaluate((label) => ({
      matched: (window as unknown as { find(text: string): boolean }).find(label),
      selection: window.getSelection()?.toString() === label,
    }), label)
    await settled(page)
    const afterFind = { ...await state(), ...await snapshot() }
    // Move back to the top with real input and give the browser a frame to skip the far row again.
    await page.mouse.move(150, 500)
    await page.mouse.wheel(0, -20_000)
    await settled(page)
    const beforeFocus = await state()
    await link.focus()
    await settled(page)
    const afterFocus = { ...await state(), ...await snapshot() }
    return { guardMatches, before, found, afterFind, beforeFocus, afterFocus }
  } finally {
    await context.close()
  }
}
