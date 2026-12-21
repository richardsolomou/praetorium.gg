import type { Datasheet } from '../contracts/catalogue'
import { nameOf } from '../core/catalogue'
import { cachedIn, uniqueBy } from '../core/collections'
import { printedKeyword } from '../core/printedKeyword'
import { type DatasheetSearchFields, dedupeWeapons } from '../core/datasheetSearch'
import { datasheetProfileKind, invulnerableSaveOf, withInvulnerableColumn } from '../core/datasheetStructure'
import type { InvulnerableSave } from '../core/vsDataConstruction'
import { splitWeaponKeywords } from '../core/ruleReference'
import { compareText, plainDashes } from '../core/text'
import { modelOnlyKeywords, withVsLeaderGrants } from './catalogue'
import type { LoadedCatalogue } from './catalogueIndex'
import { vsWeaponLineProfile } from './vsCarrierProfiles'
import { readsVsUnit } from './vsDataProfiles'
import { rosterDatasheetContext } from './rosterDatasheetContext'
import { holdsNoBsdataBooks } from './vsDataOffers'
import { vsFirstPickOf } from './vsDataPicks'
import { inBook } from './vsDataPoints'
import { vsUnitLineProfile } from './vsOnlySheet'

/** The keywords a reference datasheet prints, from its VS Data unit. */
export type VsReferenceKeywords = Pick<Datasheet, 'keywords' | 'modelKeywords'>

const keywordsCache = new WeakMap<LoadedCatalogue, Map<string, VsReferenceKeywords | null>>()
const profilesCache = new WeakMap<LoadedCatalogue, Map<string, Datasheet['profiles'] | null>>()

/** A VS Data keyword as a datasheet prints it (`printedKeyword`), as Jump Pack, with any dash a plain hyphen. */
const keywordOf = (keyword: string) => printedKeyword(plainDashes(keyword))

// Sorted as the catalogue's keywords were (`keywordsOf`), so a page lists them in the same order.
const sorted = (keywords: readonly string[]) => [...new Set(keywords)].toSorted()

/**
 * The keywords a reference datasheet prints, from the VS Data unit its frozen entry ID stands for, in the order a page
 * sorts them. As the catalogue's (`keywordsOf`), `keywords` holds every keyword the unit or any of its models holds,
 * faction keywords as `Faction: X`, and `modelKeywords` those only some of its models hold, each set with the models
 * holding it, as Celestine's CHARACTER beside her Geminae. Null where VS Data has no unit for the datasheet, whose sheet
 * keeps the catalogue's.
 */
