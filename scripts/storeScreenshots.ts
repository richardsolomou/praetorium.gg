import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { isEntryPoint } from './lib/entryPoint'
import { storeDevice } from './lib/store/device'
import { openAsPreviewPlayer, STORE_SHOTS } from './lib/store/shots'

if (isEntryPoint(import.meta.url)) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { device: { type: 'string' }, out: { type: 'string' }, density: { type: 'string' }, serial: { type: 'string' } },
  })
  if (!values.device || !values.out)
    throw new Error(
      'Usage: tsx scripts/storeScreenshots.ts --device "<agent-device command>" --out <directory> [--density 3] [--serial <emulator>] [shot…]',
    )
  mkdirSync(values.out, { recursive: true })
  const device = storeDevice(values.device, values.serial)
  await openAsPreviewPlayer(device)
  const failed: string[] = []
  for (const name of positionals.length ? positionals : Object.keys(STORE_SHOTS)) {
    const frame = STORE_SHOTS[name]
    if (!frame) throw new Error(`No shot named ${name}; there are ${Object.keys(STORE_SHOTS).join(', ')}`)
    const file = path.join(values.out, `${name}.png`)
    try {
      await frame(device)
      await device.agent('screenshot', file, ...(values.density ? ['--pixel-density', values.density] : []))
      console.log(file)
    } catch (error) {
      failed.push(name)
      console.error(`${name}: ${error instanceof Error ? error.message : String(error)}`)
      await device.agent('screenshot', path.join(values.out, `failed-${name}.png`)).catch(() => undefined)
    }
  }
  if (failed.length) throw new Error(`Not captured: ${failed.join(', ')}`)
}
