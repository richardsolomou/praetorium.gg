import type { z } from 'zod'
import type {
  copyRosterRevisionSchema,
  copyRosterSchema,
  restoreRosterRevisionSchema,
  rosterArchiveSchema,
  rosterEditSchema,
  rosterVisibilitySchema,
} from '../contracts/schemas'
import type { RosterVisibility } from '../core/savedRoster'
import { app } from './app'
import { captureMutation } from './mutationTelemetry'
import { captureRosterCreated, rosterVariantProperties } from './rosterTelemetry'
import { copyRosterRevision, copySavedRoster, saveOwnedRoster } from './saveOwnedRoster'

/** Where a version was restored or copied from: the editor's History pane, or an agent. */
type VersionSource = 'editor' | 'agent'

export const rosterActions = {
  /** `expectedUpdatedAt` refuses the save over a roster saved since the read it was written against. */
  async save(owner: string, data: z.infer<typeof rosterEditSchema> & { expectedUpdatedAt?: number }) {
    const saved = await saveOwnedRoster(owner, data)
    // Counted when a row is made, as a visitor's list arrives with the id it was built under.
    if (saved.created) await captureRosterCreated(app(), owner, data)
    return saved
  },
  async setVisibility(owner: string, data: z.infer<typeof rosterVisibilitySchema>) {
    const instance = app()
    await instance.service.rosterService.setRosterVisibility(owner, data.id, data.visibility)
    captureMutation(owner, 'roster_visibility_updated', { visibility: data.visibility })
  },
  async copy(owner: string, data: z.infer<typeof copyRosterSchema>) {
    const copied = await copySavedRoster(owner, data.id, data.variant, data.setup)
    if (!copied) throw new Response('roster not found', { status: 404 })
    await captureRosterCreated(app(), owner, copied.data, { variant: data.variant })
    return { id: copied.id, visibility: copied.data.visibility }
  },
  /**
   * A list of its own, never a variant, even from a variant's version. `visibility` and `versionKey` are what an agent's
   * approval pinned (`copy_roster_version`).
   */
  async copyRevision(
    owner: string,
    data: z.infer<typeof copyRosterRevisionSchema> & { visibility?: RosterVisibility; versionKey?: string },
    source: VersionSource,
  ) {
    const copied = await copyRosterRevision(owner, data.id, data.name, { visibility: data.visibility, versionKey: data.versionKey })
    if (!copied) throw new Response('That version is not yours, or its list was deleted.', { status: 404 })
    await captureRosterCreated(app(), owner, copied.data, { from_version: true })
    captureMutation(owner, 'roster_version_copied', { source })
    return { id: copied.id, visibility: copied.data.visibility }
  },
  async restoreRevision(owner: string, data: z.infer<typeof restoreRosterRevisionSchema>, source: VersionSource) {
    const restored = await app().service.rosterService.restoreRosterRevision(owner, data.id, data.expectedUpdatedAt)
    // Counted once committed, so a refused restore is never read as one.
    captureMutation(owner, 'roster_version_restored', { source })
    return restored
  },
  async delete(owner: string, id: string) {
    // Read before the delete, while the list still counts in its group.
    const variant = await rosterVariantProperties(id, { owner })
    await app().service.rosterService.deleteRoster(owner, id)
    captureMutation(owner, 'roster_deleted', variant)
  },
  async setArchived(owner: string, data: z.infer<typeof rosterArchiveSchema>) {
    const saved = await app().service.rosterService.setRosterArchived(owner, data.id, data.archived)
    captureMutation(owner, 'roster_archive_updated', { archived: data.archived })
    return saved
  },
}
