/**
 * A Necron Cursed Legion and Skyshroud Spearhead list at 2,000 points, as saved picks, built around Lokhust Destroyers.
 * The roster summary tests read its units from the catalogue.
 */
import type { PriceInput } from '../src/contracts/schemas'

/** Lokhust Destroyers and Heavy Destroyers led by Lokhust Lords, Lychguard with a Destroyer Ankh, Tomb Blades without Shieldvanes. */
export const NECRON_DESTROYER_LIST: PriceInput = {
  catalogueId: 'b654-a18a-ea1-3bf2',
  detachmentIds: ['c4ee-83c7-812c-5ff0', '51c2-e233-ea51-14df'],
  disposition: 'purge-the-foe',
  limit: 2000,
  units: [
    {
      entryId: 'd8b6-17d1-7472-3a70',
      vs: {
        models: { 'necrons.nekrosor-ammentar.nekrosor-ammentar': 1 },
        options: {},
        warlord: 'necrons.nekrosor-ammentar.nekrosor-ammentar',
      },
    },
    {
      entryId: 'c503-8a89-4788-6c55',
      attachedTo: 4,
      vs: {
        models: { 'necrons.lokhust-lord.lokhust-lord': 1 },
        options: {
          'necrons.lokhust-lord.lokhust-lord-wargear': { 'necrons.lokhust-lord.resurrection-orb': 1 },
          'necrons.lokhust-lord.lokhust-lord-staff-of-light': { 'necrons.lokhust-lord.lords-blade': 1 },
        },
      },
    },
    {
      entryId: '2080-b768-3cd5-7665',
      vs: {
        models: { 'necrons.ophydian-destroyers.ophydian-destroyer': 3 },
        options: { 'necrons.ophydian-destroyers.ophydian-destroyer-wargear': { 'necrons.ophydian-destroyers.plasmacyte': 1 } },
      },
    },
    {
      entryId: '2080-b768-3cd5-7665',
      vs: {
        models: { 'necrons.ophydian-destroyers.ophydian-destroyer': 3 },
        options: { 'necrons.ophydian-destroyers.ophydian-destroyer-wargear': { 'necrons.ophydian-destroyers.plasmacyte': 1 } },
      },
    },
    { entryId: 'd8f0-1727-fcdd-7ee9', vs: { models: { 'necrons.lokhust-destroyers.lokhust-destroyer': 6 }, options: {} } },
    { entryId: '654f-6cb0-c27a-2e73', vs: { models: { 'necrons.lokhust-heavy-destroyers.lokhust-heavy-destroyer': 3 }, options: {} } },
    {
      entryId: 'c503-8a89-4788-6c55',
      attachedTo: 5,
      vs: {
        models: { 'necrons.lokhust-lord.lokhust-lord': 1 },
        options: {
          'necrons.lokhust-lord.lokhust-lord-staff-of-light': { 'necrons.lokhust-lord.lords-blade': 1 },
          'necrons.lokhust-lord.lokhust-lord-wargear': { 'necrons.lokhust-lord.resurrection-orb': 1 },
        },
        enhancement: 'necrons.cursed-legion.mark-of-the-nekrosor',
      },
    },
    {
      entryId: '902b-16a7-8dcf-af6c',
      vs: {
        models: { 'necrons.lychguard.lychguard': 10 },
        options: { 'necrons.lychguard.lychguard-warscythe': { 'necrons.lychguard.dispersion-shield-and-hyperphase-sword': 10 } },
      },
    },
    {
      entryId: '3d26-f5b0-de7-57c6',
      vs: {
        models: { 'necrons.canoptek-wraiths.canoptek-wraith': 6 },
        options: { 'necrons.canoptek-wraiths.canoptek-wraith-wargear': { 'necrons.canoptek-wraiths.particle-caster': 6 } },
      },
    },
    { entryId: '84b7-2141-3e2-66cc', attachedTo: 8, vs: { models: { 'necrons.technomancer.technomancer': 1 }, options: {} } },
    {
      entryId: '77cf-f4ac-7e36-6464',
      vs: {
        models: { 'necrons.tomb-blades.tomb-blade': 3 },
        options: {
          'necrons.tomb-blades.tomb-blade-wargear': { 'necrons.tomb-blades.nebuloscope': 3 },
          'necrons.tomb-blades.tomb-blade-twin-gauss-blaster': { 'necrons.tomb-blades.particle-beamer': 3 },
        },
      },
    },
    { entryId: '821d-665-499f-e895', vs: { models: { 'necrons.immortals.immortal': 5 }, options: {} } },
    { entryId: 'b0ed-64b4-497e-559d', vs: { models: { 'necrons.canoptek-scarab-swarms.canoptek-scarab-swarm': 3 }, options: {} } },
    {
      entryId: '90fb-ea69-d860-7dfd',
      vs: { models: { 'necrons.ctan-shard-of-the-nightbringer.ctan-shard-of-the-nightbringer': 1 }, options: {} },
    },
    {
      entryId: '1439-16ea-58ca-27e9',
      attachedTo: 7,
      vs: {
        models: { 'necrons.overlord-with-translocation-shroud.overlord-with-translocation-shroud': 1 },
        options: {},
        enhancement: 'necrons.cursed-legion.destroyer-ankh',
      },
    },
  ],
}
