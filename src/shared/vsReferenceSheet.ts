import type { Datasheet } from '../contracts/catalogue'
import { cachedIn, uniqueBy } from '../core/collections'
import { printedKeyword } from '../core/printedKeyword'
import { type DatasheetSearchFields, dedupeWeapons } from '../core/datasheetSearch'
import { datasheetProfileKind } from '../core/datasheetStructure'
import { splitWeaponKeywords } from '../core/ruleReference'
import { compareText, plainDashes } from '../core/text'
import { modelOnlyKeywords, withVsLeaderGrants } from './catalogue'
import type { LoadedCatalogue } from './catalogueIndex'
import { vsWeaponLineProfile } from './vsCarrierProfiles'
import { rosterDatasheetContext } from './rosterDatasheetContext'
import { vsFirstPickOf } from './vsDataPicks'
import { inBook } from './vsDataPoints'
import { vsUnitLineProfile, withLimitedSaves } from './vsOnlySheet'

export type VsReferenceKeywords = Pick<Datasheet, 'keywords' | 'modelKeywords'>

const keywordsCache = new WeakMap<LoadedCatalogue, Map<string, VsReferenceKeywords | null>>()
const profilesCache = new WeakMap<LoadedCatalogue, Map<string, Datasheet['profiles'] | null>>()

const keywordOf = (keyword: string) => printedKeyword(plainDashes(keyword))

// A page lists keywords in the order the catalogue's were (`keywordsOf`).
const sorted = (keywords: readonly string[]) => [...new Set(keywords)].toSorted()

/**
 * `keywords` holds every keyword the unit or any of its models holds, and `modelKeywords` those
 * only some hold, as Celestine's CHARACTER beside her Geminae; null where VS Data has no unit,
 * whose sheet keeps the catalogue's.
 */
export function vsReferenceKeywordsOf(loaded: LoadedCatalogue, catalogueId: string, entryId: string): VsReferenceKeywords | null {
  return cachedIn(keywordsCache, loaded, `${catalogueId}:${entryId}`, () => {
    const id = loaded.vs?.saved.unit(catalogueId, entryId)
    const definitions = loaded.vs?.definitions
    const unit = id ? definitions?.get('unit', id) : undefined
    if (!unit || !definitions) return null
    const factionKeywords = new Set(unit.data.factionKeywords ?? [])
    // The keyword naming the datasheet prints as its unit's name.
    const name = plainDashes(unit.name)
    const keywordOfUnit = (keyword: string) => (name.toUpperCase() === plainDashes(keyword).toUpperCase() ? name : keywordOf(keyword))
    const printed = (keywords: readonly string[] = []) =>
      sorted(keywords.map((keyword) => (factionKeywords.has(keyword) ? keywordOf(`Faction: ${keyword}`) : keywordOfUnit(keyword))))
    const own = printed(unit.data.keywords)
    // A model with no keywords beyond the unit's counts too, so a keyword one model lacks stays the
    // others'.
    const models = uniqueBy(
      definitions.modelsOf(unit.id).map((model) => ({
        name: plainDashes(model.name),
        keywords: printed(model.data.keywords).filter((keyword) => !own.includes(keyword)),
      })),
      (model) => `${model.name}\0${model.keywords.join('\0')}`,
    )
    const modelKeywords = modelOnlyKeywords(models)
    return {
      keywords: sorted([...own, ...models.flatMap((model) => model.keywords)]),
      ...(modelKeywords.length ? { modelKeywords } : {}),
    }
  })
}

export function withVsReferenceSearchFields<Fields extends Pick<DatasheetSearchFields, 'keywords' | 'weapons' | 'weaponKeywords'>>(
  loaded: LoadedCatalogue,
  catalogueId: string,
  entryId: string,
  fields: Fields,
): Fields {
  const read = vsReferenceKeywordsOf(loaded, catalogueId, entryId)
  const weapons = vsReferenceProfilesOf(loaded, catalogueId, entryId)?.filter((profile) => datasheetProfileKind(profile.type) !== 'unit')
  return {
    ...fields,
    ...(read ? { keywords: read.keywords } : {}),
    ...(weapons
      ? {
          weapons: dedupeWeapons(weapons.map((weapon) => weapon.name)),
          weaponKeywords: [
            ...new Set(
              weapons.flatMap((weapon) =>
                weapon.values.flatMap((value) => (value.name === 'Keywords' ? splitWeaponKeywords(value.value) : [])),
              ),
            ),
          ],
        }
      : {}),
  }
}

