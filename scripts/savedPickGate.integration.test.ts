import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import type { VsPick } from '../src/core/roster'
import { rosterFromRow } from '../src/server/rosterPersistence'
import { savedPickGate } from './lib/savedPickGate'
import { acceptsOf, settle } from './lib/savedPickMigration'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

describe.skipIf(!fs.existsSync(path.join(directory, 'definitions')))(
  'the saved-pick gate, reading each pick as the migration and the simulator read it',
  () => {
    let gate: ReturnType<typeof savedPickGate>
    beforeAll(() => {
      gate = savedPickGate(directory)
    })
    /** A saved roster of one character taking one option in one Detachment, settled as the migration settles it. */
    const settled = async (catalogueId: string, detachmentId: string, entryId: string, choice: string, option: string) => {
      const list = rosterFromRow({
        ...{ id: 'r', name: 'r', automaticName: false, catalogueId, detachmentId, disposition: null, limit: 2000, pointsBudget: null },
        ...{ createdAt: 0, updatedAt: 0, printedDefaults: true, waivedRules: null, optionalRules: null, borrowedDetachmentId: null },
        ...{ baseRosterId: null, copiedFromRosterId: null, locked: false, prep: null },
        picks: JSON.stringify([{ entryId, choices: { [choice]: option } }]),
      } as never)
      const [translation] = gate.translations(list, [0])
      expect(translation!.vs?.enhancement).toBeTruthy()
      const before = await gate.readOf(list)
      const readWith = (found: ReadonlyMap<number, VsPick>) => gate.readOf(gate.withVs(list, found))
      return settle(before, new Map([[0, translation!.vs!]]), readWith, acceptsOf(['simulator', 'sheet']))
    }

    it("migrates a Bloodthirster's Fury's Cage, which VS Data spells with a curly apostrophe", async () => {
      const { found, dropped } = await settled(
        'd265-877b-e03d-30ca',
        '21b4-7a36-fec6-b7ea',
        '365f-464c-a35d-4136',
        '989e-bb86-ee0f-8127',
        '7889-754e-cf05-8b98',
      )
      expect(dropped).toEqual(new Map())
      expect([...found.keys()]).toEqual([0])
    })

    // A Commander in Enforcer Battlesuit's Burst cannon and second support system: a Shield Generator, which gives the
    // bearer a 4+ invulnerable save, or a Weapon Support System, which gives none.
    it.each([
      ['with a Shield Generator', 'b1a7-71a1-520b-bbd7', 4],
      ['without one', 'd360-640e-fe22-2419', null],
    ])(
      "reads a wargear's invulnerable save in both defender phases, a catalogue pick's and a VS pick's alike, %s",
      async (_, system, save) => {
        const list = rosterFromRow({
          ...{ id: 'r', name: 'r', automaticName: false, catalogueId: 'd81a-61dd-6d27-a3ce', detachmentId: null, disposition: null },
          ...{ limit: 2000, pointsBudget: null, createdAt: 0, updatedAt: 0, printedDefaults: true, waivedRules: null, optionalRules: null },
          ...{ borrowedDetachmentId: null, baseRosterId: null, copiedFromRosterId: null, locked: false, prep: null },
          picks: JSON.stringify([
            {
              entryId: 'fb91-c605-9c59-19f4',
              spreads: { 'dac8-bba4-2c2e-9196/e3b2-b45e-4d3d-e5cf': { 'ed07-fd69-fdef-2482': 1, [system]: 1 } },
            },
          ]),
        } as never)
        const [translation] = gate.translations(list, [0])
        const saves = async (read: Promise<{ picks: readonly { simulator: unknown }[] }>) => {
          const { defences } = (await read).picks[0]!.simulator as {
            defences: Record<string, { groups: { invulnerable: number | null }[] }>
          }
          return ['ranged', 'melee'].map((phase) => defences[phase]!.groups.map((group) => group.invulnerable))
        }
        expect(await saves(gate.readOf(list))).toEqual([[save], [save]])
        expect(await saves(gate.readOf(gate.withVs(list, new Map([[0, translation!.vs!]]))))).toEqual([[save], [save]])
      },
    )

    it("holds an Ancient's Furious Assault, an Enhancement on BSData that VS Data makes an upgrade", async () => {
      const { found, dropped } = await settled(
        '36d3-36bc-68dd-40ac',
        '549e-86b2-b786-c802',
        'cd69-af58-774-d387',
        'cc35-6238-3e3a-637a/e16a-4382-f18d-ca93',
        'b681-8092-2465-7ba0',
      )
      expect(found.size).toBe(0)
      expect(dropped).toEqual(new Map([[0, 'legality (enhancements)']]))
    })
  },
)
