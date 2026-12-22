import { routeSlug } from './slug'
import { remember } from './collections'
import { printedKeyword } from './printedKeyword'

/** A piece of wargear a unit carries, by name, with how many of it. */
export type Wargear = { name: string; count: number }

/** Whether two names describe the same piece of wargear, including a named mode or aura. */
export function sameWargear(one: string, other: string) {
  return wargearKey(one) === wargearKey(other)
}

const keys = new Map<string, string>()
/** Catalogue names are a bounded set, and matching runs for every weapon of every model. */
export const wargearKey = (name: string, includeUnmarkedModes = false) => {
  const asked = `${Number(includeUnmarkedModes)}${name}`
  return remember(keys, asked, () => routeSlug(wargearBaseName(name, includeUnmarkedModes)))
}

// A profile only for some targets, printed after its weapon's name ("Melta Rifle HUNTER:Monster/Vehicle", "(Hunter: Monster/Vehicle)").
const HUNTER = /\s*\(?\s*hunter\s*:\s*([^)]*?)\s*\)?\s*$/i

/** The target keywords a Hunter profile is limited to, or null for a profile any target allows. */
export const hunterTargets = (name: string) =>
  HUNTER.exec(name)?.[1]
    ?.split('/')
    .map((keyword) => keyword.trim()) ?? null

/**
 * A weapon profile's name with the targets of a Hunter profile written one way, as VS Data's lines and most catalogue
 * profiles print them, whichever way its source does: "Multi-melta (HUNTER:Monster/Vehicle)", "Choppa - Hunter (Hunter:
 * MONSTER/VEHICLE)" and "Chainfist - Hunter: Monster/Vehicle" read "Multi-melta HUNTER:Monster/Vehicle", and so on. A
 * profile's mode marker keeps one space after it, so "➤Multi-melta" and "➤ Melta Rifle" line up beside each other.
 */
export const printedWeaponName = (name: string) => {
  const marked = name.replace(/^➤\s*/, '➤ ')
  const targets = hunterTargets(marked)
  if (!targets) return marked
  const weapon = marked.replace(HUNTER, '').replace(/\s*[-–—]\s*(?:hunter)?\s*$/i, '')
  return `${weapon} HUNTER:${targets.map(printedKeyword).join('/')}`
}

/** The shared name without a profile mode, aura label, or source marker. */
export const wargearBaseName = (name: string, includeUnmarkedModes = false) => {
  const trimmed = name.trim()
  const marked = /^[^\p{L}\p{N}]+/u.test(trimmed)
  const unmarked = trimmed.replace(/^[^\p{L}\p{N}]+/u, '')
  const mode = includeUnmarkedModes ? /\s*[-–—]\s+[^–—]+$/ : /\s+-\s+[^-]+$/
  const withoutMode = marked || includeUnmarkedModes ? unmarked.replace(mode, '').replace(HUNTER, '') : unmarked
  return withoutMode
    .replace(/\s*\([^)]*\)\s*$/, '')
    .trim()
    .toLowerCase()
}
