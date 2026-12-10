import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, expect, it } from 'vitest'
import { vsRosterDefinitionsIn } from './vsDataPoints'

const roots: string[] = []
afterAll(() => roots.forEach((root) => fs.rmSync(root, { recursive: true, force: true })))

/** A snapshot whose base release's construction file holds only these roster options. */
function snapshot(options: Record<string, { unit: string; carrier: string; choices: string[] }>) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vs-data-shell-'))
  roots.push(root)
  fs.copyFileSync(path.resolve('catalogue/composition.json'), path.join(root, 'composition.json'))
  fs.mkdirSync(path.join(root, 'summaries'))
  const option = (data: (typeof options)[string]) => ({ name: 'Option', data: { formatVersion: 2, choose: { min: 0, max: 1 }, ...data } })
  fs.writeFileSync(
    path.join(root, 'summaries', 'mfm-1-7.construction.json'),
    JSON.stringify({
      release: 'mfm-1-7',
      rulesVersion: { edition: '11th', update: 'mfm-1-7' },
      unavailable: [],
      definitions: { 'roster-option': Object.fromEntries(Object.entries(options).map(([id, data]) => [id, option(data)])) },
      points: [],
    }),
  )
  return root
}

it('files a catalogue option under no other VS Data option the shared takers leave out', () => {
  // The Warphead's two Melee Weapons options take the same choices; the options map files its Power klaw under the first.
  const melee = { unit: 'orks.warphead', carrier: 'orks.warphead.warphead', choices: ['orks.warphead.power-klaw'] }
  const klawSlot = 'orks.warphead.melee-weapons-beast-snagga-klaw'
  const root = snapshot({ 'orks.warphead.melee-weapons': melee, [klawSlot]: melee })
  expect(vsRosterDefinitionsIn(root, () => undefined)?.shell?.['3049-3ebe-9129-ff02']?.[klawSlot]).toBeUndefined()
})

it("files a Chosen champion's power fist under the troopers' option, which arms the same catalogue pick", () => {
  // The options map files the power fist under the champion's accursed weapon; a trooper's accursed weapon takes it too.
  const unit = 'chaos-space-marines.chosen'
  const fist = 'chaos-space-marines.chosen.power-fist'
  const champion = 'chaos-space-marines.chosen.chosen-champion-accursed-weapon'
  const trooper = 'chaos-space-marines.chosen.chosen-accursed-weapon'
  const root = snapshot({
    [champion]: { unit, carrier: 'chaos-space-marines.chosen.chosen-champion', choices: [fist] },
    [trooper]: { unit, carrier: 'chaos-space-marines.chosen.chosen', choices: [fist] },
  })
  const shell = vsRosterDefinitionsIn(root, () => undefined)?.shell?.['9204-3e94-d0f2-74d']
  expect(shell?.[champion]?.[fist]).toBeDefined()
  expect(shell?.[trooper]?.[fist]).toEqual(shell?.[champion]?.[fist])
})

it("files each snapshot's shared choices from its own construction file", () => {
  // The options map files the Stormraven's twin lascannon under its turret; its wargear option takes it too.
  const wargear = 'space-marines.stormraven-gunship.stormraven-gunship-wargear'
  const shellWith = (choices: string[]) =>
    vsRosterDefinitionsIn(
      snapshot({
        [wargear]: { unit: 'space-marines.stormraven-gunship', carrier: 'space-marines.stormraven-gunship.stormraven-gunship', choices },
      }),
      () => undefined,
    )?.shell?.['6a36-465-ee24-331b']?.[wargear]
  shellWith([])
  expect(shellWith(['space-marines.stormraven-gunship.twin-lascannon'])).toBeDefined()
})
