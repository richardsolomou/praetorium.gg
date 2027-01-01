import type { Counts, VsDataDefinitions } from '../core/vsDataConstruction'
import { wargearKey } from '../core/wargearNames'
import { same } from './vsDataModelNames'

/**
 * Reviewed: BSData's name to VS Data's, both as `wargearKey`s, read where the unit's VS Data
 * wargear holds VS Data's and not BSData's.
 */
export const SPELLINGS: Record<string, string | string[]> = {
  '1-powerblade-array': 'powerblade-array',
  'absolver-bolt-pistol': 'absolvor-bolt-pistol',
  'adrathic-combi-destructors': 'adrathic-combi-destructor',
  'aeldari-missile-launcher': 'missile-launcher',
  agonizer: 'agoniser',
  'astartes-chainblade': 'astartes-chainsword',
  'astartes-chainsword': 'chainsword',
  'astartes-grenade-launcher': 'grenade-launcher',
  'astraeus-las-ripper': 'astareus-las-ripper',
  'axe-morkai': 'axe-of-morkai',
  'befouled-fangs-and-claws': 'befouled-claws-and-fangs',
  'bladed-horn': 'juggernauts-bladed-horn',
  'bolt-rifle-focused-fire': 'bolt-rifle',
  'cavalry-sabre-clawed-limbs': 'cavalry-sabre-and-clawed-limbs',
  chainsword: 'astartes-chainsword',
  'channeler-stones': 'channeller-stones',
  'chirugeons-tools': 'chirurgeons-tools',
  'close-combat-weapons': 'close-combat-weapon',
  'combi-bolter': 'plague-combi-bolter',
  'corsair-blaster': 'blaster',
  'corsair-shredder': 'shredder',
  'commisars-pistol': 'commissars-pistol',
  'comms-array': 'multiwave-comms-array',
  'death-korps-of-krieg-medi-pack': 'death-korps-medi-pack',
  'demolition-charge': 'demolition-charges',
  'dimensional-isolator': 'transdimensional-isolator',
  'distendible-jaw': 'distensible-jaw',
  'dreadnought-fist': 'dreadnought-combat-weapon',
  'exo-armour-grenade-launcher': 'exoarmour-grenade-launcher',
  'fires-of-tzeentch': 'fire-of-tzeentch',
  'godhammer-lascannon': 'godhammer-lascannons',
  'goliath-wheels': 'armoured-hull',
  'grav-chute': 'grav-chutes',
  hellspear: 'helspear',
  'hellstrike-missile-array': 'hellstrike-missile-battery',
  'hellstrike-missiles': 'hellstrike-missile',
  'improvised-weapons': 'improvised-weapon',
  'kheres-assault-cannon': 'kheres-pattern-assault-cannon',
  'kratos-battlecannon': 'kratos-battle-cannon',
  'lancer-laser-destroyer': 'laser-destroyer',
  'laservolley-cannon': 'laser-volley-cannon',
  'lashing-tongues': 'lashing-tongue',
  'lastrum-storm-bolters': 'lastrum-storm-bolter',
  'leaders-bio-weapons': 'leaders-cult-weapons',
  'macharius-twin-battlecannon': 'macharius-twin-battle-cannon',
  'magma-cutter': 'magma-cutters',
  'massive-scything-talons': 'massive-scything-sickle-talons',
  'master-crafted-power-weapon': 'master-crafted-power-sword',
  'missile-pod': 'missile-drone',
  'multi-laser': 'militarum-multi-laser',
  'multiple-rocket-pods': 'multiple-rocket-pod',
  'novitiate-autogun': 'autogun',
  'novitiate-melee-weapon': 'novitiate-melee-weapons',
  'nuncio-aquila': 'nuncio-acquila',
  'outcasts-blades': 'outcasts-weapons',
  'pan-spectral-scanner': 'panspectral-scanner',
  'preceptor-multi-laser': 'questoris-multi-laser',
  'pyraflux-magma-cutter': 'pyraflux-magma-cutters',
  'relic-great-axe': 'relic-greataxe',
  'scout-sniper-rifle': 'sniper-rifle',
  'seeker-tongues': 'exalted-seeker-tongues',
  'servo-arm': 'servitors-servo-arm',
  spinemaw: 'spinemaws',
  'sporocyst-bio-weapon': 'sporocyst-bio-weapons',
  'squig-jaws': 'squigs-jaws',
  'steeds-savage-claws': 'savage-claws',
  'superfrag-missile-launcher': 'superfrag-rocket-launcher',
  'superkrak-missile-launcher': 'superkrak-rocket-launcher',
  'teeth-and-claws': ['crushing-teeth-and-claws', 'crushing-teeth-and-jaws'],
  'termagant-spinefist': 'termagant-spinefists',
  'termite-melta-cutter': 'terrax-melta-cutter',
  'toxinjecter-harpoon': 'toxinjector-harpoon',
  'transonic-blades-chordclaw': 'transonic-blades-and-chordclaw',
  'transonic-razor-chordclaw': 'transonic-razor-and-chordclaw',
  'twin-aeldari-missile-launcher': 'twin-missile-launcher',
  'twin-concussion-gauntlets': 'twin-concussion-gauntlet',
  'twin-haywire-blasters': 'twin-haywire-blaster',
  'twin-infernus-incinerators': 'twin-infernus-incinerator',
  'twin-killsaw': 'twin-killsaws',
  'twin-power-fist': 'twin-power-fists',
  'twin-pulse-carbine': 'gun-drone',
  'vertus-hurricane-bolter': 'hurricane-bolter',
  'zealots-vindicator': 'zealots-vindictor',
}

