/**
 * PROTOTYPE, throw away. A dev-only read of a whole variant group for the variant comparison prototype
 * (`src/client/features/rosters/RosterVariantComparison.prototype.tsx`).
 *
 * The client has only each list's name and its differences from the base, so this prices every list in the
 * group on the server and returns one row per datasheet with what each list fields of it. It refuses in
 * production builds and for any list the reader does not own.
 */
import { createServerFn } from '@tanstack/react-start'
import { app } from '../app'
import { currentUserId } from '../playerSession'
import { rpc } from '../rpc'
import { rosterIdSchema } from '../../contracts/schemas'
import { calculateRosterPrice, savedRosterPriceInput } from '../../shared/pricing'
import { hasWarlordToggle } from '../../core/unitChoices'
import { rosterDifferences } from '../../core/rosterDifferences'
import { UNIT_GROUPS, type UnitGroup } from '../../core/unitGroups'

export type PrototypeUnit = { models: number; points: number; loadout: string; warlord: boolean; enhancement: string | null }
export type PrototypeCell = { count: number; points: number; units: PrototypeUnit[] }
export type PrototypeVariantGroup = Awaited<ReturnType<typeof variantGroup>>

async function variantGroup(id: string) {
  if (process.env.NODE_ENV === 'production') return null
  const userId = await currentUserId()
  if (!userId) return null
  const service = app().service.rosterService
  const access = await service.rosterAccess(id, userId)
  if (!access?.editable) return null
  const group = await service.rosterGroup(userId, access.roster)
  const order = group.length ? group.map((member) => member.id) : [access.roster.id]
  const saved = await service.savedRostersByIds(userId, order)
  const rosters = order.flatMap((memberId) => saved.find((roster) => roster.id === memberId) ?? [])

  const priced = await Promise.all(
    rosters.map(async (roster) => {
      const loaded = await app().catalogueFor(roster.catalogueId)
      const rules = await app().rulesFor(roster.catalogueId)
      const price = loaded ? calculateRosterPrice(savedRosterPriceInput(roster), loaded, rules) : null
      return { roster, price, rules }
    }),
  )

  const members = priced.map(({ roster, price, rules }, index) => ({
    id: roster.id,
    name: roster.name || 'Unnamed roster',
    base: index === 0,
    points: price?.points ?? null,
    limit: roster.limit,
    detachments: price?.detachments.map((detachment) => detachment.name) ?? [],
    disposition: roster.disposition ? (rules?.dispositions.get(roster.disposition) ?? roster.disposition) : null,
    unitCount: roster.picks.filter((pick) => pick.attachedTo === undefined).length,
  }))

  // One row per datasheet across the whole group, each cell what one list fields of it.
  const rows = new Map<string, { key: string; name: string; group: string; cells: PrototypeCell[] }>()
  priced.forEach(({ roster, price }, column) => {
    for (const unit of price?.units ?? []) {
      const pick = roster.picks[unit.key]
      const key = `${pick?.catalogueId ?? ''}:${unit.entryId}`
      let row = rows.get(key)
      if (!row) {
        row = { key, name: unit.name, group: String(unit.group ?? 'other'), cells: priced.map(() => ({ count: 0, points: 0, units: [] })) }
        rows.set(key, row)
      }
      const cell = row.cells[column]!
      const wargear = unit.wargear
        .map((piece) => (piece.count > 1 ? `${piece.count}× ${piece.name}` : piece.name))
        .toSorted((left, right) => left.localeCompare(right))
      cell.count++
      cell.points += unit.points
      cell.units.push({
        models: unit.size.models,
        points: unit.points,
        loadout: wargear.join(', '),
        warlord: hasWarlordToggle(unit.toggles),
        enhancement: unit.enhancements[0] ?? null,
      })
    }
  })
  for (const row of rows.values())
    for (const cell of row.cells) cell.units.sort((left, right) => signature(left).localeCompare(signature(right)))

  // Every pair, so any variant can be read against any other, not only against the base.
  const pairs = rosters.flatMap((from) =>
    rosters
      .filter((to) => to.id !== from.id)
      .map((to) => {
        const differences = rosterDifferences(from, to)
        return {
          from: from.id,
          to: to.id,
          setup: differences.setup,
          added: differences.added.reduce((sum, unit) => sum + unit.count, 0),
          removed: differences.removed.reduce((sum, unit) => sum + unit.count, 0),
          loadouts: differences.loadouts,
        }
      }),
  )

  return {
    current: id,
    members,
    rows: [...rows.values()].toSorted(
      (left, right) =>
        UNIT_GROUPS.indexOf(left.group as UnitGroup) - UNIT_GROUPS.indexOf(right.group as UnitGroup) || left.name.localeCompare(right.name),
    ),
    pairs,
  }
}

const signature = (unit: PrototypeUnit) => `${unit.models}|${unit.loadout}|${unit.warlord ? 'W' : ''}|${unit.enhancement ?? ''}`

export const prototypeVariantGroup = createServerFn({ method: 'GET' })
  .validator(rosterIdSchema)
  .handler(({ data }) => rpc(() => variantGroup(data.id)))