export function vsReferenceKeywordsOf(loaded: LoadedCatalogue, catalogueId: string, entryId: string): VsReferenceKeywords | null {
  return cachedIn(keywordsCache, loaded, `${catalogueId}:${entryId}`, () => {
    const id = loaded.vs?.saved.unit(catalogueId, entryId)
    const definitions = loaded.vs?.definitions
    const unit = id ? definitions?.get('unit', id) : undefined
    const entry = loaded.index.definitions.get(entryId)
    const frozen = entry ? nameOf(entry, loaded.index.definitions) : undefined
    // A Legends datasheet the map joins to its current namesake, as Damned Legionnaires [Legends], keeps the catalogue's.
    if (!unit || !definitions || (frozen && !readsVsUnit(frozen, unit))) return null
    const factionKeywords = new Set(unit.data.factionKeywords ?? [])
    // The keyword naming the datasheet prints as the page's frozen name, else its unit's where no catalogue entry names it,
    // so Centaur RSV keeps its acronym.
    const name = frozen ?? plainDashes(unit.name)
    const keywordOfUnit = (keyword: string) => (name.toUpperCase() === plainDashes(keyword).toUpperCase() ? name : keywordOf(keyword))
    const printed = (keywords: readonly string[] = []) =>
      sorted(keywords.map((keyword) => (factionKeywords.has(keyword) ? keywordOf(`Faction: ${keyword}`) : keywordOfUnit(keyword))))
    const own = printed(unit.data.keywords)
    // Every model counts, one with no keywords beyond the unit's too, so a keyword one model lacks stays the others'.
    // Models of one name holding one set are one entry, as a Command Squad's four Veteran Guardsmen.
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

/**
 * What search reads of a reference datasheet, with the keywords (`vsReferenceKeywordsOf`) and the weapons and their
 * keywords (`vsReferenceProfilesOf`) its page prints.
 */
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

/** A reference datasheet with the keywords its VS Data unit prints (`vsReferenceKeywordsOf`), or as it was where it has none. */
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

/** The profile kinds a reference datasheet prints from its VS Data unit's lines (`vsReferenceProfilesOf`). */
const LINE_KINDS: ReadonlySet<string> = new Set(['unit', 'ranged-weapon', 'melee-weapon'])

// A weapon's modes sit together, by its name, as VS Data keeps its lines in record ID order, which splits them.
const weaponName = (profile: Datasheet['profiles'][number]) => profile.name.replace(/^➤\s*/, '')

/** The characteristics each kind of line prints, which a line VS Data records a gap in lacks. */
const PRINTED_COLUMNS: Readonly<Record<string, readonly string[]>> = {
  unit: ['M', 'T', 'Sv', 'W', 'LD', 'OC'],
  'ranged-weapon': ['Range', 'A', 'BS', 'S', 'AP', 'D'],
  'melee-weapon': ['Range', 'A', 'WS', 'S', 'AP', 'D'],
}

const lacksColumn = (profile: Datasheet['profiles'][number]) =>
  (PRINTED_COLUMNS[datasheetProfileKind(profile.type)] ?? []).some((column) => !profile.values.some((value) => value.name === column))

/**
 * The Unit and weapon profiles a reference datasheet prints, from the VS Data unit its frozen entry ID stands for: each
 * stat line as a Unit profile (`vsUnitLineProfile`), then each weapon line (`vsWeaponLineProfile`) by its name. Null
 * where the profiles index joins the datasheet to no unit with a stat line, as a Legends datasheet mapped to its current
 * namesake (`readsVsUnit`), or where a line lacks a characteristic VS Data records a gap in, as the Deathstrike missile's
 * Range; the sheet keeps the catalogue's, which prints every one. With no BSData books there is no catalogue line to keep,
 * so the page prints VS Data's lines with the gap left out, rather than no weapons at all.
 */
export function vsReferenceProfilesOf(loaded: LoadedCatalogue, catalogueId: string, entryId: string): Datasheet['profiles'] | null {
  return cachedIn(profilesCache, loaded, `${catalogueId}:${entryId}`, () => {
    const id = inBook(loaded.vsProfiles?.units, catalogueId, entryId)
    const definitions = loaded.vs?.definitions
    const lines = id ? loaded.vsProfiles?.lines[id] : undefined
    if (!definitions || !lines?.unit.length) return null
    const weapons = lines.weapons
      .map(vsWeaponLineProfile)
      .toSorted((left, right) => compareText(weaponName(left).toLowerCase(), weaponName(right).toLowerCase()))
    // VS Data writes some names with a non-breaking hyphen or an en dash, as Caladius Grav‑Tank, which search and a
    // copied name would miss; they print with a plain hyphen, as the page's keywords do.
    const profiles = [...lines.unit.map((line) => withLimitedSaves(vsUnitLineProfile(definitions, line), line.saves)), ...weapons]
    return profiles.some(lacksColumn) && !holdsNoBsdataBooks(loaded)
      ? null
      : profiles.map((profile) => ({ ...profile, name: plainDashes(profile.name) }))
  })
}

/**
 * A Unit profile with the saves that hold against only some attacks, or under a condition, in its InSv column, as the
 * catalogue prints them, "5+ (Ranged)" or "4+*", where it holds no save against every attack (`vsUnitLineProfile`). The
 * page shows VS Data's typed saves in its place; the API and agents read the column.
 */
function withLimitedSaves(profile: Datasheet['profiles'][number], saves: readonly InvulnerableSave[]): Datasheet['profiles'][number] {
  if (!saves.length || invulnerableSaveOf(profile.values)) return profile
  const value = saves
    .map(
      (save) => `${save.roll}+${save.conditional ? '*' : ''}${save.against ? ` (${save.against === 'ranged' ? 'Ranged' : 'Melee'})` : ''}`,
    )
    .join(' / ')
  return { ...profile, values: withInvulnerableColumn(profile.values, { name: 'InSv', value }) }
}

/**
 * A reference datasheet with the Unit and weapon profiles its VS Data unit prints (`vsReferenceProfilesOf`) in place of
 * the catalogue's, keeping its other profiles, as a Transport's; or as it was where VS Data prints none.
 */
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
 * The reference datasheet of a unit no catalogue tree prints (`vsReferenceUnitSheet`) with the abilities its own rules
 * give it, as its loadout in a list shows them (`withVsLeaderGrants`): read as the pick the builder adds of it, alone in a
 * list of its book with no Detachment, so a Daemon Prince of Nurgle's Death Guard Defenders gives its starred Lone
 * Operative and Gaunt's Ghosts' Tanith Camo-cloaks their Benefit of Cover, as a catalogue datasheet's page shows them.
 */
export function withVsOwnGrants(loaded: LoadedCatalogue, catalogueId: string, entryId: string, sheet: Datasheet): Datasheet {
  const list = { catalogueId, detachmentIds: [] }
  const vs = vsFirstPickOf(loaded, list, entryId)
  const context = vs && rosterDatasheetContext(loaded, { ...list, picks: [{ entryId, vs }], pickIndex: 0 })
  return context ? withVsLeaderGrants(loaded, catalogueId, context, sheet) : sheet
}
