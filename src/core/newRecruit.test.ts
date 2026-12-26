import { describe, expect, it } from 'vitest'
import { fromNewRecruitShare, fromNewRecruitText, isNewRecruitLink, newRecruitShareId, type NewRecruitShare } from './newRecruit'

const exportText = `+++++++++++++++++++++++++++++++++++++++++++++++
+ FACTION KEYWORD: Xenos - Test Faction
+ DETACHMENT: Test Detachment (Test Rule)
+ FORCE DISPOSITION: Purge the Foe
+ TOTAL ARMY POINTS: 485pts
+
+ WARLORD: Char1: Test Leader
++++++++++++++++++++++++++++++++++++++++++++++

Char1: 1x Test Leader (50 pts): Warlord, Hover Device, Marker Device
Leading Test Squad

10x Test Squad (70 pts)
• 1x Test Sergeant: Guardian Device, Marker Device
• 9x Test Trooper
  Attached to Test Leader

3x Test Suits (100 pts)
• 1x Test Suit Leader: Marker Device, Shield Device, 2x Plasma weapon
• 2x Test Suit: 2 with Gun Device, Shield Device, 2x Plasma weapon

5x Test Scouts (100 pts)
• 4x Test Scout
    1 with Homing beacon
• 1x Test Scout Leader: Gun Device, Marker Device, Sidearm, Special weapon

Created with newrecruit.eu v35.51`

describe('NewRecruit text import', () => {
  it('reads list setup and units', () => {
    expect(fromNewRecruitText(exportText)).toEqual({
      name: 'Test Faction 485pts',
      reportedPoints: 485,
      faction: 'Xenos - Test Faction',
      detachment: 'Test Detachment',
      disposition: 'Purge the Foe',
      limit: 600,
      units: [
        {
          name: 'Test Leader',
          models: 1,
          leading: 'Test Squad',
          leader: null,
          warlord: true,
          selections: [
            { name: 'Hover Device', count: 1 },
            { name: 'Marker Device', count: 1 },
          ],
        },
        {
          name: 'Test Squad',
          models: 10,
          leading: null,
          leader: 'Test Leader',
          warlord: false,
          selections: [
            { name: 'Test Sergeant', count: 1 },
            { name: 'Guardian Device', count: 1 },
            { name: 'Marker Device', count: 1 },
            { name: 'Test Trooper', count: 9 },
          ],
        },
        {
          name: 'Test Suits',
          models: 3,
          leading: null,
          leader: null,
          warlord: false,
          selections: [
            { name: 'Test Suit Leader', count: 1 },
            { name: 'Marker Device', count: 1 },
            { name: 'Shield Device', count: 3 },
            { name: 'Plasma weapon', count: 6 },
            { name: 'Test Suit', count: 2 },
            { name: 'Gun Device', count: 2 },
          ],
        },
        {
          name: 'Test Scouts',
          models: 5,
          leading: null,
          leader: null,
          warlord: false,
          selections: [
            { name: 'Test Scout', count: 4 },
            { name: 'Homing beacon', count: 1 },
            { name: 'Test Scout Leader', count: 1 },
            { name: 'Gun Device', count: 1 },
            { name: 'Marker Device', count: 1 },
            { name: 'Sidearm', count: 1 },
            { name: 'Special weapon', count: 1 },
          ],
        },
      ],
    })
  })

  it('does not claim unrelated text', () => {
    expect(fromNewRecruitText('+ FACTION KEYWORD: Test Faction\n1x Test Unit (50 pts)')).toBeNull()
  })

  it('reads alternate bullets, standalone enhancements, non-breaking spaces, and numbered attachments', () => {
    const parsed = fromNewRecruitText(`+++++++++++++++++++++++++++++++++++++++++++++++
+ FACTION KEYWORD: Imperium - Test Faction
+ DETACHMENT: First\u00a0Detachment, Second\u00a0Detachment (Test Rule)
+ FORCE DISPOSITION: Take\u00a0and\u00a0Hold
+ TOTAL ARMY POINTS: 1,995pts
++++++++++++++++++++++++++++++++++++++++++++++

Char1: 1x Test Leader (160 pts): Test weapon
Enhancement: Test Relic (+30 pts)
Leading Test Unit[1]

5x Test Unit (215 pts)
* 3x Test Model (First loadout): 3 with First weapon
* 2x Test Model (Second loadout): 2 with Second weapon

Created with newrecruit.eu v35.46`)

    expect(parsed).toMatchObject({
      name: 'Test Faction 1995pts',
      detachment: 'First Detachment, Second Detachment',
      disposition: 'Take and Hold',
      limit: 2000,
      units: [
        {
          name: 'Test Leader',
          leading: 'Test Unit',
          selections: [
            { name: 'Test weapon', count: 1 },
            { name: 'Enhancement: Test Relic', count: 1 },
          ],
        },
        {
          name: 'Test Unit',
          models: 5,
          selections: [
            { name: 'Test Model (First loadout)', count: 3 },
            { name: 'First weapon', count: 3 },
            { name: 'Test Model (Second loadout)', count: 2 },
            { name: 'Second weapon', count: 2 },
          ],
        },
      ],
    })
  })

  const compact = (units: string) =>
    fromNewRecruitText(`+++++++++++++++++++++++++++++++++++++++++++++++
+ FACTION KEYWORD: Xenos - Necrons
+ TOTAL ARMY POINTS: 2000pts
+++++++++++++++++++++++++++++++++++++++++++++++

${units}

Created with newrecruit.eu v36.17`)

  it('counts what a model group holds after a choice the whole unit takes', () => {
    const parsed = compact('3x Skorpekh Destroyers (85 pts): Plasmacyte, 3 with Skorpekh hyperphase weapons')
    expect(parsed?.units[0]?.selections).toEqual([
      { name: 'Plasmacyte', count: 1 },
      { name: 'Skorpekh hyperphase weapons', count: 3 },
    ])
  })

  it("reads a unit's wargear wrapped onto the line under its header", () => {
    const parsed = compact('12x Inquisitorial Agents (100 pts):\n2x Tome-skull\n• 10x Agent: 10 with Agent firearm')
    expect(parsed?.units[0]?.selections[0]).toEqual({ name: 'Tome-skull', count: 2 })
  })

  it('reads the unit a character supports as the one it joins', () => {
    const parsed = compact('Char1: 1x Technomancer (80 pts): Staff of light\nSupporting Canoptek Wraiths[2]')
    expect(parsed?.units[0]?.leading).toBe('Canoptek Wraiths')
  })

  it('reads a Praetorium compact export whose footer was removed', () => {
    const parsed = fromNewRecruitText(`+++++++++++++++++++++++++++++++++++++++++++++++
+ ROSTER NAME: Test list
+ FACTION KEYWORD: Test Faction
+ DETACHMENT: Test Detachment
+ BATTLE SIZE: 1000pts
+ TOTAL ARMY POINTS: 600pts
+++++++++++++++++++++++++++++++++++++++++++++++

1x Test Leader (60 pts): Warlord
• 1x Test weapon: with a colon
Roster entry: 1`)

    expect(parsed?.units).toEqual([
      {
        name: 'Test Leader',
        models: 1,
        entry: 1,
        leading: null,
        leader: null,
        warlord: true,
        selections: [{ name: 'Test weapon: with a colon', count: 1 }],
      },
    ])
  })
})

