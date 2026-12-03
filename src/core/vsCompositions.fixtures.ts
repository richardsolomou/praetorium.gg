import type { VsDataConstruction } from './vsDataConstruction'

/**
 * VS Data records of units whose compositions decide how they field their models, IDs, names and numbers only. Imported
 * only by tests.
 */

const record = (name: string, data: Record<string, unknown> = {}) => ({ name, data: { formatVersion: 2, ...data } })

/** Death Korps Grenadiers as the release records them: nine as seven Grenadiers and a Heavy Weapons Team, ten as nine. */
export const grenadierSquad = {
  unit: 'astra-militarum.death-korps-grenadier-squad',
  sergeant: 'astra-militarum.death-korps-grenadier-squad.grenadier-sergeant',
  grenadiers: 'astra-militarum.death-korps-grenadier-squad.grenadiers',
  team: 'astra-militarum.death-korps-grenadier-squad.heavy-weapons-team',
  specials: 'astra-militarum.death-korps-grenadier-squad.grenadiers-hot-shot-lasgun',
  plasmaGun: 'astra-militarum.death-korps-grenadier-squad.plasma-gun',
  meltagun: 'astra-militarum.death-korps-grenadier-squad.meltagun',
} as const

const { unit, sergeant, grenadiers, team, specials, plasmaGun, meltagun } = grenadierSquad
const wargear = (name: string) => `${unit}.${name}`

export const grenadierRecords: VsDataConstruction['definitions'] = {
  faction: { 'astra-militarum': record('Astra Militarum') },
  unit: {
    [unit]: record('Death Korps Grenadier Squad', {
      faction: 'astra-militarum',
      keywords: ['INFANTRY', 'IMPERIUM', 'ASTRA MILITARUM'],
      sizes: [9, 10],
      compositions: [
        { [sergeant]: { min: 1, max: 1 }, [grenadiers]: { min: 9, max: 9 } },
        { [sergeant]: { min: 1, max: 1 }, [grenadiers]: { min: 7, max: 7 }, [team]: { min: 1, max: 1 } },
      ],
    }),
  },
  model: {
    [sergeant]: record('Grenadier Sergeant', { unit, min: 1, max: 1, wargear: { [wargear('sergeants-pistol')]: 1 } }),
    [grenadiers]: record('Grenadiers', { unit, min: 7, max: 9, wargear: { [wargear('hot-shot-lasgun')]: 1 } }),
    [team]: record('Heavy Weapons Team', { unit, min: 0, max: 1, wargear: { [wargear('heavy-flamer')]: 1 } }),
  },
  'roster-option': {
    [specials]: record('Grenadiers Hot-shot lasgun', {
      unit,
      carrier: grenadiers,
      per: 'carrier',
      choose: { min: 0, max: 1 },
      replaces: { [wargear('hot-shot-lasgun')]: 1 },
      choices: [meltagun, plasmaGun],
      caps: [{ choices: [meltagun, plasmaGun], max: 2 }],
    }),
  },
  wargear: {
    [meltagun]: record('Meltagun'),
    [plasmaGun]: record('Plasma gun'),
    [wargear('sergeants-pistol')]: record('Sergeant’s pistol'),
    [wargear('hot-shot-lasgun')]: record('Hot-shot lasgun'),
    [wargear('heavy-flamer')]: record('Heavy flamer'),
  },
}
