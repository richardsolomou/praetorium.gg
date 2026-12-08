import { createServerFn } from '@tanstack/react-start'
import { parseBcpProfileUrl } from '../../core/bcpBattle'
import { bcpCode } from '../bcp'
import { importBcpHistory, linkedBcpAccount } from '../bcpAccountImport'
import { requireUserId } from '../playerSession'
import { mutationRpc, rpc } from '../rpc'
import { bcpImportSchema, bcpProfileUrlSchema } from '../../contracts/schemas'

/** The code this account puts in its Best Coast Pairings bio to show the BCP account is its own. */
export const bcpImportCode = createServerFn({ method: 'GET' })
  .validator(bcpProfileUrlSchema)
  .handler(({ data }) => rpc(async () => ({ code: bcpCode(await requireUserId(), parseBcpProfileUrl(data.profileUrl)!) })))

/** The BCP account this player proved is theirs, if any. */
export const bcpAccount = createServerFn({ method: 'GET' }).handler(() =>
  rpc(async () => {
    const linked = await linkedBcpAccount(await requireUserId())
    return linked ? { name: linked.name } : null
  }),
)

/**
 * Links the BCP account a profile link names once its bio carries this player's code, and imports
 * its finished 40k tournament games, streaming each game's outcome and then the totals. Without a
 * link it imports again from the linked account.
 */
export const importBcpBattles = createServerFn({ method: 'POST' })
  .validator(bcpImportSchema)
  .handler(({ data }) => mutationRpc(async () => importBcpHistory(await requireUserId(), data.profileUrl)))
