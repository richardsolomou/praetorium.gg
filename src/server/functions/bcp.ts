import { createServerFn } from '@tanstack/react-start'
import { bcpChallenge, importBcpHistory, linkedBcpAccount } from '../bcpAccountImport'
import { requireUserId } from '../playerSession'
import { mutationRpc, rpc } from '../rpc'
import { bcpImportSchema, bcpUserIdSchema } from '../../contracts/schemas'

/** A POST, since it issues a code the server keeps, and so nothing it carries lands in a URL. */
export const bcpImportCode = createServerFn({ method: 'POST' })
  .validator(bcpUserIdSchema)
  .handler(({ data }) => mutationRpc(async () => ({ code: await bcpChallenge(await requireUserId(), data.bcpUserId) })))

export const bcpAccount = createServerFn({ method: 'GET' }).handler(() =>
  rpc(async () => {
    const linked = await linkedBcpAccount(await requireUserId())
    return linked ? { name: linked.name } : null
  }),
)

/**
 * Links the account once its bio carries this player's code, then streams each game's outcome and the totals; without
 * an id it imports again from the linked account.
 */
export const importBcpBattles = createServerFn({ method: 'POST' })
  .validator(bcpImportSchema)
  .handler(({ data }) => mutationRpc(async () => importBcpHistory(await requireUserId(), data.bcpUserId)))
