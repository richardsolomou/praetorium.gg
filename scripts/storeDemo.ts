import { chromium } from '@playwright/test'
import { isEntryPoint } from './lib/entryPoint'
import { playDemoBattle, saveDemoRosters } from './lib/store/demo'

/** Fills this worktree's development stack with what the store pictures show. */
if (isEntryPoint(import.meta.url)) {
  const [origin] = process.argv.slice(2)
  if (!origin) throw new Error('Usage: tsx scripts/storeDemo.ts <dev server address>')
  await saveDemoRosters()
  const browser = await chromium.launch()
  try {
    console.log(`Demo battle: ${await playDemoBattle(browser, new URL(origin).origin, 3)}`)
  } finally {
    await browser.close()
  }
}
