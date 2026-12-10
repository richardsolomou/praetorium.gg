import { describe, expect, it } from 'vitest'
import { fromBattleBaseText, isPraetoriumFamilyText } from './battlebase'
import { warmindOfficial } from './rosterText.fixtures'
import { kriegGermanOfficial } from './rosterText.krieg.fixture'
import { necronsOfficial } from './rosterText.necrons.fixture'
import { blackTemplarsNewRecruit } from './rosterText.blackTemplars.fixture'
import { spaceWolvesOfficial } from './rosterText.spaceWolves.fixture'

const exportText = `CL 1K - Ammentar Destroyer Spearhead (990 Points)

Necrons
Cursed Legion (2 Detachment Points)
Force Dispositions: Purge the Foe
Incursion (1,000 Points)

CHARACTERS

Lokhust Lord (70 Points)
    • Leading: Lokhust Destroyers
    • Warlord
    • 1x Lord's blade
    • 1x Resurrection Orb

OTHER DATASHEETS

Lokhust Destroyers (170 Points)
    • Leader: Lokhust Lord
    • 6x Close combat weapon
    • 6x Gauss cannon

Exported with BattleBase, Data Version: v20260812`

const kingOfTheColosseumExport = `SA 500 (500 Points)

Necrons
Starshatter Arsenal (3 Detachment Points)
Force Dispositions: Priority Assets
King of the Colosseum (500 Points)

CHARACTERS

Lokhust Lord (80 Points)
    • Warlord
    • 1x Lord's blade
    • 1x Resurrection Orb
    • Enhancement: Demanding Leader

BATTLELINE

Immortals (70 Points)
    • 5x Close combat weapon
    • 5x Gauss blaster

Exported with BattleBase, Data Version: v20260812`

