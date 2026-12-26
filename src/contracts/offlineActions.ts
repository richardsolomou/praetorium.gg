import { z } from 'zod'
import * as schemas from './schemas'
import { rosterTagChangeSchema } from '../core/rosterTags'

export const offlineActionSchemas = {
  setOwned: schemas.ownedSchema,
  setCollectionModels: schemas.collectionModelsSchema,
  setCollectionProgress: schemas.collectionProgressSchema,
  setCollectionCountsAs: schemas.collectionCountsAsSchema,
  setCollectionWanted: schemas.collectionWantedSchema,
  moveCollectionWishes: schemas.collectionWishMoveSchema,
  setFavouriteFaction: schemas.favouriteFactionSchema,
  setFavouriteDetachment: schemas.favouriteDetachmentSchema,
  setFavouriteDatasheet: schemas.favouriteDatasheetSchema,
  rememberMatchup: schemas.rememberMatchupSchema,
  forgetMatchup: schemas.forgetMatchupSchema,
  setAbilityReminder: schemas.setAbilityReminderSchema,
  removeAbilityReminder: schemas.removeAbilityReminderSchema,
  setPlayerDefaults: schemas.playerDefaultsSchema,
  // A folder change an app from before tags queued, kept only so the server can refuse it with a
  // call to update.
  changeRosterFolders: z.looseObject({ kind: z.enum(['add', 'rename', 'move', 'remove', 'file']) }),
  changeRosterTags: rosterTagChangeSchema,
  setPushNotifications: schemas.pushPreferenceSchema,
  updateOnboardingProgress: schemas.onboardingUpdateSchema,
  requestFriend: schemas.friendSchema,
  acceptFriend: schemas.friendSchema,
  rejectFriend: schemas.friendSchema,
  removeFriend: schemas.friendSchema,
  acceptFriendInvite: schemas.friendInviteSchema,
  createFriendInvite: z.object({}),
  cancelFriendInvite: z.object({}),
  createSealedEvent: schemas.createSealedEventSchema,
  joinSealedEvent: schemas.sealedEventSchema,
  addSealedEventEntrants: schemas.addSealedEventEntrantsSchema,
  admitSealedEventEntries: schemas.admitSealedEventEntriesSchema,
  moderateSealedEventEntry: schemas.moderateSealedEventEntrySchema,
  submitSealedEventRoster: schemas.submitSealedEventRosterSchema.extend({
    capturedRoster: schemas.rosterContentSchema,
    catalogueRevision: z.string().min(1).max(128),
  }),
  setSealedEventTeamDisposition: schemas.setSealedEventTeamDispositionSchema,
  setSealedEventTeamWarlord: schemas.setSealedEventTeamWarlordSchema,
  revealSealedEvent: schemas.sealedEventSchema,
  unsealSealedEventRoster: schemas.sealedEventRosterSchema,
  assignSealedEventRosterRequirement: schemas.assignSealedEventRosterRequirementSchema,
  assignSealedEventTeam: schemas.assignSealedEventTeamSchema,
  chooseSealedEventSide: schemas.chooseSealedEventSideSchema,
  updateSealedEvent: schemas.updateSealedEventSchema,
  deleteSealedEvent: schemas.tokenSchema,
  deleteBattle: schemas.deleteBattleSchema,
  createBattle: schemas.createBattleSchema,
  createSealedEventBattle: schemas.createSealedEventBattleSchema,
} as const
export type OfflineActionKind = keyof typeof offlineActionSchemas
export const offlineActionKind = z.enum(Object.keys(offlineActionSchemas) as [OfflineActionKind, ...OfflineActionKind[]])
export const offlineActionSchema = z.object({
  owner: z.string().min(1).max(128),
  operationId: z.uuid(),
  kind: offlineActionKind,
  input: z.unknown(),
  createdAt: z.number().int().nonnegative(),
  identifiers: z
    .record(z.string().min(1).max(32), z.uuid())
    .refine((value) => Object.keys(value).length <= 8)
    .default({}),
})
