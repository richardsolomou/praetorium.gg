import { editionFamilyId } from './catalogueEdition'
import { routeSlug } from './slug'

/**
 * By family id. Each keeps roughly the hue of Games Workshop's faction pack, the army's Citadel paint or its armour,
 * bright enough to read on Void without an outline and far enough from the others to tell apart.
 */
export const FACTION_COLOURS: Record<string, string> = {
  'adepta-sororitas': '#9c4249',
  'adeptus-custodes': '#bf9b30',
  'adeptus-mechanicus': '#bd5139',
  'adeptus-titanicus': '#c8875a',
  aeldari: '#2d9b9e',
  'agents-of-the-imperium': '#3b6489',
  'astra-militarum': '#618563',
  'black-templars': '#6a6a69',
  'blood-angels': '#c11519',
  'chaos-daemons': '#787296',
  'chaos-knights': '#567462',
  'chaos-space-marines': '#805756',
  'dark-angels': '#216b40',
  'death-guard': '#878d37',
  deathwatch: '#adb2b6',
  drukhari: '#1c6c76',
  'emperors-children': '#d33f9d',
  'genestealer-cults': '#774cbc',
  'grey-knights': '#698c9b',
  'imperial-fists': '#fdba12',
  'imperial-knights': '#29749b',
  'iron-hands': '#898d91',
  'leagues-of-votann': '#b5651d',
  necrons: '#16c467',
  orks: '#5aa925',
  'raven-guard': '#59616d',
  salamanders: '#1d8b3d',
  'space-marines': '#5d7a81',
  'space-wolves': '#8fadc8',
  'tau-empire': '#5dabc4',
  'thousand-sons': '#348ad9',
  'titanicus-traitoris': '#b83838',
  tyranids: '#925d9b',
  ultramarines: '#2a5fb7',
  'white-scars': '#e7ece9',
  'world-eaters': '#dd272d',
}

/** By name for a rules version whose ids name no family; grey for one with neither. */
export function factionColour(id: string, name?: string) {
  return FACTION_COLOURS[editionFamilyId(id)] ?? (name ? FACTION_COLOURS[routeSlug(name)] : undefined) ?? '#8b918a'
}

const channel = (hex: string) => {
  const value = Number.parseInt(hex, 16) / 255
  return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
}

/** From 0 for black to 1 for white; null for anything but `#rrggbb`. */
export function relativeLuminance(colour: string) {
  if (!/^#[0-9a-f]{6}$/i.test(colour)) return null
  return 0.2126 * channel(colour.slice(1, 3)) + 0.7152 * channel(colour.slice(3, 5)) + 0.0722 * channel(colour.slice(5, 7))
}