/** The sheet as it was where VS Data has none. */
export function withVsReferenceKeywords<Sheet extends VsReferenceKeywords>(
  loaded: LoadedCatalogue,
  catalogueId: string,
  entryId: string,
  sheet: Sheet,
): Sheet {
  const read = vsReferenceKeywordsOf(loaded, catalogueId, entryId)
  if (!read) return sheet
  const { modelKeywords: _catalogue, ...rest } = sheet
  return { ...rest, ...read } as Sheet
}

const LINE_KINDS: ReadonlySet<string> = new Set(['unit', 'ranged-weapon', 'melee-weapon'])

// VS Data keeps its lines in record ID order, which splits a weapon's modes.
const weaponName = (profile: Datasheet['profiles'][number]) => profile.name.replace(/^➤\s*/, '')

/**
 * Null where the profiles index joins the datasheet to no unit with a stat line, as a Legends
 * datasheet mapped to its current namesake (`vsProfilesIndex`); a characteristic VS Data records a gap
 * in, as the Deathstrike missile's Range, is left out.
 */
export function vsReferenceProfilesOf(loaded: LoadedCatalogue, catalogueId: string, entryId: string): Datasheet['profiles'] | null {
  return cachedIn(profilesCache, loaded, `${catalogueId}:${entryId}`, () => {
    const id = inBook(loaded.vsProfiles?.units, catalogueId, entryId)
    const definitions = loaded.vs?.definitions
    const lines = id ? loaded.vsProfiles?.lines[id] : undefined
    if (!definitions || !lines?.unit.length) return null
    const weapons = lines.weapons
      .map((line) => vsWeaponLineProfile(line, loaded.vsRoster?.facts))
      .toSorted((left, right) => compareText(weaponName(left).toLowerCase(), weaponName(right).toLowerCase()))
    // VS Data writes some names with a non-breaking hyphen or an en dash, as Caladius Grav‑Tank,
    // which search and a copied name would miss.
    const profiles = [...lines.unit.map((line) => withLimitedSaves(vsUnitLineProfile(definitions, line), line.saves)), ...weapons]
    return profiles.map((profile) => ({ ...profile, name: plainDashes(profile.name) }))
  })
}

/** Other profiles stay, as a Transport's, and the sheet is as it was where VS Data prints none. */
export function withVsReferenceProfiles<Sheet extends Pick<Datasheet, 'profiles'>>(
  loaded: LoadedCatalogue,
  catalogueId: string,
  entryId: string,
  sheet: Sheet,
): Sheet {
  const read = vsReferenceProfilesOf(loaded, catalogueId, entryId)
  if (!read) return sheet
  return { ...sheet, profiles: [...read, ...sheet.profiles.filter((profile) => !LINE_KINDS.has(datasheetProfileKind(profile.type)))] }
}

/**
 * Read as the pick the builder adds, alone in a list with no Detachment, so a page shows its own
 * rules' grants, as Gaunt's Ghosts' Tanith Camo-cloaks giving the Benefit of Cover.
 */
export function withVsOwnGrants(loaded: LoadedCatalogue, catalogueId: string, entryId: string, sheet: Datasheet): Datasheet {
  const list = { catalogueId, detachmentIds: [] }
  const vs = vsFirstPickOf(loaded, list, entryId)
  const context = vs && rosterDatasheetContext(loaded, { ...list, picks: [{ entryId, vs }], pickIndex: 0 })
  return context ? withVsLeaderGrants(loaded, catalogueId, context, sheet) : sheet
}