/**
 * Reviewed spellings that hold on one VS Data unit alone, as BSData's name is an item of its own on
 * other units (`vsSpellingsOf`).
 */
export const UNIT_SPELLINGS: Record<string, Record<string, string>> = {
  // VS Data and the app give the hammer Veteran's swap a storm shield, which BSData calls an
  // Astartes shield, an item of its own on other units.
  'deathwatch.decimus-kill-team': { 'astartes-shield': 'storm-shield' },
  // The app (build 995) prints these Death Guard characters' claws as "lighting" claws, which VS Data keeps.
  'death-guard.death-guard-chaos-lord': { 'twin-lightning-claws': 'twin-lighting-claws' },
  'death-guard.death-guard-chaos-lord-in-terminator-armour': { 'twin-lightning-claws': 'twin-lighting-claws' },
  'death-guard.death-guard-sorcerer-in-terminator-armour': { 'twin-lightning-claws': 'twin-lighting-claws' },
  // The Grotesques' liquifier swap takes a singular monstrous weapon on the app's card.
  'drukhari.grotesques': { 'monstrous-weapons': 'monstrous-weapon' },
  // The card spells the fists both singular and plural; VS Data keeps the singular.
  'blood-angels.furioso-dreadnought': { 'twin-furioso-fists': 'twin-furioso-fist' },
  // ListForge shortens the launcher VS Data and the app name whole.
  'space-marines.aggressor-squad': {
    'auto-boltstorm-gauntlets-and-fragstorm-launcher': 'auto-boltstorm-gauntlets-and-fragstorm-grenade-launcher',
  },
  // The app (build 995) and the Game Datacards card name one launcher per model.
  'space-marines.centurion-assault-squad': { 'centurion-assault-launchers': 'centurion-assault-launcher' },
  // VS Data (rules-mfm-1-7-v0.1.2) names the Initiates' Strength 5 melee profile Knives and Fists; BSData keeps Close combat weapon.
  'black-templars.crusader-squad': { 'close-combat-weapon': 'knives-and-fists' },
  // New Recruit shortens the arm weapon VS Data and the app name whole.
  'chaos-knights.knight-despoiler': { 'battle-cannon': 'despoiler-battle-cannon', 'heavy-stubber': 'diabolus-heavy-stubber' },
  // VS Data (rules-mfm-1-7-v0.1.3) names the Harpy's twin-linked cannons without "Twin", under IDs that keep it; BSData and
  // the printed card keep "Twin", and a Carnifex's single cannons share VS Data's spelling.
  'tyranids.harpy': { 'twin-stranglethorn-cannon': 'stranglethorn-cannon', 'twin-heavy-venom-cannon': 'heavy-venom-cannon' },
}

