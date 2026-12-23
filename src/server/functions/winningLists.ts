import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { app } from '../app'
import { listedFactions } from '../listFactions'
import { rpc } from '../rpc'
import { WINNING_LIST_GONE } from '../winningLists'
import { winningListUnitPages } from '../winningListPages'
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

/** Where each unit a faction's tournament lists field is read, by datasheet id; one with no page is left out. */
export const tournamentUnitPages = createServerFn({ method: 'GET' })
  .validator(z.object({ catalogueId: heldListBookSchema }))
  .handler(({ data }) => rpc(() => winningListUnitPages(data.catalogueId)))

/** One placing's list as it imports today, to read before importing, with its army text for the import review. */
export const winningList = createServerFn({ method: 'GET' })
  .validator(z.object({ id: z.string().max(64) }))
  .handler(({ data }) =>
    rpc(async () => {
      const found = await app().winningLists.list(data.id)
      if (!found) throw new Response(WINNING_LIST_GONE, { status: 404 })
      return { list: found.list, units: found.units, text: found.text }
    }),
  )
