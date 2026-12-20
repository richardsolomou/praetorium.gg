import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import type { VsPick } from '../src/core/roster'
import { rosterFromRow } from '../src/server/rosterPersistence'
import { savedPickGate } from './lib/savedPickGate'
import { acceptsOf, settle } from './lib/savedPickMigration'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

describe.skipIf(!fs.existsSync(path.join(directory, 'definitions')))(
  'the saved-pick gate reads an Enhancement by its VS Data record',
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