/** `unit`'s own come first. */
function vsSpellingsOf(bsdataKey: string, unit?: string) {
  const own = unit !== undefined && Object.hasOwn(UNIT_SPELLINGS, unit) ? UNIT_SPELLINGS[unit]![bsdataKey] : undefined
  return [own ?? [], SPELLINGS[bsdataKey] ?? []].flat()
}

/**
 * Reviewed weapons BSData lists beside the wargear that carries them, where VS Data files the
 * weapon as a profile of its carrier.
 */
export const CARRIED: Record<string, string> = {
  'drone-burst-cannon': 'recon-drone',
  // The app prints a Captain in Gravis Armour's boltstorm gauntlet's melee profile as a Power fist.
  'power-fist': 'boltstorm-gauntlet',
  'twin-pulse-blaster': 'mv15-gun-drone',
}

/**
 * A carried weapon goes only where VS Data doesn't know it as an item and the bag holds as many of
 * its carrier.
 */
export function withoutCarried(bag: Map<string, number>, vsKeys: ReadonlySet<string>) {
  for (const [weapon, carrier] of Object.entries(CARRIED))
    if (!vsKeys.has(weapon) && vsKeys.has(carrier) && bag.has(weapon) && bag.get(weapon) === bag.get(carrier)) bag.delete(weapon)
  return bag
}

/**
 * Reviewed wargear BSData gives every model of a unit, with the models VS Data and the app's base
 * loadouts leave without it.
 */
export const BSDATA_EXTRAS: Record<string, { item: string; models: readonly string[] }> = {
  // The app's base loadouts arm only the Voidscarred and the Felarch with a Close combat weapon.
  'aeldari.corsair-voidscarred': { item: 'close-combat-weapon', models: ['Shade Runner', 'Soul Weaver', 'Way Seeker'] },
}

/**
 * Only where the bag holds one for each of the unit's `total` models; `count` is how many models of
 * a `same` name the unit fields, and the entry applied is returned.
 */
export function withoutBsdataExtras(bag: Map<string, number>, unit: string, total: number, count: (model: string) => number) {
  const extra = Object.hasOwn(BSDATA_EXTRAS, unit) ? BSDATA_EXTRAS[unit]! : undefined
  const held = extra ? extra.models.reduce((n, model) => n + count(same(model)), 0) : 0
  if (!extra || !held || bag.get(extra.item) !== total) return undefined
  if (total > held) bag.set(extra.item, total - held)
  else bag.delete(extra.item)
  return extra
}

/** A model `models` leaves out counts at its minimum. */
export function vsModelCount(definitions: VsDataDefinitions, unit: string, models: Readonly<Record<string, number>> = {}) {
  const kinds = definitions.modelsOf(unit)
  return {
    total: kinds.reduce((n, model) => n + (models[model.id] ?? model.data.min), 0),
    count: (name: string) => kinds.reduce((n, model) => n + (same(model.name) === name ? (models[model.id] ?? model.data.min) : 0), 0),
  }
}

/** As for VS Data's "Astareus Las-ripper". */
export const bsdataSpellings = (name: string) => {
  const key = wargearKey(name)
  return Object.entries(SPELLINGS).flatMap(([bsdata, spelling]) => ([spelling].flat().includes(key) ? [bsdata] : []))
}

