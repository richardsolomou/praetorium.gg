import { createServerFn } from '@tanstack/react-start'
import { app } from '../app'
import { rpc } from '../rpc'
import { tournamentListsPage, tournamentListsSchema } from '../tournamentListsPage'

/** The Tournament lists tab, a page at a time. `winningLists` sends every list whole to pages opened before this. */
export const tournamentLists = createServerFn({ method: 'GET' })
  .validator(tournamentListsSchema)
  .handler(({ data }) =>
    rpc(async () => {
      const instance = app()
      return tournamentListsPage(instance.winningLists.lists(), await instance.factionIndexFor(), data, Date.now())
    }),
  )
