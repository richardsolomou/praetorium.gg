import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'
import { fromNewRecruitShare, newRecruitShareId } from '../../core/newRecruit'
import { importableRostersSchema } from '../../contracts/schemas'
import { app } from '../app'
import { newRecruitShare } from '../newRecruit'
import { fixedWindowRateLimit } from '../rateLimit'
import { importParsedList } from '../rosterImport'
import { legacyImportIds, legacyModels } from '../legacyNames'
import { inTurn, mutationRpc } from '../rpc'

const rateLimit = fixedWindowRateLimit('too many roster searches', 10)

/**
 * From New Recruit share links, matched as a pasted list is; each streams in as it is read, and one that cannot be read is
 * named with the reason, never left out.
 */
export const findImportableRosters = createServerFn({ method: 'POST' })
  .validator(importableRostersSchema)
  .handler(({ data }) =>
    mutationRpc(async () => {
      const limited = rateLimit(getRequest())
      if (limited) throw limited
      const instance = app()
      if (!instance.catalogue()) throw new Response('Army data is unavailable. Try again later.', { status: 503 })
      const factions = (await instance.factionsFor())?.factions ?? []
      // Entry ids are the same in every rules version, so the frozen BSData names name them all, the newest last; one
      // not frozen reads as unknown, which `scripts/legacyIds.integration.test.ts` refuses.
      const known = (id: string) => {
        const name = (legacyImportIds.datasheetNames.get(id) ?? legacyImportIds.entryNames.get(id))?.at(-1)
        return name === undefined ? undefined : { name, model: legacyModels.has(id) }
      }
      // Every link is asked for at once and read in turn; a failed ask is answered in its turn.
      const asked = data.links.map((link) => {
        const id = newRecruitShareId(link)
        const share = id ? newRecruitShare(id) : null
        share?.catch(() => {})
        return { link, id, share }
      })
      const rosters = inTurn(asked, async ({ link, id, share }) => {
        if (!id || !share) return { kind: 'unread' as const, key: link, problem: 'This is not a New Recruit share link.' }
        const opened = await share
        const list = opened && fromNewRecruitShare(opened, known)
        if (!list) return { kind: 'unread' as const, key: id, problem: 'This link does not open a list.' }
        if (!list.units.length) return { kind: 'unread' as const, key: id, problem: `${list.name} has no units yet.` }
        return { kind: 'read' as const, key: id, imported: await importParsedList(list, 'newrecruit', factions) }
      })
      // A page opened before a release still reads `found`.
      return { found: true as const, rosters }
    }),
  )