/**
 * A leading article BSData prints on a named weapon and VS Data does not, as in The Emperor's
 * Sword.
 */
export const ARTICLE = /^the-/

/**
 * Only where the unit's VS Data wargear lacks BSData's spelling; `unit` adds its own reviewed
 * spellings (`UNIT_SPELLINGS`).
 */
export const vsSpelling = (name: string, vsKeys: ReadonlySet<string>, unit?: string) => vsKeySpelling(wargearKey(name), vsKeys, unit)

export function vsKeySpelling(bsdataKey: string, vsKeys: ReadonlySet<string>, unit?: string) {
  const key = bsdataKey.replace(ARTICLE, '')
  return vsKeys.has(key) ? key : (vsSpellingsOf(key, unit).find((spelling) => vsKeys.has(spelling)) ?? key)
}

/**
 * For keys that differ only in number, as "Icarus autocannons" for a Knight's "Twin Icarus
 * autocannon"; undefined where more than one reading is among `vsKeys`, as a unit with both a heavy
 * bolter and a twin one.
 */
export function vsNumberSpelling(key: string, vsKeys: ReadonlySet<string>): string | undefined {
  const one = key.endsWith('s') ? key.slice(0, -1) : undefined
  const spellings = one ? [one, ...(one.startsWith('twin-') ? [] : [`twin-${one}`])] : [`${key}s`]
  const held = spellings.filter((spelling) => vsKeys.has(spelling))
  return held.length === 1 ? held[0] : undefined
}

/** Each source prints articles the other omits. */
export const vsWeaponKey = (name: string) => wargearKey(name, true).replace(ARTICLE, '')

export const vsSpelledKey = (name: string, vsKeys: ReadonlySet<string>) => vsKeySpelling(wargearKey(name, true), vsKeys)

export const add = (bag: Map<string, number>, key: string, n: number) => {
  const next = (bag.get(key) ?? 0) + n
  if (next) bag.set(key, next)
  else bag.delete(key)
}

export function leaves(definitions: VsDataDefinitions, id: string, n: number, into: Map<string, number>) {
  const inner = definitions.get('wargear', id)?.data.includes
  if (inner && Object.keys(inner).length) for (const [part, m] of Object.entries(inner)) leaves(definitions, part, n * m, into)
  else add(into, wargearKey(definitions.get('wargear', id)?.name ?? id).replace(ARTICLE, ''), n)
}

/** Items are keyed as `leaves` keys them. */
export function vsBag(definitions: VsDataDefinitions, unit: string, models: Counts, selections: Readonly<Record<string, Counts>>) {
  const bag = new Map<string, number>()
  for (const model of definitions.modelsOf(unit))
    for (const [id, n] of Object.entries(model.data.wargear)) leaves(definitions, id, n * (models[model.id] ?? 0), bag)
  for (const [id, n] of Object.entries(definitions.get('unit', unit)?.data.wargear ?? {})) leaves(definitions, id, n, bag)
  for (const [optionId, chosen] of Object.entries(selections)) {
    const replaces = definitions.get('roster-option', optionId)?.data.replaces ?? {}
    for (const [choice, n] of Object.entries(chosen)) {
      leaves(definitions, choice, n, bag)
      for (const [id, m] of Object.entries(replaces)) leaves(definitions, id, -m * n, bag)
    }
  }
  return bag
}

/** The reviewed spellings read BSData's names against these. */
export function vsKnownWargear(definitions: VsDataDefinitions, unit: string) {
  const known = new Set(vsBag(definitions, unit, Object.fromEntries(definitions.modelsOf(unit).map((model) => [model.id, 1])), {}).keys())
  for (const option of definitions.optionsOf(unit))
    for (const choice of option.data.choices) {
      const into = new Map<string, number>()
      leaves(definitions, choice, 1, into)
      for (const name of into.keys()) known.add(name)
    }
  return known
}
