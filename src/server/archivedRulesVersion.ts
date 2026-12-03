import { app } from './app'

/** Lists on an archived rules version are only read, so no new unit loadout is saved on one either. */
export async function refuseArchivedRulesVersion(catalogueId: string) {
  if ((await app().catalogueFor(catalogueId))?.edition?.status === 'retired')
    throw new Response('That rules version is archived. Save this unit on the current rules.', { status: 409 })
}
