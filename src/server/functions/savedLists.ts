import { createServerFn } from '@tanstack/react-start'
import { discoverListSchema } from '../../core/rosterTrending'
import { savedListsPageSchema } from '../../core/savedLists'
import { forSignedIn, requireUserId } from '../playerSession'
import { mutationRpc, rpc } from '../rpc'
import { saveList as saveListFor, savedListKeys as savedListKeysOf, savedListsPage, unsaveList as unsaveListFor } from '../savedLists'

/** A page of the signed-in player's saved Discover lists, each as its source shows it now; none for a visitor. */
export const savedLists = createServerFn({ method: 'GET' })
  .validator(savedListsPageSchema)
  .handler(({ data }) => rpc(() => forSignedIn({ rows: [], nextCursor: null }, (id) => savedListsPage(id, data.before))))

export const savedListKeys = createServerFn({ method: 'GET' }).handler(() => rpc(() => forSignedIn([], savedListKeysOf)))

export const saveList = createServerFn({ method: 'POST' })
  .validator(discoverListSchema)
  .handler(({ data }) => mutationRpc(async () => saveListFor(await requireUserId(), data)))

export const unsaveList = createServerFn({ method: 'POST' })
  .validator(discoverListSchema)
  .handler(({ data }) => mutationRpc(async () => unsaveListFor(await requireUserId(), data)))
