import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { datasheetIn } from '../src/shared/catalogue'
import type { LoadedCatalogue } from '../src/shared/catalogueIndex'
import { rosterCombatant } from '../src/shared/rosterCombatRules'
import type { LoadedRules } from '../src/shared/rules'
import { vsDefinitionsOf } from '../src/shared/vsDataBuild'
import { sharedSnapshot } from './lib/catalogueSnapshotLoad'

const directory = process.env.CATALOGUE_DIR ?? 'catalogue-data'

// Legends datasheets print VS Data's stat lines, which Slice 1 checked against the Legends PDFs, and battles read them.
describe.skipIf(!fs.existsSync(path.join(directory, 'definitions')))('a Legends datasheet’s stat lines', () => {
  let loaded: LoadedCatalogue
  let rules: LoadedRules

  beforeAll(() => {
    ;({ catalogue: loaded, rules } = sharedSnapshot(directory))
  })

  /** The first book printing the entry, and its sheet's characteristic of one profile, by name. */
  const bookOf = (entryId: string) => [...loaded.index.datasheets.keys()].find((id) => loaded.index.datasheets.get(id)!.has(entryId))!
  const valueOf = (
    profiles: { name: string; type: string; values: { name: string; value: string }[] }[] | undefined,
    profile: string,
    characteristic: string,
  ) => profiles?.find((each) => each.type === 'Unit' && each.name === profile)?.values.find((value) => value.name === characteristic)?.value
  /** VS Data's one unit line for a unit. */
  const lineOf = (unit: string) => vsDefinitionsOf(loaded)!.unitProfilesOf(unit)[0]!.data

  it('prints the line VS Data states, and battles read it', () => {
    // Death Cult Assassins: entry 22cd-3878-ad7c-6b6c.
    const entryId = '22cd-3878-ad7c-6b6c'
    const catalogueId = bookOf(entryId)
    const sheet = datasheetIn(loaded, catalogueId, entryId)
    const list = { catalogueId, detachmentIds: [loaded.detachments.get(catalogueId)!.options[0]!.id] }
    const combatant = rosterCombatant(loaded, rules, { ...list, picks: [{ entryId }], pickIndex: 0 }, undefined, {
      attachmentChoices: false,
    })
    const wounds = String(lineOf('adepta-sororitas.death-cult-assassins').wounds)
    expect([
      valueOf(sheet?.profiles, 'Death Cult Assassin', 'W'),
      valueOf(combatant?.selected.profiles, 'Death Cult Assassin', 'W'),
    ]).toEqual([wounds, wounds])
  })

  it('prints a dash where VS Data states no Move or Objective Control', () => {
    // Hell Blade: entry 4e6e-8389-352e-65e3, whose line VS Data prints with neither.
    const sheet = datasheetIn(loaded, bookOf('4e6e-8389-352e-65e3'), '4e6e-8389-352e-65e3')
    expect([valueOf(sheet?.profiles, 'Hell Blade', 'M'), valueOf(sheet?.profiles, 'Hell Blade', 'OC')]).toEqual(['-', '-'])
  })

  // VS Data prints the Indomitor Kill Team as one line, its jump packs a wargear ability; the catalogue's jump-pack line,
  // which prints that ability's Move, takes no line where its models would share one printing otherwise.
  it('keeps the catalogue’s line for a variant VS Data prints as one with the unit', () => {
    const sheet = datasheetIn(loaded, bookOf('004b-58d3-10ef-f969'), '004b-58d3-10ef-f969')
    const move = valueOf(sheet?.profiles, 'Kill Team Heavy Intercessor w/ jump pack', 'M')
    expect(move).toBeDefined()
    expect(move).not.toBe(`${lineOf('imperial-agents.indomitor-kill-team').movement as number}"`)
  })
})