describe('New Recruit share links', () => {
  it.each([
    ['a pasted list link', ' https://www.newrecruit.eu/app/list/AbC123xyz \n', true],
    ['a link pasted without its scheme', 'newrecruit.eu/app/list/AbC123xyz', true],
    ['an exported text', exportText, false],
    ['another site', 'https://newrecruit.eu.example.com/app/list/AbC123xyz', false],
  ])('tells whether %s is a list link', (_, pasted, link) => {
    expect(isNewRecruitLink(pasted)).toBe(link)
  })
})

/** A shared list as New Recruit's selection tree holds it, with its setup named in German as a translated list is. */
function shared(): NewRecruitShare {
  const leaf = (name: string, amount?: number) => ({ name, ...(amount === undefined ? {} : { amount }), options: [] })
  return {
    name: 'Die Jungs',
    totalCost: 140,
    army: {
      name: 'Die Jungs',
      options: [
        {
          name: 'Xenos - Orks',
          options: [
            {
              name: 'Army Roster',
              options: [
                {
                  name: 'Konfiguration',
                  option_id: '4ac9-fd30-1e3d-b249',
                  options: [
                    { name: 'Kampfgrösse', option_id: '564e-fbc6-5266-3ea4', options: [leaf('Angriffsstreitmacht (2.000 Punkte)', 1)] },
                    {
                      name: 'Kontingent',
                      option_id: '73c2-d0ed-3c7e-7e17',
                      options: [{ name: 'Kontingent', options: [leaf('War Horde', 1)] }],
                    },
                    { name: 'Force Disposition', option_id: '2f69-9148-45b4-86a8', options: [leaf('Take and Hold', 1)] },
                  ],
                },
                {
                  name: 'Character',
                  options: [
                    {
                      name: 'Warboss',
                      uid: 'boss',
                      amount: 1,
                      options: [leaf('Warlord', 1), { name: 'Wargear', options: [leaf('Big Choppa'), leaf('Slugga', 1)] }],
                    },
                  ],
                },
                {
                  name: 'Battleline',
                  options: [
                    {
                      name: 'Boyz',
                      uid: 'boyz',
                      amount: 1,
                      associated: [{ uid: 'boss' }],
                      options: [
                        { name: '1-2 Nobz', options: [{ name: 'Nob', amount: 1, options: [leaf('Big Choppa', 1)] }] },
                        { name: '9-18 Boyz', options: [{ name: 'Boy', amount: 9, options: [leaf('Choppa', 1), leaf('Slugga', 0)] }] },
                      ],
                    },
                  ],
                },
                { name: 'Reference', option_id: 'eef1-be80-500a-edfc', options: [leaf("Martial Ka'tah Reference", 1)] },
              ],
            },
          ],
        },
      ],
    },
  }
}

