import { expect, it } from 'vitest'
import {
  applyRosterFolderChange,
  folderMoveTargets,
  rosterFolderChangeSchema,
  rosterFoldersSchema,
  type RosterFolders,
  UNFILED_FOLDER_SCOPE,
} from './rosterFolders'

const nested: RosterFolders = {
  folders: [
    { id: 'events', name: 'Events', parentId: null },
    { id: 'gt', name: 'GT', parentId: 'events' },
    { id: 'rtt', name: 'RTT', parentId: 'gt' },
  ],
  filed: { necrons: 'gt' },
}

it('refuses to move a folder inside one of its own folders', () => {
  expect(applyRosterFolderChange(nested, { kind: 'move', id: 'events', parentId: 'rtt' })).toBe(nested)
})

it('offers a folder exactly the moves a save keeps, and not the one where it already is', () => {
  // Four deep beside two deep, so some moves would pass the five-level limit.
  const deep: RosterFolders = {
    folders: [
      { id: 'a1', name: 'A1', parentId: null },
      { id: 'a2', name: 'A2', parentId: 'a1' },
      { id: 'a3', name: 'A3', parentId: 'a2' },
      { id: 'a4', name: 'A4', parentId: 'a3' },
      { id: 'b1', name: 'B1', parentId: null },
      { id: 'b2', name: 'B2', parentId: 'b1' },
    ],
    filed: {},
  }
  for (const folder of deep.folders) {
    const canMove = folderMoveTargets(deep.folders, folder.id)
    expect(canMove(folder.parentId)).toBe(false)
    expect(canMove('deleted')).toBe(false)
    for (const parentId of [null, ...deep.folders.map((target) => target.id)].filter((target) => target !== folder.parentId)) {
      const saved = applyRosterFolderChange(deep, { kind: 'move', id: folder.id, parentId })
      const movedTo = saved.folders.find((entry) => entry.id === folder.id)?.parentId
      expect(canMove(parentId), `${folder.id} into ${parentId}`).toBe(movedTo === parentId)
    }
  }
})

it('refuses a new folder whose id is the one the library uses for lists in no folder', () => {
  expect(rosterFolderChangeSchema.safeParse({ kind: 'add', id: UNFILED_FOLDER_SCOPE, name: 'Unfiled', parentId: null }).success).toBe(false)
})

it('refuses a saved document whose folders loop', () => {
  const looped = { ...nested, folders: nested.folders.map((folder) => (folder.id === 'events' ? { ...folder, parentId: 'rtt' } : folder)) }
  expect(rosterFoldersSchema.safeParse(looped).success).toBe(false)
})

it('deletes the folders inside a deleted folder and moves their lists up to the folder it was in', () => {
  expect(applyRosterFolderChange({ ...nested, filed: { necrons: 'rtt' } }, { kind: 'remove', id: 'gt' })).toEqual({
    folders: [{ id: 'events', name: 'Events', parentId: null }],
    filed: { necrons: 'events' },
  })
})

it('files nothing in a folder another device deleted', () => {
  expect(applyRosterFolderChange(nested, { kind: 'file', rosterIds: ['orks'], folderId: 'deleted' })).toBe(nested)
})

it('adds a folder to the folders already saved rather than replacing them', () => {
  expect(applyRosterFolderChange(nested, { kind: 'add', id: 'kotc', name: 'KotC', parentId: null }).folders).toHaveLength(4)
})

it('drops the filings of lists the player no longer has', () => {
  expect(applyRosterFolderChange(nested, { kind: 'file', rosterIds: ['orks'], folderId: 'events' }, new Set(['orks'])).filed).toEqual({
    orks: 'events',
  })
})
