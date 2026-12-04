import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, expect, it } from 'vitest'
import { vsRosterDefinitionsIn } from './vsDataPoints'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vs-data-shell-'))
afterAll(() => fs.rmSync(root, { recursive: true, force: true }))

// The Warphead's two Melee Weapons options take the same choices; the options map files its Power klaw under the first.
const warphead = '3049-3ebe-9129-ff02'
const klawSlot = 'orks.warphead.melee-weapons-beast-snagga-klaw'
const option = (choices: string[]) => ({
  name: 'Melee Weapons',
  data: { formatVersion: 2, unit: 'orks.warphead', carrier: 'orks.warphead.warphead', choose: { min: 0, max: 1 }, choices },
})

it('files a catalogue option under no other VS Data option the shared takers leave out', () => {
  fs.copyFileSync(path.resolve('catalogue/composition.json'), path.join(root, 'composition.json'))
  fs.mkdirSync(path.join(root, 'summaries'))
  fs.writeFileSync(
    path.join(root, 'summaries', 'mfm-1-6.construction.json'),
    JSON.stringify({
      release: 'mfm-1-6',
      rulesVersion: { edition: '11th', update: 'mfm-1-6' },
      unavailable: [],
      definitions: {
        'roster-option': {
          'orks.warphead.melee-weapons': option(['orks.warphead.power-klaw']),
          [klawSlot]: option(['orks.warphead.power-klaw']),
        },
      },
      points: [],
    }),
  )
  expect(vsRosterDefinitionsIn(root, () => undefined)?.shell?.[warphead]?.[klawSlot]).toBeUndefined()
})