describe('BattleBase text import', () => {
  describe('an export whose setup was cut', () => {
    const cut =
      'Spooky\n\nATTACHED UNITS\n\nAttached unit 1\n\nChaos Lord (130 Points)\n• Attached as: Leader\n\nOTHER DATASHEETS\n\nChaos Rhino (75 Points)\n'

    it('reads the units and reports what stands above them when the setup is optional', () => {
      expect(fromBattleBaseText(cut, { setupOptional: true })).toMatchObject({
        name: 'Imported list',
        detachment: null,
        units: [{ name: 'Chaos Lord' }, { name: 'Chaos Rhino' }],
        unread: ['Spooky'],
      })
    })

    it('skips a separator line above the units', () => {
      expect(fromBattleBaseText(`-->\n\n-----\n\n${cut}`, { setupOptional: true })?.unread).toEqual(['Spooky'])
    })

    it('stays unread for the other layouts that try this reader first', () => {
      expect(fromBattleBaseText(cut)).toBeNull()
    })

    // A list typed by hand under its own section headings is no export, even with its setup optional: read as one, it
    // has no faction line, and the import fails on an unnamed faction instead of reaching the reader for plain lists.
    it('leaves a hand-typed list with dashed units to its own reader', () => {
      const typed = `DÉTACHEMENT
Pantheon of Woe
Force de frappe – Take and Hold

PERSONNAGES
- Lokhust Lord (Seigneur de guerre) – 80 pts
  - Amélioration : Demanding Leader – 10 pts

BATTLELINE
- Immortals (10) – 140 pts

AUTRES UNITÉS
- Tomb Blades (5) – 125 pts
  - 4 Particle beamers`
      expect(fromBattleBaseText(typed, { setupOptional: true })).toBeNull()
    })

    it('keeps reading a headless app paste with a dashed note under a unit', () => {
      const noted = "CHARACTERS\n\nLokhust Lord (80 Points)\n• 1x Lord's blade\n  - Proxy: spare model – 10 Points"
      expect(fromBattleBaseText(noted, { setupOptional: true })?.units).toMatchObject([
        { name: 'Lokhust Lord', points: 80, unread: ['- Proxy: spare model – 10 Points'] },
      ])
    })
  })

  it('reads the chapter and disposition after a parent faction in New Recruit text', () => {
    expect(fromBattleBaseText(blackTemplarsNewRecruit)).toMatchObject({
      faction: 'Black Templars',
      detachment: "Marshal's Household, Assault Brethren, and Tacticus Attack Force",
      disposition: 'Take and Hold',
      limit: 2000,
    })
  })

  it("reads Warmind's official app layout, which gives each detachment a line", () => {
    expect(fromBattleBaseText(warmindOfficial)).toMatchObject({
      name: 'Sanitised list',
      reportedPoints: 350,
      faction: 'Drukhari',
      detachment: 'Exhibition of Slaughter, Kabalite Cartel',
      disposition: 'Reconnaissance',
      limit: 2000,
      sizeName: 'Strike Force',
    })
  })

  it('reads list setup and units', () => {
    expect(fromBattleBaseText(exportText)).toEqual({
      name: 'CL 1K - Ammentar Destroyer Spearhead',
      reportedPoints: 990,
      faction: 'Necrons',
      detachment: 'Cursed Legion',
      disposition: 'Purge the Foe',
      limit: 1000,
      sizeName: 'Incursion',
      units: [
        {
          name: 'Lokhust Lord',
          leading: 'Lokhust Destroyers',
          warlord: true,
          points: 70,
          selections: [
            { name: "Lord's blade", count: 1 },
            { name: 'Resurrection Orb', count: 1 },
          ],
        },
        {
          name: 'Lokhust Destroyers',
          leading: null,
          leader: 'Lokhust Lord',
          warlord: false,
          points: 170,
          selections: [
            { name: 'Close combat weapon', count: 6 },
            { name: 'Gauss cannon', count: 6 },
          ],
        },
      ],
    })
  })

  it('does not claim unrelated text', () => {
    expect(fromBattleBaseText('Necrons\nLokhust Lord')).toBeNull()
  })

  it('reads the battle size printed above the detachments', () => {
    expect(
      fromBattleBaseText(
        exportText.replace(
          'Cursed Legion (2 Detachment Points)\nForce Dispositions: Purge the Foe\nIncursion (1,000 Points)',
          'Incursion (1,000 Points)\nCursed Legion (2 Detachment Points)\nForce Dispositions: Purge the Foe',
        ),
      ),
    ).toMatchObject({ faction: 'Necrons', detachment: 'Cursed Legion', disposition: 'Purge the Foe', limit: 1000 })
  })

  it("reads a title whose points wrapped onto their own line, under the player's note", () => {
    expect(
      fromBattleBaseText(exportText.replace('CL 1K - Ammentar Destroyer Spearhead (990 Points)', 'A note\n\nCL 1K\n\n(990 Points)')),
    ).toMatchObject({ name: 'CL 1K', reportedPoints: 990, faction: 'Necrons', detachment: 'Cursed Legion' })
  })

  it('reads a title that opens with a number', () => {
    expect(
      fromBattleBaseText(exportText.replace('CL 1K - Ammentar', '1 - Ammentar').replace('Exported with BattleBase', ''))?.reportedPoints,
    ).toBe(990)
  })

  it('reads a title without points', () => {
    expect(fromBattleBaseText(exportText.replace(' (990 Points)', '').replace('Exported with BattleBase', ''))).toMatchObject({
      name: 'CL 1K - Ammentar Destroyer Spearhead',
      faction: 'Necrons',
      limit: 1000,
    })
  })

  it('leaves out the errors the app lists above the units', () => {
    const errors = '\n\nERRORS\n• You are using more points (1,130) than your Battle Size allows (1,000).'
    expect(fromBattleBaseText(exportText.replace('Incursion (1,000 Points)', `Incursion (1,000 Points)${errors}`))).toEqual(
      fromBattleBaseText(exportText),
    )
  })

  it('keeps the units after the errors of a paste that lost its blank lines', () => {
    const errors = '\nERRORS\n• You are using more points (1,130) than your Battle Size allows (1,000).'
    const flat = (text: string) => text.replaceAll(/\n\n+/g, '\n')
    expect(fromBattleBaseText(flat(exportText.replace('Incursion (1,000 Points)', `Incursion (1,000 Points)${errors}`)))).toEqual(
      fromBattleBaseText(flat(exportText)),
    )
  })

  it('reads a battle size priced in the singular', () => {
    expect(fromBattleBaseText(exportText.replace('Incursion (1,000 Points)', 'Incursion (1,000 Point)'))?.limit).toBe(1000)
  })

  it("reads a unit's size printed after its name", () => {
    const parsed = fromBattleBaseText(exportText.replace('Lokhust Destroyers (170 Points)', 'Lokhust Destroyers x6 (170 Points)'))
    expect(parsed?.units[1]).toMatchObject({ name: 'Lokhust Destroyers', models: 6 })
  })

  it('reads a unit marked for a keyword footnote', () => {
    const parsed = fromBattleBaseText(
      exportText
        .replace('Lokhust Lord (70 Points)\n', 'Lokhust Lord (70 Points)*\n')
        .replace('Resurrection Orb\n', 'Resurrection Orb\n\n* This Datasheet also has the Battleline keyword\n'),
    )
    expect(parsed?.units.map((unit) => [unit.name, unit.selections.length])).toEqual([
      ['Lokhust Lord', 2],
      ['Lokhust Destroyers', 2],
    ])
  })

  it('reads a French attached group, whose heading numbers it before a last word', () => {
    const parsed = fromBattleBaseText(
      necronsOfficial.replace('ATTACHED UNITS\n\nAttached Unit 1', 'Unités Attachées\nUnité 1 Attachée').replace('Exported with', ''),
    )
    expect([parsed?.unread, parsed?.units[0]?.attachedToEntry]).toEqual([undefined, 1])
  })

  it('does not read a named game format as a unit', () => {
    expect(fromBattleBaseText(kingOfTheColosseumExport)?.units.map((unit) => unit.name)).toEqual(['Lokhust Lord', 'Immortals'])
  })

  it.each([
    ['Exported with App Version: v2.8.1 (149), Data Version: v946', 946],
    ['Exportada con la versión de la app: v2.4.0 (139), versión de los datos v925', 925],
  ])('reads the data version from "%s"', (footer, version) => {
    expect(fromBattleBaseText(exportText.replace('Exported with BattleBase, Data Version: v20260812', footer))?.dataVersion).toBe(version)
  })

  it('reads equipment nested under a model line', () => {
    const parsed = fromBattleBaseText(
      exportText.replace('    • 6x Close combat weapon\n    • 6x Gauss cannon', '    • 6x Lokhust Destroyer\n        ◦ 6x Gauss cannon'),
    )

    expect(parsed?.units[1]?.selections).toEqual([
      { name: 'Lokhust Destroyer', count: 6 },
      { name: 'Gauss cannon', count: 6, model: 'Lokhust Destroyer' },
    ])
  })

  it('reads a detachment name the app wrapped onto a second line', () => {
    const parsed = fromBattleBaseText(
      exportText.replace(
        'Cursed Legion (2 Detachment Points)',
        'Hypercrypt Legion y Punta de lanza\ndel Sudario celestial (3 Detachment Points)',
      ),
    )

    expect(parsed?.detachment).toBe('Hypercrypt Legion y Punta de lanza del Sudario celestial')
  })

  it("reads a model's first piece of wargear printed on the model's own line", () => {
    const parsed = fromBattleBaseText(
      exportText.replace('    • 6x Close combat weapon\n    • 6x Gauss cannon', '    • 6x Lokhust Destroyer     • 6x Gauss cannon'),
    )

    expect(parsed?.units[1]?.selections).toEqual([
      { name: 'Lokhust Destroyer', count: 6 },
      { name: 'Gauss cannon', count: 6, model: 'Lokhust Destroyer' },
    ])
  })

  it('reads support attachments', () => {
    const parsed = fromBattleBaseText(
      exportText
        .replace('Leading: Lokhust Destroyers', 'Supporting: Lokhust Destroyers')
        .replace('Leader: Lokhust Lord', 'Support: Lokhust Lord'),
    )

    expect(parsed?.units).toMatchObject([{ leading: 'Lokhust Destroyers' }, { leader: 'Lokhust Lord' }])
  })

  it('keeps every leader and support attachment in official-app groups', () => {
    expect(fromBattleBaseText(necronsOfficial)?.units.map((unit) => [unit.name, unit.attachedToEntry])).toEqual([
      ['Chronomancer', 1],
      ['Lokhust Heavy Destroyers', undefined],
      ['Lokhust Lord', 2],
      ['Lokhust Destroyers', undefined],
      ['Skorpekh Lord', 3],
      ['Skorpekh Destroyers', undefined],
      ['Nekrosor Ammentar', undefined],
    ])
  })

  it('reads an attachment the app marks with an asterisk', () => {
    const parsed = fromBattleBaseText(necronsOfficial.replaceAll('• Attached as:', '* Attached as:'))
    expect([parsed?.units.flatMap((unit) => unit.unread ?? []), parsed?.units[0]?.attachedToEntry]).toEqual([[], 1])
  })

  describe('an official-app list pasted through an app that writes its bullets as asterisks', () => {
    // "*" for each top-level bullet, "◦" nested under it, no blank lines, and no brackets or space before a unit's points.
    const pasted = necronsOfficial
      .replace(/ \((\d+) Points\)$/gm, '$1 Points')
      .replace(/^ {5}• /gm, '◦ ')
      .replace(/^ *• /gm, '* ')
      .replaceAll('\n\n', '\n')

    // An uncounted "*" line can't be told from a heading the player marked, so the Warlord's is reported, not read.
    it('reads every model and piece of wargear as the export does, and reports the "*" Warlord line', () => {
      const parsed = fromBattleBaseText(pasted)
      expect(parsed).toEqual(fromBattleBaseText(necronsOfficial.replace('• Warlord', '* Warlord')))
      expect(parsed?.units[0]?.unread).toEqual(['* Warlord'])
    })

    it.each([
      ['a heading the player marked under a unit', (list: string) => list.replace('\nCHARACTERS', '\n* Reserves\nCHARACTERS')],
      ['a marked attached-unit heading', (list: string) => list.replace('Attached Unit 2', '* Attached Unit 2')],
      ['a marked heading over another', (list: string) => list.replace('Attached Unit 2', '* Reserves\n* Attached Unit 2')],
      ['a marked heading inside a unit', (list: string) => list.replace(/^\* 1x Unmaker Gauntlet$/m, '* Reserves\n1x Unmaker Gauntlet')],
    ])('reads %s as a heading, not a bullet', (_, marked) => {
      const list = pasted.replace('* Warlord\n', '')
      const parsed = fromBattleBaseText(marked(list))
      expect(parsed?.units.map(({ warlord, attachedToEntry }) => ({ warlord, attachedToEntry }))).toEqual(
        fromBattleBaseText(list)?.units.map(({ warlord, attachedToEntry }) => ({ warlord, attachedToEntry })),
      )
    })

    it('splits a "*" line only before a counted piece, so no uncounted one is read as the Warlord', () => {
      const parsed = fromBattleBaseText(
        pasted.replace('* 6x Lokhust Destroyer\n◦ 6x Close combat weapon\n◦ 6x Gauss cannon', '* 6x Lokhust Destroyer     • Gauss cannon'),
      )
      expect(parsed?.units.map((unit) => unit.warlord)).toEqual(fromBattleBaseText(pasted)?.units.map((unit) => unit.warlord))
    })

    it('keeps a keyword footnote out of the marked unit', () => {
      const parsed = fromBattleBaseText(
        pasted
          .replace('Nekrosor Ammentar195 Points', 'Nekrosor Ammentar195 Points*')
          .replace('Exported with', '* This Datasheet also has the Battleline keyword\nExported with'),
      )
      expect(parsed?.units.at(-1)?.selections.map((selection) => selection.name)).toEqual([
        'Blade tail and whip coils',
        'Enmitic disintegrators',
        'Nullstone Field Generator (Aura)',
        'Unmaker Gauntlet',
      ])
    })

    it("reads a model's first piece of wargear printed on the model's own line, and the deeper pieces after it", () => {
      const parsed = fromBattleBaseText(
        exportText.replace(
          '    • 6x Close combat weapon\n    • 6x Gauss cannon',
          '    * 6x Lokhust Destroyer     * 6x Gauss cannon\n        * 6x Close combat weapon',
        ),
      )
      expect(parsed?.units[1]?.selections).toEqual([
        { name: 'Lokhust Destroyer', count: 6 },
        { name: 'Gauss cannon', count: 6, model: 'Lokhust Destroyer' },
        { name: 'Close combat weapon', count: 6, model: 'Lokhust Destroyer' },
      ])
    })

    // Without a declared Warlord, the one uncounted line is read as the Warlord, so a cut piece must never become one.
    const noWarlord = exportText.replace('    • Warlord\n', '')
    it.each([
      ['after a model on its line', '    * 6x Lokhust Destroyer     * 6x ', undefined],
      ['alone on its line', '    * 6x Lokhust Destroyer\n    * 1x ', ['• 1x']],
    ])('appoints no Warlord from a piece cut off after its count %s, and reports a cut line', (_, cut, unread) => {
      const parsed = fromBattleBaseText(noWarlord.replace('    • 6x Close combat weapon\n    • 6x Gauss cannon', cut))
      expect(parsed?.units.map((unit) => unit.warlord)).toEqual([false, false])
      expect(parsed?.units[1]?.unread).toEqual(unread)
    })

    const cutModel = '* 1x Lokhust Destroyer\n◦ 1x Gauss cannon\n* 5x\n◦ 5x Close combat weapon'
    const indented = cutModel.replace(/^\*/gm, '    *').replace(/^◦/gm, '        ◦')
    it.each([
      ['indented', exportText, indented],
      ['with no indent at all', exportText.replace(/^ +/gm, ''), cutModel.replaceAll('◦', '*')],
      ['in a paste marking a footnote', exportText.replace('(170 Points)', '(170 Points)*'), indented],
    ])('ends the model above a model line cut off after its count, %s', (_, list, cut) => {
      const parsed = fromBattleBaseText(list.replace(/^ *• 6x Close combat weapon\n *• 6x Gauss cannon/m, cut))
      expect(parsed?.units[1]?.selections.find((selection) => selection.name === 'Close combat weapon')).toEqual({
        name: 'Close combat weapon',
        count: 5,
      })
    })

    it('keeps the model over a piece cut off after its count', () => {
      const parsed = fromBattleBaseText(
        exportText.replace(
          '    • 6x Close combat weapon\n    • 6x Gauss cannon',
          '    • 6x Lokhust Destroyer\n        * 6x\n        * 6x Gauss cannon',
        ),
      )
      expect(parsed?.units[1]?.selections.at(-1)).toEqual({ name: 'Gauss cannon', count: 6, model: 'Lokhust Destroyer' })
    })

    it('reads no other "*" line as a bullet because of a cut one', () => {
      const parsed = fromBattleBaseText(noWarlord.replace('    • 6x Gauss cannon', '    * 1x\n    • 6x Gauss cannon\n* Reserves'))
      expect(parsed?.units.map((unit) => unit.warlord)).toEqual([false, false])
    })
  })

  it('reads an attachment whose bullet was typed as a full stop', () => {
    const parsed = fromBattleBaseText(necronsOfficial.replace('• Attached as: Leader', '. Attached as: Leader'))
    expect(parsed?.units.flatMap((unit) => unit.unread ?? [])).toEqual([])
  })

  it('reads a group the player named under the attached units heading', () => {
    const parsed = fromBattleBaseText(necronsOfficial.replace('Attached Unit 2', 'Destroyer cult'))
    expect(parsed?.units.find((unit) => unit.name === 'Lokhust Lord')?.attachedToEntry).toBe(2)
  })

  it("reads the attachment of a bodyguard whose first label is an enhancement's", () => {
    const parsed = fromBattleBaseText(
      necronsOfficial.replace('• Attached as: Bodyguard\n  • 6x', '• Enhancements: Dread Majesty\n• Attached as: Bodyguard\n  • 6x'),
    )
    expect(parsed?.units[3]?.selections.map((selection) => selection.name)).toEqual([
      'Enhancements: Dread Majesty',
      'Lokhust Destroyer',
      'Close combat weapon',
      'Gauss cannon',
    ])
  })

  it('keeps an official support marker out of equipment selections', () => {
    expect(fromBattleBaseText(necronsOfficial)?.units[0]?.selections).toEqual([
      { name: 'Chronomancer’s stave', count: 1 },
      { name: 'Enhancements: Murdermind', count: 1 },
    ])
  })

  describe('German official-app text', () => {
    const parsed = fromBattleBaseText(kriegGermanOfficial)

    it('reads the list setup', () => {
      expect(parsed).toMatchObject({
        name: 'Death Korps of Krieg',
        reportedPoints: 1995,
        faction: 'Astra Militarum',
        detachment: 'Siege Regiment',
        disposition: 'Störangriff',
        limit: 2000,
        sizeName: 'Einsatzverband',
      })
    })

    it('reads every unit across the German section headings', () => {
      expect(parsed?.units).toHaveLength(20)
    })

    it('attaches each leader to its bodyguard', () => {
      expect(parsed?.units.slice(0, 4).map((unit) => [unit.attachedToEntry, unit.entry])).toEqual([
        [1, undefined],
        [undefined, 1],
        [2, undefined],
        [undefined, 2],
      ])
    })

    it('reads the Warlord', () => {
      expect(parsed?.units.filter((unit) => unit.warlord).map((unit) => unit.name)).toEqual(['Lord Marshal Dreir'])
    })

    it('reads the Warlord beside a keyword footnote right under the last unit', () => {
      const lines = kriegGermanOfficial.split('\n')
      lines.splice(lines.findLastIndex((line) => /^\s*[•◦]/.test(line)) + 1, 0, '* Diese Datenkarte hat auch das Schlüsselwort Battleline')
      const footnoted = fromBattleBaseText(lines.join('\n'))
      expect(footnoted?.units.filter((unit) => unit.warlord).map((unit) => unit.name)).toEqual(['Lord Marshal Dreir'])
    })

    it('reads an enhancement under its translated label', () => {
      expect(parsed?.units[4]?.selections).toContainEqual({ name: 'Enhancements: Flash Grenades', count: 1, model: 'Lord Commissar' })
    })

    it('leaves nothing unread', () => {
      expect([parsed?.unread, ...(parsed?.units.map((unit) => unit.unread) ?? [])].filter(Boolean)).toEqual([])
    })

    it('reads thousands separated by a narrow no-break space', () => {
      expect(fromBattleBaseText(kriegGermanOfficial.replace('1 995', '1\u202f995'))?.reportedPoints).toBe(1995)
    })

    it('reads thousands separated by an apostrophe, as Swiss German writes them', () => {
      expect(fromBattleBaseText(kriegGermanOfficial.replace('1 995', "1'995").replace('2 000', "2'000"))?.limit).toBe(2000)
    })

    it('reads thousands separated by a typographic apostrophe', () => {
      expect(fromBattleBaseText(kriegGermanOfficial.replace('1 995', '1’995'))?.reportedPoints).toBe(1995)
    })
  })

  describe('hand-edited app text', () => {
    const handEdited = `Last Signal - Necrons (600 Points; Orb to add in builder)
Warhammer 40,000
Necrons
Incursion (1000 Points)
Cursed Legion
Force Disposition: Purge the Foe

CHARACTERS

Lokhust Lord (70 Points)
• Warlord
• 1 model
• 1x Lord's blade

OTHER DATASHEETS

Lokhust Destroyers (170 Points)
• 6 models
• 6x Gauss cannon

TOTAL ARMY POINTS: 600pts`

    it('reads the list setup around a game line and a note in the title', () => {
      expect(fromBattleBaseText(handEdited)).toMatchObject({
        name: 'Last Signal - Necrons',
        reportedPoints: 600,
        faction: 'Necrons',
        detachment: 'Cursed Legion',
        disposition: 'Purge the Foe',
        limit: 1000,
      })
    })

    it('reads model counts and skips the closing points total', () => {
      expect(fromBattleBaseText(handEdited)?.units).toEqual([
        { name: 'Lokhust Lord', models: 1, leading: null, warlord: true, selections: [{ name: "Lord's blade", count: 1 }], points: 70 },
        {
          name: 'Lokhust Destroyers',
          models: 6,
          leading: null,
          warlord: false,
          selections: [{ name: 'Gauss cannon', count: 6 }],
          points: 170,
        },
      ])
    })
  })

  describe('official-app text listing a model’s wargear under one bullet', () => {
    const parsed = fromBattleBaseText(spaceWolvesOfficial)

    it('reads the unbulleted wargear lines', () => {
      expect(parsed?.units[0]?.selections).toEqual([
        { name: 'Axe Morkai', count: 1 },
        { name: 'Storm Bolter', count: 1 },
        { name: 'Tyrnak and Fenrir', count: 1 },
      ])
    })

    it('leaves no line unread', () => {
      expect(parsed?.units.flatMap((unit) => unit.unread ?? [])).toEqual([])
    })

    it('reads an indented bullet as the wargear of the model above it', () => {
      expect(parsed?.units.find((unit) => unit.name === 'Wolf Guard Terminators')?.selections).toContainEqual({
        name: 'Relic Greataxe',
        count: 1,
        model: 'Wolf Guard Terminator Pack Leader',
      })
    })

    it('reads the list setup when the title line was not copied', () => {
      expect(fromBattleBaseText(spaceWolvesOfficial.replace('wolves go (2000 points)\n\n', ''))).toMatchObject({
        faction: 'Space Wolves',
        detachment: 'Assault Brethren, Saga of the Beastslayer and Stormlance Task Force',
        disposition: 'Purge the Foe',
        limit: 2000,
      })
    })
  })
})

