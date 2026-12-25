import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { app } from '../app'
import { listedFactions } from '../listFactions'
import { cachedRosterPrice } from '../rosterPrices'
import { rpc } from '../rpc'
import { WINNING_LIST_GONE } from '../winningLists'
import { tournamentDiscoverySchema } from '../../core/tournamentDiscovery'
import { tournamentDiscoveryPage } from '../tournamentDiscoveryPage'
import { withRosterEngagement } from '../rosterEngagement'
import { heldListBookSchema } from '../../contracts/schemas'

/** Tournament placings whose lists import cleanly, as many as the first import has checked, and whether it still is. */
export const winningLists = createServerFn({ method: 'GET' }).handler(() => rpc(async () => app().winningLists.lists()))

export const discoverTournamentLists = createServerFn({ method: 'GET' })
  .validator(tournamentDiscoverySchema)
  .handler(({ data }) =>
    rpc(async () => {
      const instance = app()
      const indexed = await listedFactions((await instance.factionIndexFor())?.factions ?? [])
      const { lists, checking } = instance.winningLists.lists()
      const page = tournamentDiscoveryPage(lists ?? [], indexed, data)
      return { ...page, lists: await withRosterEngagement(page.lists, ({ id }) => ({ source: 'tournament', id })), checking }
    }),
  )

/** How many of a faction's top-four lists field each datasheet, or null while the first import is still running. */
export const topFourUnitCounts = createServerFn({ method: 'GET' })
  .validator(z.object({ catalogueId: heldListBookSchema }))
  .handler(({ data }) => rpc(async () => app().winningLists.unitCounts(data.catalogueId)))

/** A faction's top-four lists that field one datasheet, newest first, or null while the first import is still running. */
export const topFourUnitLists = createServerFn({ method: 'GET' })
  .validator(z.object({ catalogueId: heldListBookSchema, entryId: z.string().max(80) }))
  .handler(({ data }) => rpc(async () => app().winningLists.unitLists(data.catalogueId, data.entryId)))

/** How a faction's published lists at one battle size spread in the figures a roster is compared by, never a list itself. */
export const tournamentListComparison = createServerFn({ method: 'GET' })
  .validator(z.object({ catalogueId: heldListBookSchema, battleSize: z.number().int().positive().max(100_000) }))
  .handler(({ data }) => rpc(() => app().winningLists.comparison(data.catalogueId, data.battleSize)))

/** One placing's list as it imports today with its price, to read before copying, and the draft a copy is saved from. */
export const winningList = createServerFn({ method: 'GET' })
  .validator(z.object({ id: z.string().max(64) }))
  .handler(({ data }) =>
    rpc(async () => {
      const instance = app()
      const found = await instance.winningLists.list(data.id)
      if (!found) throw new Response(WINNING_LIST_GONE, { status: 404 })
      const { list, units, draft, text } = found
      const setup = { ...list, picks: units, waivedRules: undefined, optionalRules: undefined, borrowedDetachmentId: null }
      // An imported list changes only with the release or the catalogue, and a price is kept by its catalogue. The list never
      // waits for a rules version still to be loaded; the screen then asks for the price itself.
      const price = instance.rulesVersionLoaded(list.catalogueId)
        ? await cachedRosterPrice({ ...setup, id: `tournament-list:${list.id}`, updatedAt: 0 }).catch(() => null)
        : null
      // Only a page opened before this release reads `text`, to open the list in the import review.
      return { list, units, draft, text, price }
    }),
  )
