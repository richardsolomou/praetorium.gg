import { createServerFn } from '@tanstack/react-start'
import { battlebaseCode } from '../battlebase'
import { importBattlebaseHistory, linkedBattlebaseAccount } from '../battlebaseAccountImport'
import { requireUserId } from '../playerSession'
import { mutationRpc, rpc } from '../rpc'
import { battlebaseImportSchema, battlebaseUsernameSchema } from '../../contracts/schemas'

export const battlebaseImportCode = createServerFn({ method: 'GET' })
  .validator(battlebaseUsernameSchema)
  .handler(({ data }) => rpc(async () => ({ code: battlebaseCode(await requireUserId(), data.username) })))

export const battlebaseAccount = createServerFn({ method: 'GET' }).handler(() =>
  rpc(async () => {
    const linked = await linkedBattlebaseAccount(await requireUserId())
    return linked ? { username: linked.name } : null
  }),
)

/**
 * Links the account once its tagline carries this player's code, then streams each battle's outcome and the totals;
 * without a username it imports again from the linked account.
 */
export const importBattlebaseBattles = createServerFn({ method: 'POST' })
  .validator(battlebaseImportSchema)
  .handler(({ data }) => mutationRpc(async () => importBattlebaseHistory(await requireUserId(), data.username)))
