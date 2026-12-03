import { describe, expect, it } from 'vitest'
import { fromBattleBaseText } from './battlebase'
import { fromWtcText } from './wtcText'
import { warmindWtc } from './rosterText.fixtures'
import { necronsOfficial } from './rosterText.necrons.fixture'

// Shortened from a published event list, with the player and team removed.
const officialLayout = `+++++++++++++++++++++++++++++++++++++++++++++++
+ FACTION KEYWORD: Xenos - T'au Empire
+ DETACHMENT: Retaliation Cadre (Bonded Heroes)
+ FORCE DISPOSITION: Purge the Foe
+ TOTAL ARMY POINTS: 2000pts
+
+ WARLORD: Char1: Commander Farsight
+ ENHANCEMENT: Starflare Ignition System (on Char2: Commander in Enforcer Battlesuit)
+ NUMBER OF UNITS: 3
+++++++++++++++++++++++++++++++++++++++++++++++

Attached Units

Attached Unit 1

Commander Farsight (70 pts)
• Attached as: Leader (Character)
• 1x Dawn Blade
• Warlord

Crisis Fireknife Battlesuits (130 pts)
• Attached as: Bodyguard
• 1x Crisis Fireknife Shas’vre
• Marker Drone, Shield Drone

CHARACTER

Commander in Enforcer Battlesuit (100 pts)
• 4x Missile pod
• Starflare Ignition System (+20 pts)

Created with newrecruit.eu v35.79`

