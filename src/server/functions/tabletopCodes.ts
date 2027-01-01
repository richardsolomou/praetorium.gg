import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'
import { tabletopFileSchema } from '../../contracts/schemas'
import { fixedWindowRateLimit } from '../rateLimit'
import { mutationRpc } from '../rpc'
import { yellowscribeCode } from '../yellowscribe'

const rateLimit = fixedWindowRateLimit('too many Tabletop Simulator codes', 10)

/** Asked for here because Yellowscribe answers no other site's browser requests. */
export const tabletopCode = createServerFn({ method: 'POST' })
  .validator(tabletopFileSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const limited = rateLimit(getRequest())
      if (limited) throw limited
      return { code: await yellowscribeCode(data.file) }
    }),
  )
