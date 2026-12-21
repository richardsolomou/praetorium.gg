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

    /** A saved list of these picks in these Detachments, translated pick by pick as the gate translates them. */
    const translated = (catalogueId: string, detachmentIds: string[], picks: object[]) => {
      const list = rosterFromRow({
        ...{ id: 'r', name: 'r', automaticName: false, catalogueId, detachmentId: null, disposition: null, limit: 2000 },
        ...{ pointsBudget: null, createdAt: 0, updatedAt: 0, printedDefaults: true, waivedRules: null, optionalRules: null },
        ...{ borrowedDetachmentId: null, baseRosterId: null, copiedFromRosterId: null, locked: false, prep: null },
        picks: JSON.stringify(picks),
      } as never)
      return gate.translations(
        { ...list, detachmentIds },
        picks.map((_, at) => at),
      )
    }

    // Ten Khorne Berzerkers with two eviscerators and two plasma pistols: the answers differ only in which model holds the icon.
    it('guesses the carrier of a Khorne Berzerkers icon the saved squad leaves open', () => {
      const [translation] = translated(
        'df9a-59b2-f464-59ad',
        ['3490-ec82-70b3-c5cf'],
        [
          {
            entryId: 'b250-a2f9-7098-353d',
            models: 10,
            choices: { '9586-5e8f-645b-973d': '9586-5e8f-645b-973d' },
            spreads: { '3e13-aed4-8ef7-5eec/4f41-f423-56bf-73f3': { '8cbb-0e54-096a-e053': 2 } },
            floor: true,
          },
        ],
      )
      expect([translation!.outcome, translation!.reason]).toEqual(['translated', 'tie-carrier-guessed'])
      expect(translation!.vs?.carrierGuessed).toEqual({
        item: 'world-eaters.khorne-berzerkers.icon-of-khorne',
        kind: 'world-eaters.khorne-berzerkers.khorne-berzerker',
      })
    })

    // Legionaries whose answers dispute the icon's carrier and, besides, which of the Aspiring Champion's two weapon slots
    // takes the heavy melee weapon and which the plasma pistol, two answers that arm the Champion alike.
    it("guesses the Legionaries icon's carrier when the Aspiring Champion's weapon slots tie besides", () => {
      const [translation] = translated(
        'c8da-e875-58f7-f6d6',
        ['9e8b-efe2-7ff2-6b36', 'a523-e0fe-4e1c-bc70'],
        [
          {
            entryId: 'db9f-5b64-ba4-dcd7',
            models: 5,
            choices: {
              'ed78-7994-335a-e389': 'ed78-7994-335a-e389',
              'fecc-eb85-46b6-8f31/924c-1427-ca27-7531/33b-6b32-5bd3-4358': 'f033-7554-5561-7ec5',
              'fecc-eb85-46b6-8f31/924c-1427-ca27-7531/7fec-6d11-12ed-b41f': '4fbc-1d5e-3848-24c0',
            },
            // The zeros are saved choices: a floor pick builds only the choices it leaves unmade at their cheapest.
            spreads: {
              '8ff0-d411-a894-83b8': {
                ...{ '5b0b-fb3-69ec-310f': 0, 'eb95-1c54-925f-28e4': 2, '3ccb-a746-6319-3c5c': 1 },
                ...{ 'ec42-4170-492c-82e5': 0, 'e32f-a7e9-6e5c-f2b3': 1 },
              },
              '8ff0-d411-a894-83b8/e32f-a7e9-6e5c-f2b3/2c78-2c88-4fc1-2f25': {
                ...{ 'aad4-5ec4-cc9e-115f': 0, 'b455-5fb4-7ce4-72dc': 0, 'e9cb-69af-41c7-3e59': 0, '50ec-46b4-194a-a3ed': 0 },
                ...{ '94b3-f0dc-1691-4dca': 1, 'a015-477e-cd3b-6280': 0, 'fbc0-6bf0-7d69-ee67': 0, 'b63d-1885-e026-9de6': 0 },
                '49c0-32c6-0994-573b': 0,
              },
            },
            floor: true,
          },
        ],
      )
      expect([translation!.outcome, translation!.reason]).toEqual(['translated', 'tie-carrier-guessed'])
      expect(translation!.vs?.carrierGuessed).toEqual({
        item: 'chaos-space-marines.legionaries.chaos-icon',
        kind: 'chaos-space-marines.legionaries.aspiring-champion',
      })
    })

    // Three War Dog Stalkers in a Houndpack Lance, one of them the Warlord: checked alone, each falls short of the three
    // Characters the Lance needs and two lack a Warlord, but the list holds all three and the Warlord, so it reads as legal
    // and each Stalker translates.
    it('translates a unit whose own errors the rest of its list settles, never one whose list breaks the same rule', () => {
      const stalker = (option: string, warlord: number) => ({
        entryId: '6974-5c30-1291-f54d',
        models: 1,
        choices: {
          '19f8-0003-bff0-bca2/b8a7-8d73-91ca-0a64': '0186-508d-0e0e-22cd',
          '19f8-0003-bff0-bca2/f768-f4d7-e564-fcc5': '234f-aa25-c8fd-7124',
          '19f8-0003-bff0-bca2/7374-c431-24dc-5b33': '49d0-f4a4-dfbf-9e33',
          'e26d-a244-a6fb-bce1': option,
          '4848-303f-a31d-2548': '4848-303f-a31d-2548',
        },
        toggles: { 'e953-ddda-60f9-78e0': warlord },
      })
      const translations = translated(
        '46d8-abc8-ef3a-9f85',
        ['8a80-e529-a86f-84b5', '6cb5-45cf-c626-fa86'],
        [stalker('433a-6769-0b68-fef3', 0), stalker('64b1-051f-daf5-e148', 1), stalker('fb26-6d89-aa65-fb7e', 0)],
      )
      expect(translations.map(({ outcome, reason }) => [outcome, reason])).toEqual(
        Array.from({ length: 3 }, () => ['translated', 'fewest']),
      )
      // With two, the list still breaks the Lance's rule, though it counts two Characters where each Stalker alone counts one.
      const short = translated(
        '46d8-abc8-ef3a-9f85',
        ['8a80-e529-a86f-84b5', '6cb5-45cf-c626-fa86'],
        [stalker('433a-6769-0b68-fef3', 0), stalker('64b1-051f-daf5-e148', 1)],
      )
      expect(short.map(({ outcome, reason }) => [outcome, reason])).toEqual(Array.from({ length: 2 }, () => ['unmatched', 'refused-today']))
    })

    // Five Tempestus Scions with two meltaguns, where the squad allows one: the list itself is illegal, so the pick keeps
    // that verdict on BSData rather than translating into a list VS Data would call legal.
    it('keeps a unit its own list refuses on BSData', () => {
      const [translation] = translated(
        'b0ae-12a5-c84-ea45',
        ['7afb-a0f6-b95d-e791', '05ed-772d-bd3a-a790'],
        [
          {
            entryId: 'fe4d-4c95-5b84-2670',
            models: 5,
            choices: { 'd042-7818-971b-a279/bc76-257b-21db-3a86/7d5-7660-917-336b': 'fd4c-72e9-13d1-5649' },
            spreads: {
              '3323-7e81-e2a9-9449': { 'cb6f-b118-f52e-71ed': 2 },
              '3323-7e81-e2a9-9449/f44a-3452-2103-a025': { '9c25-3053-611a-bb37': 2 },
            },
            floor: true,
          },
        ],
      )
      expect([translation!.outcome, translation!.reason]).toEqual(['unmatched', 'refused-today'])
    })

    // Einhyr Hearthguard as built: the Hesyr's concussion gauntlet, which the squad's card gives every model, used to be
    // hidden from him, so BSData armed four gauntlets where VS Data arms five.
    it("translates Einhyr Hearthguard as built, the Hesyr's concussion gauntlet included", () => {
      const [translation] = translated(
        'f616-3f08-ee8e-3349',
        ['273e-953c-a337-ec5d', 'ccdf-fb88-9ae3-aa6c'],
        [{ entryId: '70ac-ee9a-7ee4-b58a', floor: true }],
      )
      expect([translation!.outcome, translation!.reason]).toEqual(['translated', 'fewest'])
      // VS Data's default loadout, which arms every model, the Hesyr too, with a concussion gauntlet.
      expect(translation!.vs?.options).toEqual({})
    })
  },
)
