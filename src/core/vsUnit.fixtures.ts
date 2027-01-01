import { vsDataDefinitions } from './vsDataConstruction'
import { record, releaseOf } from './vsRecord.fixtures'

/**
 * A small book: a squad whose sergeant and troopers swap rifles, a Character, a band of two freely counted models, a
 * tank whose sponsons come as one pair of flamers, and Character units whose Warlord model the roster can change.
 */
export const definitions = vsDataDefinitions(
  releaseOf({
    faction: { host: record('Host', {}), titans: record('Titans', { withoutDetachments: { warlords: ['titans.walker.walker'] } }) },
    detachment: {
      'host.vanguard': record('Vanguard', { faction: 'host' }),
      'host.rearguard': record('Rearguard', { faction: 'host' }),
      'host.court': record('Court', { faction: 'host', warlords: ['host.retinue.herald'] }),
      'host.conclave': record('Conclave', { faction: 'host', requiredWarlords: ['host.retinue.herald'] }),
    },
    enhancement: {
      'host.vanguard.banner': record('Banner', {
        detachment: 'host.vanguard',
        type: 'model',
        eligibility: { anyOf: [{ keywords: ['INFANTRY'] }] },
      }),
    },
    allegiance: { 'host.vanguard.red': record('Red', {}), 'host.vanguard.blue': record('Blue', {}) },
    unit: {
      'host.squad': record('Squad', {
        faction: 'host',
        keywords: ['INFANTRY'],
        sizes: [5, 10],
        allegiances: [
          {
            choices: ['host.vanguard.red', 'host.vanguard.blue'],
            detachment: 'host.vanguard',
            required: true,
            requires: { 'host.vanguard.red': 'host.cannon' },
          },
        ],
      }),
      'host.captain': record('Captain', { faction: 'host', keywords: ['INFANTRY', 'CHARACTER'], sizes: [1] }),
      'host.primarch': record('Primarch', { faction: 'host', keywords: ['MONSTER', 'CHARACTER'], sizes: [1] }),
      // Two caps of one sword that share the rifle's swap, as a Space Marines Captain's do.
      'host.knight': record('Knight', {
        faction: 'host',
        keywords: ['INFANTRY', 'CHARACTER'],
        sizes: [1],
        optionGroups: [
          { max: 1, options: [{ option: 'host.knight.knight-pistol' }, { option: 'host.knight.knight-rifle' }] },
          { max: 1, options: [{ option: 'host.knight.knight-rifle' }, { option: 'host.knight.knight-cannon' }] },
        ],
      }),
      'host.command': record('Command Squad', { faction: 'host', keywords: ['INFANTRY'], sizes: [5] }),
      'host.brood': record('Brood', { faction: 'host', keywords: [], sizes: [10] }),
      'host.veterans': record('Veterans', {
        faction: 'host',
        keywords: ['CHARACTER'],
        sizes: [3],
        uniformOptions: [['host.veterans.sergeant-pistol', 'host.veterans.veteran-pistol']],
      }),
      'titans.walker': record('Walker', { faction: 'titans', keywords: ['TITANIC'], sizes: [1] }),
      // Its amulet is the unit's, as a Strike Team's support turret.
      'host.band': record('Band', {
        faction: 'host',
        keywords: [],
        sizes: [4],
        defaultModels: { 'host.band.archer': 4 },
        wargear: { 'host.amulet': 1 },
      }),
      'host.tank': record('Tank', { faction: 'host', keywords: ['VEHICLE'], sizes: [1] }),
      // A Character unit whose Warlord is its one CHARACTER model, unless a Detachment names another.
      'host.retinue': record('Retinue', { faction: 'host', keywords: ['INFANTRY', 'CHARACTER'], sizes: [3] }),
      // A Character unit with one leader among its models, none of them a CHARACTER of its own.
      'host.pack': record('Pack', { faction: 'host', keywords: ['CHARACTER'], sizes: [4] }),
      // Sworn to Red, which arms them with pistols, outside the Rearguard; each takes a blade or a charm, not both.
      'host.oathsworn': record('Oathsworn', {
        faction: 'host',
        keywords: ['INFANTRY'],
        sizes: [2],
        allegiances: [
          { choices: ['host.vanguard.blue'], detachment: 'host.rearguard', required: true },
          { choices: ['host.vanguard.red'], required: true, requires: { 'host.vanguard.red': 'host.pistol' } },
        ],
        defaults: { 'host.oathsworn.blade': { 'host.sword': 2 } },
        optionGroups: [{ per: 'carrier', max: 1, options: [{ option: 'host.oathsworn.blade' }, { option: 'host.oathsworn.charm' }] }],
      }),
    },
    model: {
      'host.squad.sergeant': record('Sergeant', { unit: 'host.squad', min: 1, max: 1, wargear: { 'host.rifle': 1 } }),
      'host.squad.trooper': record('Trooper', {
        unit: 'host.squad',
        min: 4,
        max: 9,
        bySize: [
          { size: 5, min: 4, max: 4 },
          { size: 10, min: 9, max: 9 },
        ],
        wargear: {
          'host.rifle': 1,
        },
      }),
      'host.captain.captain': record('Captain', { unit: 'host.captain', min: 1, max: 1, wargear: { 'host.rifle': 1 } }),
      'host.primarch.primarch': record('Primarch', {
        unit: 'host.primarch',
        min: 1,
        max: 1,
        wargear: { 'host.pistol': 1, 'host.sword': 2, 'host.flamers': 1 },
        warlord: 'required',
      }),
      'host.knight.knight': record('Knight', {
        unit: 'host.knight',
        min: 1,
        max: 1,
        wargear: { 'host.pistol': 1, 'host.rifle': 1, 'host.cannon': 1 },
      }),
      'host.command.guard': record('Guard', { unit: 'host.command', min: 1, max: 1, wargear: { 'host.rifle': 1 } }),
      'host.command.commander': record('Commander', {
        unit: 'host.command',
        min: 1,
        max: 1,
        wargear: { 'host.pistol': 1 },
        keywords: ['CHARACTER'],
      }),
      'host.command.trooper': record('Trooper', { unit: 'host.command', min: 3, max: 3, wargear: { 'host.rifle': 1 } }),
      'host.veterans.sergeant': record('Sergeant', {
        unit: 'host.veterans',
        min: 1,
        max: 1,
        wargear: { 'host.pistol': 1 },
        warlord: false,
      }),
      'host.veterans.veteran': record('Veteran', { unit: 'host.veterans', min: 2, max: 2, wargear: { 'host.pistol': 1 }, warlord: false }),
      'host.brood.gaunt': record('Gaunt', { unit: 'host.brood', min: 10, max: 10, wargear: { 'host.fleshborer': 1 } }),
      'titans.walker.walker': record('Walker', { unit: 'titans.walker', min: 1, max: 1, wargear: {} }),
      'host.band.archer': record('Archer', { unit: 'host.band', min: 0, max: 4, wargear: {} }),
      'host.band.spear': record('Spear', { unit: 'host.band', min: 0, max: 4, wargear: {} }),
      'host.tank.tank': record('Tank', { unit: 'host.tank', min: 1, max: 1, wargear: { 'host.cannon': 1 } }),
      'host.retinue.aide': record('Aide', { unit: 'host.retinue', min: 1, max: 1, wargear: {}, warlord: false }),
      'host.retinue.herald': record('Herald', { unit: 'host.retinue', min: 1, max: 1, wargear: {} }),
      'host.retinue.lord': record('Lord', { unit: 'host.retinue', min: 1, max: 1, wargear: {}, keywords: ['CHARACTER'] }),
      'host.pack.alpha': record('Alpha', { unit: 'host.pack', min: 1, max: 1, wargear: {}, warlord: false }),
      'host.pack.beast': record('Beast', { unit: 'host.pack', min: 2, max: 2, wargear: {} }),
      'host.pack.leader': record('Leader', { unit: 'host.pack', min: 1, max: 1, wargear: {} }),
      'host.oathsworn.warrior': record('Warrior', { unit: 'host.oathsworn', min: 2, max: 2, wargear: { 'host.rifle': 1 } }),
    },
    'roster-option': {
      'host.veterans.sergeant-pistol': record('Sergeant pistol', {
        unit: 'host.veterans',
        carrier: 'host.veterans.sergeant',
        per: 'carrier',
        choose: { min: 0, max: 1 },
        uniform: true,
        substitutes: ['host.spike'],
        replaces: { 'host.pistol': 1 },
        choices: ['host.sword', 'host.spike'],
      }),
      'host.veterans.veteran-pistol': record('Veteran pistol', {
        unit: 'host.veterans',
        carrier: 'host.veterans.veteran',
        per: 'carrier',
        choose: { min: 0, max: 1 },
        uniform: true,
        substitutes: ['host.spike'],
        replaces: { 'host.pistol': 1 },
        choices: ['host.sword', 'host.spike'],
      }),
      'host.brood.fleshborer': record('Gaunt fleshborer', {
        unit: 'host.brood',
        carrier: 'host.brood.gaunt',
        per: 'carrier',
        choose: { min: 0, max: 1 },
        uniform: true,
        substitutes: ['host.spike'],
        replaces: { 'host.fleshborer': 1 },
        choices: ['host.devourer', 'host.spike', 'host.spinefist'],
        caps: [{ choices: ['host.spike'], max: 1 }],
      }),
      'host.squad.sergeant-rifle': record('Sergeant rifle', {
        unit: 'host.squad',
        carrier: 'host.squad.sergeant',
        per: 'carrier',
        choose: { min: 0, max: 1 },
        replaces: { 'host.rifle': 1 },
        choices: ['host.sword', 'host.pistol'],
      }),
      'host.captain.captain-wargear': record('Captain wargear', {
        unit: 'host.captain',
        carrier: 'host.captain.captain',
        per: 'carrier',
        choose: { min: 0, max: 1 },
        choices: ['host.orb', 'host.amulet'],
      }),
      ...Object.fromEntries(
        ['pistol', 'rifle', 'cannon'].map((weapon) => [
          `host.knight.knight-${weapon}`,
          record(`Knight ${weapon}`, {
            unit: 'host.knight',
            carrier: 'host.knight.knight',
            per: 'carrier',
            choose: { min: 0, max: 1 },
            replaces: { [`host.${weapon}`]: 1 },
            choices: ['host.sword'],
          }),
        ]),
      ),
      'host.squad.trooper-rifle': record('Trooper rifle', {
        unit: 'host.squad',
        carrier: 'host.squad.trooper',
        per: 'carrier',
        choose: { min: 0, max: 1 },
        replaces: { 'host.rifle': 1 },
        choices: ['host.cannon'],
        caps: [{ choices: ['host.cannon'], max: 1 }],
      }),
      'host.tank.hull': record('Tank hull', {
        unit: 'host.tank',
        carrier: 'host.tank.tank',
        per: 'carrier',
        choose: { min: 0, max: 1 },
        replaces: { 'host.cannon': 1 },
        choices: ['host.flamer'],
        slotLabel: 'Hull weapon',
      }),
      'host.tank.sponsons': record('Tank sponsons', {
        unit: 'host.tank',
        carrier: 'host.tank.tank',
        per: 'carrier',
        choose: { min: 0, max: 1 },
        choices: ['host.flamers'],
        slotLabel: 'Sponsons',
      }),
      // Carried by no model, as Skorpekh Destroyers' Plasmacyte.
      'host.primarch.relic': record('Primarch relic', {
        unit: 'host.primarch',
        choose: { min: 0, max: 1 },
        choices: ['host.orb', 'host.flamers'],
      }),
      'host.band.horn': record('Spear horn', {
        unit: 'host.band',
        carrier: 'host.band.spear',
        per: 'carrier',
        choose: { min: 0, max: 1 },
        choices: ['host.orb'],
      }),
      'host.oathsworn.blade': record('Warrior blade', {
        unit: 'host.oathsworn',
        carrier: 'host.oathsworn.warrior',
        per: 'carrier',
        choose: { min: 0, max: 1 },
        replaces: { 'host.rifle': 1 },
        choices: ['host.sword', 'host.pistol'],
      }),
      'host.oathsworn.charm': record('Warrior charm', {
        unit: 'host.oathsworn',
        carrier: 'host.oathsworn.warrior',
        per: 'carrier',
        choose: { min: 0, max: 1 },
        choices: ['host.orb'],
      }),
      // Every warrior carries one or two amulets.
      'host.oathsworn.tokens': record('Warrior tokens', {
        unit: 'host.oathsworn',
        carrier: 'host.oathsworn.warrior',
        per: 'carrier',
        choose: { min: 1, max: 2 },
        choices: ['host.amulet'],
      }),
    },
    wargear: {
      'host.fleshborer': record('Fleshborer', {}),
      'host.devourer': record('Devourer', {}),
      'host.spinefist': record('Spinefist', {}),
      'host.spike': record('Spike', {}),
      'host.rifle': record('Rifle', {}),
      'host.sword': record('Sword', {}),
      'host.pistol': record('Pistol', {}),
      'host.cannon': record('Cannon', {}),
      'host.orb': record('Orb', {}),
      'host.amulet': record('Amulet', {}),
      'host.flamer': record('Flamer', {}),
      'host.flamers': record('2× Flamer', { includes: { 'host.flamer': 2 } }),
    },
  }),
)
