import { editionFamilyId } from './catalogueEdition'
import { routeSlug } from './slug'

/** Each faction's own colour, by its family id, as its mark, page header and link preview paint it. */
const FACTION_COLOURS: Record<string, string> = {
  'adepta-sororitas': '#a6192e',
  'adeptus-custodes': '#bf9b30',
  'adeptus-mechanicus': '#9f322a',
  'adeptus-titanicus': '#bf7340',
  aeldari: '#3078b5',
  'agents-of-the-imperium': '#4a4a4a',
  'astra-militarum': '#5b5a38',
  'black-templars': '#4a4a4a',
  'blood-angels': '#7c1414',
  'chaos-daemons': '#5b2d6e',
  'chaos-knights': '#5c3a42',
  'chaos-space-marines': '#5c3838',
  'dark-angels': '#1a5c40',
  'death-guard': '#8a9550',
  deathwatch: '#3a433a',
  drukhari: '#8a3590',
  'emperors-children': '#c94ec9',
  'genestealer-cults': '#5a3480',
  'grey-knights': '#697a88',
  'imperial-fists': '#d4af37',
  'imperial-knights': '#1a3d71',
  'iron-hands': '#3d4349',
  'leagues-of-votann': '#b5651d',
  necrons: '#3dff7a',
  orks: '#52a828',
  'raven-guard': '#1a1c1e',
  salamanders: '#0b4a2a',
  'space-marines': '#3d5a73',
  'space-wolves': '#7a8fa6',
  't-au-empire': '#1e7490',
  'thousand-sons': '#1da1b8',
  'titanicus-traitoris': '#b83838',
  tyranids: '#7d5492',
  ultramarines: '#204a87',
  'white-scars': '#d42b35',
  'world-eaters': '#c42126',
}

/** A faction's colour by its id, or by its name for a rules version whose ids name no family; grey for one with neither. */
export function factionColour(id: string, name?: string) {
  return FACTION_COLOURS[editionFamilyId(id)] ?? (name ? FACTION_COLOURS[routeSlug(name)] : undefined) ?? '#8b918a'
}

const channel = (hex: string) => {
  const value = Number.parseInt(hex, 16) / 255
  return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
}

/** A `#rrggbb` colour's relative luminance, from 0 for black to 1 for white, or null for any other form of colour. */
export function relativeLuminance(colour: string) {
  if (!/^#[0-9a-f]{6}$/i.test(colour)) return null
  return 0.2126 * channel(colour.slice(1, 3)) + 0.7152 * channel(colour.slice(3, 5)) + 0.0722 * channel(colour.slice(5, 7))
}
