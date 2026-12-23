import type { VsDataDefinitions } from '../core/vsDataConstruction'
import type { VsRosterUnit } from '../core/vsDataRoster'
import { wargearKey } from '../core/wargearNames'
import { same } from './vsDataModelNames'

/** Reviewed spellings: wargear as VS Data names it, by BSData's name, both as `wargearKey`s, read where the unit's VS Data wargear holds VS Data's and not BSData's. */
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
 * Reviewed spellings that hold on one VS Data unit alone, by unit, as `SPELLINGS` reads them: BSData's name is an item of
 * its own on other units, so only a reader that knows the unit applies them (`vsSpellingsOf`).
 */
export const UNIT_SPELLINGS: Record<string, Record<string, string>> = {
  // VS Data and the app give the hammer Veteran's swap a storm shield. BSData calls it an Astartes shield, which a Command
  // Squad, a Proteus Kill Team and a Veteran Bike Squad hold in VS Data as an Astartes shield.
  'deathwatch.decimus-kill-team': { 'astartes-shield': 'storm-shield' },
  // The app (build 995) prints these Death Guard characters' claws as "lighting" claws, which VS Data keeps.
  'death-guard.death-guard-chaos-lord': { 'twin-lightning-claws': 'twin-lighting-claws' },
  'death-guard.death-guard-chaos-lord-in-terminator-armour': { 'twin-lightning-claws': 'twin-lighting-claws' },
  'death-guard.death-guard-sorcerer-in-terminator-armour': { 'twin-lightning-claws': 'twin-lighting-claws' },
  // The Grotesques' liquifier swap takes a singular monstrous weapon on the app's card.
  'drukhari.grotesques': { 'monstrous-weapons': 'monstrous-weapon' },
  // The card spells the fists both singular and plural; VS Data keeps the singular.
  'blood-angels.furioso-dreadnought': { 'twin-furioso-fists': 'twin-furioso-fist' },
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

/** VS Data's reviewed spellings of a BSData `wargearKey`, `unit`'s own first. */
function vsSpellingsOf(bsdataKey: string, unit?: string) {
  const own = unit !== undefined && Object.hasOwn(UNIT_SPELLINGS, unit) ? UNIT_SPELLINGS[unit]![bsdataKey] : undefined
  return [own ?? [], SPELLINGS[bsdataKey] ?? []].flat()
}

/** Reviewed weapons BSData lists beside the wargear that carries them, where VS Data files the weapon as a profile of its carrier: weapon → carrier, both as `wargearKey`s. */
export const CARRIED: Record<string, string> = {
  'drone-burst-cannon': 'recon-drone',
  // The app prints a Captain in Gravis Armour's boltstorm gauntlet's melee profile as a Power fist.
  'power-fist': 'boltstorm-gauntlet',
  'twin-pulse-blaster': 'mv15-gun-drone',
}

/** A bag of VS Data spellings less each carried weapon VS Data doesn't know as an item, where the bag holds as many of its carrier. */
export function withoutCarried(bag: Map<string, number>, vsKeys: ReadonlySet<string>) {
  for (const [weapon, carrier] of Object.entries(CARRIED))
    if (!vsKeys.has(weapon) && vsKeys.has(carrier) && bag.has(weapon) && bag.get(weapon) === bag.get(carrier)) bag.delete(weapon)
  return bag
}

/**
 * Reviewed wargear BSData gives every model of a VS Data unit, by unit: the item as a `wargearKey`, and the models VS Data
 * and the app's base loadouts leave without it.
 */
export const BSDATA_EXTRAS: Record<string, { item: string; models: readonly string[] }> = {
  // The app's base loadouts arm only the Voidscarred and the Felarch with a Close combat weapon.
  'aeldari.corsair-voidscarred': { item: 'close-combat-weapon', models: ['Shade Runner', 'Soul Weaver', 'Way Seeker'] },
}

/**
 * Drops from a unit's bag the copies of a `BSDATA_EXTRAS` item its named models hold, where the bag holds one for each of
 * the unit's `total` models; `count` is how many models of a `same` name the unit fields. Returns the entry it applied.
 */
export function withoutBsdataExtras(bag: Map<string, number>, unit: string, total: number, count: (model: string) => number) {
  const extra = Object.hasOwn(BSDATA_EXTRAS, unit) ? BSDATA_EXTRAS[unit]! : undefined
  const held = extra ? extra.models.reduce((n, model) => n + count(same(model)), 0) : 0
  if (!extra || !held || bag.get(extra.item) !== total) return undefined
  if (total > held) bag.set(extra.item, total - held)
  else bag.delete(extra.item)
  return extra
}

/** How many models of a `same` name a VS Data unit fields, its models' minimum where `models` leaves one out. */
export function vsModelCount(definitions: VsDataDefinitions, unit: string, models: Readonly<Record<string, number>> = {}) {
  const kinds = definitions.modelsOf(unit)
  return {
    total: kinds.reduce((n, model) => n + (models[model.id] ?? model.data.min), 0),
    count: (name: string) => kinds.reduce((n, model) => n + (same(model.name) === name ? (models[model.id] ?? model.data.min) : 0), 0),
  }
}

/** BSData's keys for wargear VS Data names `name`, where the two spell it apart, as VS Data's "Astareus Las-ripper". */
export const bsdataSpellings = (name: string) => {
  const key = wargearKey(name)
  return Object.entries(SPELLINGS).flatMap(([bsdata, spelling]) => ([spelling].flat().includes(key) ? [bsdata] : []))
}

/** A leading article BSData prints on a named weapon and VS Data does not, as in The Emperor's Sword. */
export const ARTICLE = /^the-/

/**
 * A BSData name as VS Data spells it, where the unit's VS Data wargear lacks BSData's spelling; `unit`, the VS Data unit
 * `vsKeys` belong to, adds its own reviewed spellings (`UNIT_SPELLINGS`).
 */
export const vsSpelling = (name: string, vsKeys: ReadonlySet<string>, unit?: string) => vsKeySpelling(wargearKey(name), vsKeys, unit)

/** A BSData `wargearKey` as VS Data spells it, as `vsSpelling` reads a name. */
export function vsKeySpelling(bsdataKey: string, vsKeys: ReadonlySet<string>, unit?: string) {
  const key = bsdataKey.replace(ARTICLE, '')
  return vsKeys.has(key) ? key : (vsSpellingsOf(key, unit).find((spelling) => vsKeys.has(spelling)) ?? key)
}

/**
 * A printed wargear key as VS Data spells it where the two differ only in number, as a list's "Icarus autocannons" is a
 * Knight's one "Twin Icarus autocannon": its singular, a plural read as the twin of one, or its plural. Undefined where
 * none of these is among `vsKeys`, or more than one is, as a unit holding both a heavy bolter and a twin heavy bolter.
 */
export function vsNumberSpelling(key: string, vsKeys: ReadonlySet<string>): string | undefined {
  const one = key.endsWith('s') ? key.slice(0, -1) : undefined
  const spellings = one ? [one, ...(one.startsWith('twin-') ? [] : [`twin-${one}`])] : [`${key}s`]
  const held = spellings.filter((spelling) => vsKeys.has(spelling))
  return held.length === 1 ? held[0] : undefined
}

/** A VS Data weapon's key, which `vsSpelledKey` matches a BSData weapon against; each source prints articles the other omits. */
export const vsWeaponKey = (name: string) => wargearKey(name, true).replace(ARTICLE, '')

/** A BSData weapon's key as VS Data spells it among `vsKeys`, which `vsWeaponKey` builds. */
export const vsSpelledKey = (name: string, vsKeys: ReadonlySet<string>) => vsKeySpelling(wargearKey(name, true), vsKeys)

const add = (bag: Map<string, number>, key: string, n: number) => {
  const next = (bag.get(key) ?? 0) + n
  if (next) bag.set(key, next)
  else bag.delete(key)
}

/** A wargear ID as the named items it holds. */
export function leaves(definitions: VsDataDefinitions, id: string, n: number, into: Map<string, number>) {
  const inner = definitions.get('wargear', id)?.data.includes
  if (inner && Object.keys(inner).length) for (const [part, m] of Object.entries(inner)) leaves(definitions, part, n * m, into)
  else add(into, wargearKey(definitions.get('wargear', id)?.name ?? id).replace(ARTICLE, ''), n)
}

/** The named items a VS Data unit carries: its models' and its own wargear, changed by the options it takes. */
export function vsWargear(definitions: VsDataDefinitions, read: VsRosterUnit) {
  const bag = new Map<string, number>()
  const counts = read.models ?? {}
  for (const model of definitions.modelsOf(read.unit))
    for (const [id, n] of Object.entries(model.data.wargear)) leaves(definitions, id, n * (counts[model.id] ?? model.data.min), bag)
  for (const [id, n] of Object.entries(definitions.get('unit', read.unit)?.data.wargear ?? {})) leaves(definitions, id, n, bag)
  for (const [optionId, chosen] of Object.entries(read.options ?? {})) {
    const replaces = definitions.get('roster-option', optionId)?.data.replaces ?? {}
    for (const [choice, n] of Object.entries(chosen)) {
      leaves(definitions, choice, n, bag)
      for (const [id, m] of Object.entries(replaces)) leaves(definitions, id, -m * n, bag)
    }
  }
  return bag
}

/** Every named item a VS Data unit can carry, which the reviewed spellings read BSData's names against. */
export function vsKnownWargear(definitions: VsDataDefinitions, unit: string) {
  const known = new Set(
    vsWargear(definitions, { unit, models: Object.fromEntries(definitions.modelsOf(unit).map((model) => [model.id, 1])) }).keys(),
  )
  for (const option of definitions.optionsOf(unit))
    for (const choice of option.data.choices) {
      const into = new Map<string, number>()
      leaves(definitions, choice, 1, into)
      for (const name of into.keys()) known.add(name)
    }
  return known
}
