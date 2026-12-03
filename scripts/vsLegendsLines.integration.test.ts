import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { combatKeyword } from '../src/core/combatKeywords'
import { splitWeaponKeywords } from '../src/core/ruleReference'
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

  // VS Data states a Hell Blade's Move and Objective Control as none, which the readers would take as 0", so the line
  // stays the catalogue's until a reader can take a dash.
  it('keeps the catalogue’s line where VS Data’s gives a value the readers can’t take', () => {
    const sheet = datasheetIn(loaded, bookOf('4e6e-8389-352e-65e3'), '4e6e-8389-352e-65e3')
    const numbers = ['M', 'OC'].map((characteristic) =>
      Number.isFinite(Number.parseInt(valueOf(sheet?.profiles, 'Hell Blade', characteristic) ?? '', 10)),
    )
    expect(numbers).toEqual([true, true])
  })

  it('reads no line of a current unit its Legends namesake shares a name with', () => {
    // Captain on Bike [Legends]: entry 3497-256c-f286-a424, which VS Data holds no Legends unit for; the current Captain
    // on Bike is another datasheet.
    const sheet = datasheetIn(loaded, bookOf('3497-256c-f286-a424'), '3497-256c-f286-a424')
    const toughness = sheet?.profiles.find((profile) => profile.type === 'Unit')?.values.find((value) => value.name === 'T')?.value
    expect(toughness).toBeDefined()
    expect(toughness).not.toBe(String(lineOf('space-marines.captain-on-bike').toughness))
  })

  it('shows no base size of a current unit its Legends namesake shares a name with', () => {
    // Captain on Bike [Legends]: entry 3497-256c-f286-a424, which VS Data's release aliases to the current Captain on Bike
    // (entry a388-53ee-bb25-8639) for its base.
    const catalogueId = bookOf('3497-256c-f286-a424')
    const current = datasheetIn(loaded, catalogueId, 'a388-53ee-bb25-8639')?.baseSize
    expect(current).toBeTruthy()
    expect(datasheetIn(loaded, catalogueId, '3497-256c-f286-a424')?.baseSize).not.toBe(current)
  })

  it('keeps weapon abilities the simulator can read on the line battles read', () => {
    // Indomitor Kill Team: entry 004b-58d3-10ef-f969, whose Assault bolters VS Data spells an ability of in a way the
    // combat parser refuses. Its battles read the line its sheet prints (`battleFromDatasheet`).
    const sheet = datasheetIn(loaded, bookOf('004b-58d3-10ef-f969'), '004b-58d3-10ef-f969')
    const bolters = sheet?.profiles.find((profile) => profile.name === 'Assault bolters')
    const keywords = splitWeaponKeywords(bolters?.values.find((value) => value.name === 'Keywords')?.value)
    expect(keywords.length).toBeGreaterThan(0)
    expect(keywords.filter((keyword) => combatKeyword(keyword) === null)).toEqual([])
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
