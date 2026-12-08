import { createServerFn } from '@tanstack/react-start'
import { issueBcpChallenge } from '../bcp'
import { importBcpHistory, linkedBcpAccount } from '../bcpAccountImport'
import { requireUserId } from '../playerSession'
import { mutationRpc, rpc } from '../rpc'
import { bcpImportSchema, bcpUserIdSchema } from '../../contracts/schemas'

/**
 * The code this account puts in its Best Coast Pairings bio to show the BCP account is its own.
 * A POST, since it issues a code the server keeps, and so nothing it carries lands in a URL.
 */
export const bcpImportCode = createServerFn({ method: 'POST' })
  .validator(bcpUserIdSchema)
  .handler(({ data }) => mutationRpc(async () => ({ code: issueBcpChallenge(await requireUserId(), data.bcpUserId) })))

/** The BCP account this player proved is theirs, if any. */
export const bcpAccount = createServerFn({ method: 'GET' }).handler(() =>
  rpc(async () => {
    const linked = await linkedBcpAccount(await requireUserId())
    return linked ? { name: linked.name } : null
  }),
)

/**
 * Links the BCP account named by id once its bio carries this player's code, and imports its
 * finished 40k tournament games, streaming each game's outcome and then the totals. Without an
 * id it imports again from the linked account.
 */
export const importBcpBattles = createServerFn({ method: 'POST' })
  .validator(bcpImportSchema)
  .handler(({ data }) => mutationRpc(async () => importBcpHistory(await requireUserId(), data.bcpUserId)))