describe('fromNewRecruitShare', () => {
  it('reads a translated list’s setup by its BattleScribe ids', () => {
    expect(fromNewRecruitShare(shared())).toMatchObject({
      faction: 'Xenos - Orks',
      detachment: 'War Horde',
      disposition: 'Take and Hold',
      limit: 2000,
    })
  })

  it('counts each model and the choices it carries, leaving out a choice taken none of', () => {
    expect(fromNewRecruitShare(shared())!.units[1]).toMatchObject({
      name: 'Boyz',
      models: 10,
      selections: [
        { name: 'Nob', count: 1 },
        { name: 'Big Choppa', count: 1, model: 'Nob' },
        { name: 'Boy', count: 9 },
        { name: 'Choppa', count: 9, model: 'Boy' },
      ],
    })
  })

  it('names what it holds as the catalogue does, for a list New Recruit shows in another language', () => {
    const named = (id: string) => ({ boy: { name: 'Boy', model: true } })[id]
    const share = shared()
    const boy = share.army.options[0]!.options[0]!.options[2]!.options[0]!.options[1]!.options[0]!
    Object.assign(boy, { name: 'Junge', option_id: 'boy' })
    expect(fromNewRecruitShare(share, named)!.units[1]!.selections.slice(2)).toEqual([
      { name: 'Boy', count: 9 },
      { name: 'Choppa', count: 9, model: 'Boy' },
    ])
  })

  it('reads the Warlord and the unit a character joins', () => {
    expect(fromNewRecruitShare(shared())!.units[0]).toMatchObject({
      warlord: true,
      attachedToEntry: 2,
      selections: [
        { name: 'Big Choppa', count: 1 },
        { name: 'Slugga', count: 1 },
      ],
    })
  })

  it('reads a Warlord wrapping the variant a detachment names', () => {
    const share = shared()
    const boss = share.army.options[0]!.options[0]!.options[1]!.options[0]!
    boss.options[0] = { name: 'Warlord', amount: 1, options: [{ name: 'Militarum Tempestus Warlord', amount: 1, options: [] }] }
    expect(fromNewRecruitShare(share)!.units[0]).toMatchObject({
      warlord: true,
      selections: [
        { name: 'Big Choppa', count: 1 },
        { name: 'Slugga', count: 1 },
      ],
    })
  })

  it('leaves out the rules reminders in the reference category', () => {
    expect(fromNewRecruitShare(shared())!.units.map((unit) => unit.name)).toEqual(['Warboss', 'Boyz'])
  })

  describe('a Crusade force', () => {
    const crusade = () => {
      const share = shared()
      const categories = share.army.options[0]!.options[0]!.options
      const setup = categories[0]!
      categories.splice(
        0,
        1,
        { name: 'Order of Battle', option_id: 'ac7e-be7b-eb02-4752', options: [{ name: 'Order of Battle', amount: 1, options: [] }] },
        {
          name: 'Configuration',
          option_id: '4ac9-fd30-1e3d-b249',
          options: [{ name: 'Show/Hide Options', option_id: 'e8ef-836a-a9d1-901d', amount: 1, options: [] }],
        },
        { name: 'Crusade Army', options: [setup] },
      )
      return share
    }

    it('reads the setup from its Crusade Army entry', () => {
      expect(fromNewRecruitShare(crusade())).toMatchObject({ detachment: 'War Horde', disposition: 'Take and Hold', limit: 2000 })
    })

    it('leaves out its Order of Battle and setup entries', () => {
      expect(fromNewRecruitShare(crusade())!.units.map((unit) => unit.name)).toEqual(['Warboss', 'Boyz'])
    })
  })

  it('reads no disposition when none is chosen', () => {
    const share = shared()
    share.army.options[0]!.options[0]!.options[0]!.options[2]!.options = []
    expect(fromNewRecruitShare(share)!.disposition).toBeNull()
  })

  describe('a bundle of wargear on a model', () => {
    const pieces = () => [
      { name: 'Slugga', amount: 1, options: [] },
      { name: 'Choppa', amount: 1, options: [] },
    ]
    const withBundle = () => {
      const share = shared()
      const nob = share.army.options[0]!.options[0]!.options[2]!.options[0]!.options[0]!.options[0]!
      nob.options = [{ name: 'Slugga w/ Choppa', option_id: 'bundle', amount: 1, options: pieces() }]
      return share
    }

    it('reads only its pieces when the catalogue no longer has the bundle', () => {
      expect(fromNewRecruitShare(withBundle())!.units[1]!.selections.slice(1, 3)).toEqual([
        { name: 'Slugga', count: 1, model: 'Nob' },
        { name: 'Choppa', count: 1, model: 'Nob' },
      ])
    })

    it('counts no model for one on a single-model datasheet', () => {
      const share = shared()
      const warboss = share.army.options[0]!.options[0]!.options[1]!.options[0]!
      warboss.options = [
        {
          name: 'Wargear',
          options: [{ name: 'Slugga w/ Choppa', option_id: 'bundle', amount: 1, options: pieces() }],
        },
      ]
      expect(fromNewRecruitShare(share)!.units[0]).toMatchObject({
        models: 1,
        selections: [
          { name: 'Slugga', count: 1 },
          { name: 'Choppa', count: 1 },
        ],
      })
    })

    it('counts no model for those the catalogue still offers on a single-model datasheet', () => {
      const share = shared()
      const warboss = share.army.options[0]!.options[0]!.options[1]!.options[0]!
      const bundle = () => ({ name: 'Slugga w/ Choppa', option_id: 'bundle', amount: 1, options: pieces() })
      warboss.options = [
        {
          name: 'Wargear',
          options: [
            { name: 'Left arm', options: [bundle()] },
            { name: 'Right arm', options: [bundle()] },
          ],
        },
      ]
      const named = (id: string) => ({ bundle: { name: 'Slugga & Choppa', model: false } })[id]
      expect(fromNewRecruitShare(share, named)!.units[0]!.models).toBe(1)
    })

    it('reads only the pieces of one named after the groups they are chosen in', () => {
      const share = shared()
      const captain = share.army.options[0]!.options[0]!.options[1]!.options[0]!
      captain.options = [
        {
          name: 'Wargear',
          options: [
            {
              name: 'Pistol, Master-crafted Bolter & Melee Weapon',
              option_id: 'bundle',
              amount: 1,
              options: [
                { name: 'Melee Weapon', options: [{ name: 'Power fist', amount: 1, options: [] }] },
                { name: 'Pistol', options: [{ name: 'Heavy Bolt Pistol', amount: 1, options: [] }] },
                { name: 'Replace Bolter', options: [{ name: 'Master-crafted Bolter', amount: 1, options: [] }] },
              ],
            },
          ],
        },
      ]
      const named = (id: string) => ({ bundle: { name: 'Pistol, Master-crafted Bolter & Melee Weapon', model: false } })[id]
      expect(fromNewRecruitShare(share, named)!.units[0]).toMatchObject({
        models: 1,
        selections: [
          { name: 'Power fist', count: 1 },
          { name: 'Heavy Bolt Pistol', count: 1 },
          { name: 'Master-crafted Bolter', count: 1 },
        ],
      })
    })

    it('keeps a bundle the catalogue still offers', () => {
      const named = (id: string) => ({ bundle: { name: 'Slugga & Choppa', model: false } })[id]
      expect(fromNewRecruitShare(withBundle(), named)!.units[1]!.selections[1]).toEqual({ name: 'Slugga & Choppa', count: 1, model: 'Nob' })
    })
  })

  it('counts the models New Recruit groups under a loadout choice', () => {
    const share = shared()
    const boyz = share.army.options[0]!.options[0]!.options[2]!.options[0]!
    boyz.options[1] = {
      name: '9-18 Boyz',
      options: [
        {
          name: '9 choppas',
          option_id: 'choppas',
          amount: 1,
          options: [{ name: 'Boy', option_id: 'boy', amount: 9, options: [{ name: 'Choppa', amount: 1, options: [] }] }],
        },
      ],
    }
    const known = (id: string) => ({ choppas: { name: '9 choppas', model: false }, boy: { name: 'Boy', model: true } })[id]
    expect(fromNewRecruitShare(share, known)!.units[1]!.models).toBe(10)
  })

  it('finds the list id in a share link', () => {
    expect(newRecruitShareId('https://www.newrecruit.eu/app/list/Z6dRw?ref=x')).toBe('Z6dRw')
  })
})
