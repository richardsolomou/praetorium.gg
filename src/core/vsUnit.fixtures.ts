import { vsDataDefinitions } from './vsDataConstruction'

/**
 * A small book: a squad whose sergeant and troopers swap rifles, a Character, a band of two freely counted models, and a
 * tank whose sponsons come as one pair of flamers.
 */
const record = (name: string, data: Record<string, unknown>) => ({ name, data: { formatVersion: 2, ...data } })
export const definitions = vsDataDefinitions({
  release: 'test',
  rulesVersion: { edition: '11th', update: 'test' },
  unavailable: [],
  points: [],
  definitions: {
    faction: { host: record('Host', {}), titans: record('Titans', { withoutDetachments: { warlords: ['titans.walker.walker'] } }) },
    detachment: { 'host.vanguard': record('Vanguard', { faction: 'host' }), 'host.rearguard': record('Rearguard', { faction: 'host' }) },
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
      'host.primarch': record('Primarch', { faction: 'host', keywords: ['MONSTER', 'CHARACTER'], sizes: [1], mustBeWarlord: true }),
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
      'host.band': record('Band', { faction: 'host', keywords: [], sizes: [4], defaultModels: { 'host.band.archer': 4 } }),
      'host.tank': record('Tank', { faction: 'host', keywords: ['VEHICLE'], sizes: [1] }),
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
      'host.primarch.primarch': record('Primarch', { unit: 'host.primarch', min: 1, max: 1, wargear: { 'host.sword': 1 } }),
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
    },
    'roster-option': {
      'host.veterans.sergeant-pistol': record('Sergeant pistol', {
        unit: 'host.veterans',
        carrier: 'host.veterans.sergeant',
        per: 'carrier',
        choose: { min: 0, max: 1 },
        uniform: true,
        replaces: { 'host.pistol': 1 },
        choices: ['host.sword'],
      }),
      'host.veterans.veteran-pistol': record('Veteran pistol', {
        unit: 'host.veterans',
        carrier: 'host.veterans.veteran',
        per: 'carrier',
        choose: { min: 0, max: 1 },
        uniform: true,
        replaces: { 'host.pistol': 1 },
        choices: ['host.sword'],
      }),
      'host.brood.fleshborer': record('Gaunt fleshborer', {
        unit: 'host.brood',
        carrier: 'host.brood.gaunt',
        per: 'carrier',
        choose: { min: 0, max: 1 },
        uniform: true,
        substitutes: ['host.spike'],
        replaces: { 'host.fleshborer': 1 },
        choices: ['host.devourer', 'host.spike'],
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
      }),
      'host.tank.sponsons': record('Tank sponsons', {
        unit: 'host.tank',
        carrier: 'host.tank.tank',
        per: 'carrier',
        choose: { min: 0, max: 1 },
        choices: ['host.flamers'],
      }),
    },
    wargear: {
      'host.fleshborer': record('Fleshborer', {}),
      'host.devourer': record('Devourer', {}),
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
  },
})
