import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'
import { facetSchema, periodFields } from '../../core/listFilter'
import { ROSTER_SEARCH_MAX_LENGTH } from '../../core/rosterDiscovery'
import { tournamentListsPage } from '../../shared/tournamentListsPage'
import { app } from '../app'
import { rpc } from '../rpc'

const tournamentListsSchema = z.object({
  q: z.string().max(ROSTER_SEARCH_MAX_LENGTH).optional(),
  ...periodFields,
  faction: facetSchema,
  detachment: facetSchema,
  unit: facetSchema,
  disposition: facetSchema,
  placing: facetSchema,
  players: facetSchema,
  legality: facetSchema,
  after: z.string().max(64).nullable().default(null),
})

/** The Tournament lists tab, a page at a time. `winningLists` sends every list whole to pages opened before this. */
export const tournamentLists = createServerFn({ method: 'GET' })
  .validator(tournamentListsSchema)
  .handler(({ data }) =>
    rpc(async () => {
      const instance = app()
      return tournamentListsPage(instance.winningLists.lists(), await instance.factionIndexFor(), data, Date.now())
    }),
  )