describe("Praetorium's copy in the official app's layout", () => {
  const copy = `Blood Tithe (920 Points)

Chaos Space Marines
Veterans of the Long War (2 Detachment Points)
Force Disposition: Reconnaissance
Borrowed detachment: Pactbound Zealots
Strike Force (2,000 Points, budget 1,750)

CHARACTERS

Chaos Lord (90 Points)
  • Leading: Legionaries
  • Enhancement: Talisman of Burning Blood
  • 1x Plasma pistol

Cultist Firebrand (50 Points)
  • Joining: Chaos Lord

BATTLELINE

Legionaries (180 Points)
  • Leader: Chaos Lord
  • Mark of Khorne
  • 9x Legionary
     ◦ 9x Boltgun

OTHER DATASHEETS

Daemon Prince (340 Points)
  • Allegiance: Khorne

ALLIED UNITS

Bloodletters (110 Points)
  • Allied from: Chaos Daemons

Exported with Praetorium.gg v1.0.0
`

  it('reads the facts the official app has no line for', () => {
    expect(fromBattleBaseText(copy)).toMatchObject({
      detachment: 'Veterans of the Long War',
      disposition: 'Reconnaissance',
      borrowedDetachment: 'Pactbound Zealots',
      limit: 1750,
      sizeName: 'Strike Force',
      native: true,
      units: [
        { name: 'Chaos Lord', attachedToEntry: 3, selections: [{ name: 'Enhancements: Talisman of Burning Blood' }, {}] },
        { name: 'Cultist Firebrand', attachedToEntry: 1 },
        { name: 'Legionaries', selections: [{ name: 'Upgrade: Mark of Khorne', count: 1 }, {}, {}] },
        { name: 'Daemon Prince', allegiance: 'Khorne' },
        { name: 'Bloodletters', alliedFaction: 'Chaos Daemons' },
      ],
    })
  })

  it('joins each unit a host names as its Leader or Support, and keeps a colon in an upgrade', () => {
    const joined = fromBattleBaseText(`Escort (300 Points)

Necrons
No detachment
Strike Force (2,000 Points)

CHARACTERS

Overlord (85 Points)

Cryptek (70 Points)

Plasmancer (55 Points)
  • Supporting: Immortals

OTHER DATASHEETS

Immortals (100 Points)
  • Leader: Overlord
  • Support: Cryptek
  • Sigil: Eternal Dynasty

Exported with Praetorium.gg vtest
`)
    expect(joined?.units.map((unit) => [unit.name, unit.attachedToEntry, unit.leader ?? null])).toEqual([
      ['Overlord', 4, null],
      ['Cryptek', 4, null],
      ['Plasmancer', 4, null],
      ['Immortals', undefined, null],
    ])
    expect(joined?.units[3]?.selections).toMatchObject([{ name: 'Upgrade: Sigil: Eternal Dynasty', count: 1 }])
  })

  it('leaves the copies Praetorium wrote before it, with the same footer, to the readers of their layouts', () => {
    expect(isPraetoriumFamilyText(`${copy}Ruleset: chaos-space-marines\n`)).toBe(false)
    expect(isPraetoriumFamilyText(copy.replaceAll('  • ', '    • '))).toBe(false)
    expect(isPraetoriumFamilyText(`+++\n+ FACTION KEYWORD: Chaos Space Marines\n+++\n\nExported with Praetorium.gg v1.0.0\n`)).toBe(false)
    expect(isPraetoriumFamilyText(`Lord (150 Points)\n${'─'.repeat(30)}\nFaction: Necrons\n\nExported with Praetorium.gg v1.0.0\n`)).toBe(
      false,
    )
  })

  it("keeps an earlier copy's numbered entries when its bullets were pasted de-indented", () => {
    const earlier = fromBattleBaseText(`Escort (285 Points)

Necrons
No detachment
Strike Force (2,000 Points)

CHARACTERS

Overlord (85 Points)
  • Leading: Immortals
  • Roster entry: 3
  • Attached to entry: 2

BATTLELINE

Immortals (100 Points)
  • Roster entry: 1

Immortals (100 Points)
  • Roster entry: 2

Exported with Praetorium.gg v0.200.0
`)
    const [leader, , second] = earlier?.units ?? []
    expect(earlier?.units.find((unit) => unit.entry === leader?.attachedToEntry)).toBe(second)
  })

  it('reads a copy saved with Windows line endings, or titled like a setup line or a rule', () => {
    expect(fromBattleBaseText(copy.replaceAll('\n', '\r\n'))).toMatchObject({ borrowedDetachment: 'Pactbound Zealots', native: true })
    expect(isPraetoriumFamilyText(copy.replace('Blood Tithe', '+ Blood Tithe'))).toBe(true)
    expect(isPraetoriumFamilyText(copy.replace('Blood Tithe', '─ Blood Tithe'))).toBe(true)
    expect(fromBattleBaseText(copy.replace('Blood Tithe', 'Codex: Borrowed detachment: Blood Tithe'))).toMatchObject({
      name: 'Codex: Borrowed detachment: Blood Tithe',
      borrowedDetachment: 'Pactbound Zealots',
      native: true,
    })
  })

  it('keeps the setup of a list with no units, though its Detachments outnumber its other priced lines', () => {
    const empty = `Waiting room (0 Points)

World Eaters
Berzerker Warband (2 Detachment Points)
Brazen Engines (1 Detachment Point)
Butchers of Khorne (1 Detachment Point)
Force Disposition: Purge the Foe
Incursion (1,000 Points)

Exported with Praetorium.gg vtest
`
    expect(fromBattleBaseText(empty)).toMatchObject({
      faction: 'World Eaters',
      detachment: 'Berzerker Warband, Brazen Engines, Butchers of Khorne',
      disposition: 'Purge the Foe',
      limit: 1000,
      units: [],
    })
  })
})