describe('WTC text import', () => {
  it('reads asterisked attachments and wargear continued on unbulleted lines', () => {
    const parsed = fromWtcText(
      officialLayout.replaceAll('• Attached as:', '* Attached as:').replace('• 1x Dawn Blade\n', '• 1x Dawn Blade\n  1x Plasma rifle\n'),
    )
    expect([parsed?.unread, parsed?.units[0]?.unread, parsed?.units[0]?.selections, parsed?.units[0]?.attachedToEntry]).toEqual([
      undefined,
      undefined,
      [
        { name: 'Dawn Blade', count: 1 },
        { name: 'Plasma rifle', count: 1 },
      ],
      1,
    ])
  })

  it('reads the official app layout under a WTC header', () => {
    expect(fromWtcText(officialLayout)).toEqual({
      name: "T'au Empire 2000pts",
      reportedPoints: 2000,
      faction: "Xenos - T'au Empire",
      detachment: 'Retaliation Cadre',
      disposition: 'Purge the Foe',
      limit: null,
      units: [
        {
          name: 'Commander Farsight',
          selections: [{ name: 'Dawn Blade', count: 1 }],
          leading: null,
          warlord: true,
          attachedToEntry: 1,
        },
        {
          name: 'Crisis Fireknife Battlesuits',
          selections: [
            { name: 'Crisis Fireknife Shas’vre', count: 1 },
            { name: 'Marker Drone', count: 1 },
            { name: 'Shield Drone', count: 1 },
          ],
          leading: null,
          warlord: false,
          entry: 1,
        },
        {
          name: 'Commander in Enforcer Battlesuit',
          selections: [
            { name: 'Missile pod', count: 4 },
            { name: 'Starflare Ignition System', count: 1 },
          ],
          leading: null,
          warlord: false,
        },
      ],
    })
  })

  it('reads the model line each piece of wargear is indented under', () => {
    const parsed = fromWtcText(`+ FACTION KEYWORD: Chaos - World Eaters

Khorne Berzerkers (180 pts)
• 1x Khorne Berzerker Champion
    • 1x Chainblade
• 9x Khorne Berzerker
    • 9x Chainblade
    • Icon of Khorne`)
    expect(parsed?.units[0]?.selections.find((selection) => selection.name === 'Icon of Khorne')?.model).toBe('Khorne Berzerker')
  })

  it("reads Warmind's tournament layout, both detachments, and a named battle size", () => {
    const parsed = fromWtcText(warmindWtc)
    expect(parsed).toMatchObject({
      detachment: 'Exhibition of Slaughter, Kabalite Cartel',
      limit: 2000,
      sizeName: 'Strike Force',
      reportedPoints: 350,
      disposition: 'Reconnaissance',
    })
    expect(parsed?.units.map((unit) => [unit.name, unit.models, unit.warlord, unit.unread])).toEqual([
      ['Archon', 1, true, undefined],
      ['Kabalite Warriors', 10, false, undefined],
      ['Venom', 1, false, undefined],
      ['Venom', 1, false, undefined],
    ])
    expect(parsed?.units[0]?.selections).toContainEqual({ name: 'Enhancement: Informant Network', count: 1 })
  })

  it('reads a whole official-app export pasted under the header, setup and all', () => {
    const header = officialLayout.slice(0, officialLayout.indexOf('\n\nAttached Units'))
    const parsed = fromWtcText(`${header}\n\n${necronsOfficial}`)
    expect([parsed?.unread, parsed?.units.length]).toEqual([undefined, fromBattleBaseText(necronsOfficial)?.units.length])
  })

  it('reads counted units priced in points with each model group and its wargear', () => {
    const counted = fromWtcText(`+++++++++++++++++++++++++++++++++++++++++++++++
+ FACTION KEYWORD: Imperium - Adeptus Mechanicus
+ DETACHMENT: Skitarii Hunter Cohort
+++++++++++++++++++++++++++++++++++++++++++++++

BATTLELINE

10x Skitarii Rangers (85 points)
• 9x Skitarii Rangers: Close combat weapon and Galvanic rifle
• 1x Skitarii Ranger Alpha: Arc pistol and Arc maul`)
    expect(counted?.units.map(({ name, models, selections }) => ({ name, models, selections }))).toEqual([
      {
        name: 'Skitarii Rangers',
        models: 10,
        selections: [
          { name: 'Skitarii Rangers', count: 9 },
          { name: 'Close combat weapon', count: 9, model: 'Skitarii Rangers' },
          { name: 'Galvanic rifle', count: 9, model: 'Skitarii Rangers' },
          { name: 'Skitarii Ranger Alpha', count: 1 },
          { name: 'Arc pistol', count: 1, model: 'Skitarii Ranger Alpha' },
          { name: 'Arc maul', count: 1, model: 'Skitarii Ranger Alpha' },
        ],
      },
    ])
  })

  it('reads compact units priced in points rather than pts', () => {
    const compact = fromWtcText(`+++++++++++++++++++++++++++++++++++++++++++++++
+ FACTION KEYWORD: Xenos - T'au Empire
+++++++++++++++++++++++++++++++++++++++++++++++

Char1: 1x Cadre Fireblade (50 points): Close combat weapon, Fireblade pulse rifle
Enhancement: Strategic Conqueror (+15 pts)`)
    expect(compact?.units.map((unit) => unit.name)).toEqual(['Cadre Fireblade'])
  })

  it('needs a faction keyword', () => {
    expect(fromWtcText('CHARACTER\n\nLokhust Lord (70 pts)')).toBeNull()
  })
})

it('reads a compact list that names what each leader joins on its own line', () => {
  const list = fromWtcText(`+++++++++++++++++++++++++++++++++++++++++++++++
+ FACTION KEYWORD: Xenos - Necrons
+ TOTAL ARMY POINTS: 2000pts
+++++++++++++++++++++++++++++++++++++++++++++++

Char1: 1x Lokhust Lord (80 pts): 1x Staff of light
Leading: Lokhust Destroyers
1x Lokhust Destroyers (75 pts): 3x Gauss cannon
`)
  expect(list?.units.map(({ leading, unread }) => [leading, unread])).toEqual([
    ['Lokhust Destroyers', undefined],
    [null, undefined],
  ])
})
