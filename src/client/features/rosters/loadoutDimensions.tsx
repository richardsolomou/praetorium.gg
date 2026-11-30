import type { Attachment, AttachmentLimits, AttachmentParty } from '../../../core/attach'
import { newHosts, newJoiners } from '../../../core/attachmentOptions'
import { isUnitCompositionChoice, VS_ALLEGIANCE } from '../../../core/unitChoices'
import { modelCountChoices } from '../../../core/unitSize'
import { ALONE, isLoadout, parseUnitLike } from '../../../core/fieldedUnits'
import type { Facet } from '../../../core/listFilter'
import { routeSlug } from '../../../core/slug'
import { countLabel } from '../../../core/text'
import { wargearKey } from '../../../core/wargearNames'
import type { FilterDimension } from '../../components/FilterBar'
import type { SearchableGroup } from '../../components/SearchableSelect'

/** A datasheet the Unit filter offers, under the army it was offered for. */
export type OfferedUnit = {
  id: string
  catalogueId: string
  name: string
  points: number | null
  limit: number | null
  attachment?: Attachment | null
  attachmentLimits?: AttachmentLimits
  attachmentCategories?: readonly string[]
  unattachable?: true
  search: { keywords: readonly string[] } | null
}

/** Every unit an army offers, priced as one list, which says what each can be set to. */
type PricedUnit = AttachmentParty & {
  entryId: string
  size: { min: number; max: number; options?: readonly number[] }
  choices: readonly { key: string; name: string; options: readonly { name?: string }[] }[]
}

/** The datasheets with something to set in the loadout dialog: a size, wargear, an Enhancement, or a unit to attach. */
export function settableUnits(priced: readonly PricedUnit[], offered: readonly OfferedUnit[], catalogueId: string) {
  const picks = priced.map((_, key) => ({ key }))
  const candidates = offered.filter((unit) => unit.catalogueId === catalogueId)
  return priced.flatMap((unit, at) => {
    const others = candidates.filter((other) => other.id !== unit.entryId)
    const settable =
      modelCountChoices(unit.size).length > 0 ||
      unit.choices.some((choice) => choice.key !== VS_ALLEGIANCE && !(unit.size.options?.length && isUnitCompositionChoice(choice))) ||
      newHosts(others, picks, priced, at).length > 0 ||
      newJoiners(others, picks, priced, at).length > 0
    return settable ? [unit.entryId] : []
  })
}

/** Names for the wargear and Enhancement slugs a unit like this is written in, from priced units of its datasheet. */
export function loadoutNames(
  units: readonly {
    wargear: readonly { name: string }[]
    enhancements: readonly string[]
    upgrades: readonly string[]
    choices: readonly { options: readonly { name: string; pieces?: readonly string[] }[] }[]
  }[],
) {
  const names = new Map<string, string>()
  for (const unit of units) {
    for (const piece of unit.wargear) names.set(wargearKey(piece.name), piece.name)
    for (const name of [...unit.enhancements, ...unit.upgrades]) names.set(routeSlug(name), name)
    for (const option of unit.choices.flatMap((choice) => choice.options)) {
      for (const piece of option.pieces ?? [option.name]) if (!names.has(wargearKey(piece))) names.set(wargearKey(piece), piece)
      if (!names.has(routeSlug(option.name))) names.set(routeSlug(option.name), option.name)
    }
  }
  return names
}

const spelled = (slug: string) => slug.charAt(0).toUpperCase() + slug.slice(1).replaceAll('-', ' ')

/** What a loadout value asks for beyond its datasheet, part by part. */
export function loadoutParts(text: string, unitName: (id: string) => string | undefined, names: ReadonlyMap<string, string>) {
  const like = parseUnitLike(text)
  if (!like) return []
  const named = (slug: string) => names.get(slug) ?? spelled(slug)
  return [
    ...(like.models === undefined ? [] : [countLabel(like.models, 'model')]),
    ...Object.entries(like.wargear).map(([key, count]) => `${named(key)} ×${count}`),
    ...like.enhancements.map(named),
    ...(like.with === undefined ? [] : [like.with === ALONE ? 'on its own' : `with ${unitName(like.with) ?? like.with}`]),
  ]
}

/** The Unit filter's datasheets, each followed by the loadouts of it the filter asks for, which read as the datasheet's name and what they ask for. */
export function withLoadouts(groups: readonly SearchableGroup[], values: readonly string[], partsOf: (text: string) => string[]) {
  return groups.map((group) => ({
    ...group,
    items: group.items.flatMap((item) => [
      item,
      ...values
        .filter((value) => isLoadout(value) && parseUnitLike(value)?.entryId === item.value)
        .map((value) => {
          const parts = partsOf(value).join(' · ') || 'any loadout'
          return {
            label: `${item.label} · ${parts}`,
            value,
            content: (
              <>
                {item.label}
                <span className="block text-xs text-dim">{parts}</span>
              </>
            ),
          }
        }),
    ]),
  }))
}

/** How many copies of each datasheet the Unit filter asks for a list takes. */
export function copiesDimension(chosen: readonly string[], offered: readonly OfferedUnit[]): FilterDimension {
  const named = new Map(offered.map((unit) => [unit.id, unit]))
  const units = [...new Set(chosen.map(unitOf))].flatMap((id) => named.get(id) ?? [])
  return {
    key: 'copies',
    label: 'Copies',
    pinned: true,
    multiple: true,
    groups: units.map((unit) => ({
      label: unit.name,
      items: Array.from({ length: unit.limit ?? 3 }, (_, index) => ({
        label: `${unit.name}: ${countLabel(index + 1, 'unit')}`,
        value: `${unit.id}_${index + 1}`,
        content: countLabel(index + 1, 'unit'),
      })),
    })),
  }
}

/** The datasheet a Unit filter value names, with or without a loadout. */
export const unitOf = (value: string) => (isLoadout(value) ? (parseUnitLike(value)?.entryId ?? value) : value)

/** A Copies filter without the values of units the Unit filter no longer asks for. */
export function keptCopies(facet: Facet | undefined, units: readonly string[]): Facet | undefined {
  if (!facet) return undefined
  const kept = (value: string) => units.map(unitOf).includes(value.slice(0, value.lastIndexOf('_')))
  const next = { ...facet, in: facet.in.filter(kept), out: facet.out.filter(kept) }
  return next.in.length || next.out.length ? next : undefined
}
