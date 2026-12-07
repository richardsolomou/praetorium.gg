import { expect, it } from 'vitest'
import { changedRosterTags, readRosterTags, rosterTagOrFolderChangeSchema, type RosterTags } from './rosterTags'

/** Folders as the app saved them before tags: Events › GT › RTT, a second "gt" at the top level, and an empty folder. */
const savedFolders = {
  folders: [
    { id: 'events', name: 'Events', parentId: null },
    { id: 'gt', name: 'GT', parentId: 'events' },
    { id: 'rtt', name: 'RTT', parentId: 'gt' },
    { id: 'other-gt', name: 'gt', parentId: null },
    { id: 'empty', name: 'Someday', parentId: null },
  ],
  filed: { necrons: 'rtt', orks: 'other-gt' },
}

const tags: RosterTags = { tagged: { necrons: ['Events'], orks: ['Events', 'Casual'] } }

/** Applies a change as the server receives one, checked against the schema queued and sent changes pass. */
const apply = (current: RosterTags, change: unknown) => changedRosterTags(current, rosterTagOrFolderChangeSchema.parse(change))

it('reads saved folders as tags, each list carrying its folder and every folder above it', () => {
  expect(readRosterTags(savedFolders).tagged).toEqual({ necrons: ['RTT', 'GT', 'Events'], orks: ['GT'] })
})

it('reads a folder named like the lists with no tag, beside one named for it, as one tag', () => {
  const folders = {
    folders: [
      { id: 'reserved', name: 'Untagged', parentId: null },
      { id: 'named', name: 'untagged folder', parentId: null },
    ],
    filed: { necrons: 'reserved', orks: 'named' },
  }
  expect(readRosterTags(folders).tagged).toEqual({ necrons: ['Untagged folder'], orks: ['Untagged folder'] })
})

it('files a list from an older app’s queue in the folder and every folder above it, keeping its own tags', () => {
  const read = readRosterTags(savedFolders)
  const painted = apply(read, { kind: 'add', rosterIds: ['orks'], names: ['Painting'] })!
  expect(apply(painted, { kind: 'file', rosterIds: ['orks'], folderId: 'rtt' })?.tagged.orks).toEqual(['GT', 'Painting', 'RTT', 'Events'])
  expect(apply(painted, { kind: 'file', rosterIds: ['orks'], folderId: null })?.tagged.orks).toEqual(['Painting'])
})

it('keeps a tag the player added by hand when an older app files the list into a folder of that name and out again', () => {
  const folders = {
    folders: [
      { id: 'events', name: 'Events', parentId: null },
      { id: 'paint', name: 'Painting', parentId: null },
    ],
    filed: { orks: 'events' },
  }
  const painted = apply(readRosterTags(folders), { kind: 'add', rosterIds: ['orks'], names: ['Painting'] })!
  const filed = apply(painted, { kind: 'file', rosterIds: ['orks'], folderId: 'paint' })!
  expect(filed.tagged.orks).toEqual(['Painting'])
  expect(apply(filed, { kind: 'file', rosterIds: ['orks'], folderId: null })?.tagged.orks).toEqual(['Painting'])
})

it('files nothing in a folder another device deleted', () => {
  const read = readRosterTags(savedFolders)
  expect(apply(read, { kind: 'file', rosterIds: ['orks'], folderId: 'deleted' })).toEqual(read)
})

it('renames an old folder from an older app’s queue only for the lists that were in it', () => {
  // Two folders were named GT; only the top-level one's list is renamed.
  expect(apply(readRosterTags(savedFolders), { kind: 'rename', id: 'other-gt', name: 'Grand Tournament' })?.tagged).toEqual({
    necrons: ['RTT', 'GT', 'Events'],
    orks: ['Grand Tournament'],
  })
})

it('deletes an old folder from an older app’s queue only from the lists that were in it', () => {
  expect(apply(readRosterTags(savedFolders), { kind: 'remove', id: 'other-gt' })?.tagged).toEqual({ necrons: ['RTT', 'GT', 'Events'] })
})

it('moves the lists of a deleted old folder, and the folders inside it, up to the folder it was in', () => {
  expect(apply(readRosterTags(savedFolders), { kind: 'remove', id: 'gt' })?.tagged).toEqual({ necrons: ['Events'], orks: ['GT'] })
})

it('moves an old folder from an older app’s queue with its lists', () => {
  expect(apply(readRosterTags(savedFolders), { kind: 'move', id: 'rtt', parentId: null })?.tagged.necrons).toEqual(['RTT'])
})

it('changes nothing when an older app moves an old folder into one another device deleted', () => {
  const read = readRosterTags(savedFolders)
  expect(apply(read, { kind: 'move', id: 'rtt', parentId: 'deleted' })).toEqual(read)
})

it('puts a folder’s own tag back on a list an older app files straight into it', () => {
  const withoutEvents = apply(readRosterTags(savedFolders), { kind: 'remove', rosterIds: ['necrons'], names: ['Events'] })!
  expect(apply(withoutEvents, { kind: 'file', rosterIds: ['necrons'], folderId: 'events' })?.tagged.necrons).toEqual(['Events'])
})

it('puts a new folder’s tag on a list an older app files into it, though another folder had that name', () => {
  const withoutEvents = apply(readRosterTags(savedFolders), { kind: 'remove', rosterIds: ['necrons'], names: ['Events'] })!
  const added = apply(withoutEvents, { kind: 'add', id: 'new-events', name: 'Events', parentId: null, rosterIds: ['necrons'] })
  expect(added?.tagged.necrons).toEqual(['Events'])
})

it('leaves off a parent’s tag the player took off when an older app renames a folder inside it', () => {
  const withoutEvents = apply(readRosterTags(savedFolders), { kind: 'delete', name: 'Events' })!
  expect(apply(withoutEvents, { kind: 'rename', id: 'rtt', name: 'Round 1' })?.tagged.necrons).toEqual(['GT', 'Round 1'])
})

it('files lists in a folder an older app made and queued in the same session', () => {
  const added = apply(tags, { kind: 'add', id: 'kotc', name: 'KotC', parentId: null })!
  expect(apply(added, { kind: 'file', rosterIds: ['necrons'], folderId: 'kotc' })?.tagged.necrons).toEqual(['Events', 'KotC'])
})

it('keeps the spelling a tag has, whatever case a new use types', () => {
  expect(apply(tags, { kind: 'add', rosterIds: ['necrons'], names: ['casual', 'EVENTS'] })?.tagged.necrons).toEqual(['Events', 'Casual'])
})

it('merges a tag into another only when the rename asks to, so a list carrying both keeps one', () => {
  expect(apply(tags, { kind: 'rename', from: 'Casual', to: 'events' })).toBeNull()
  expect(apply(tags, { kind: 'rename', from: 'Casual', to: 'events', merge: true })?.tagged).toEqual({
    necrons: ['Events'],
    orks: ['Events'],
  })
})

it('refuses a tag on a list that already carries as many as it may', () => {
  const full: RosterTags = { tagged: { necrons: Array.from({ length: 20 }, (_, at) => `Tag ${at}`) } }
  expect(apply(full, { kind: 'add', rosterIds: ['necrons'], names: ['One more'] })).toBeNull()
})

it('keeps the name of the lists with no tag for them alone', () => {
  expect(() => rosterTagOrFolderChangeSchema.parse({ kind: 'add', rosterIds: ['necrons'], names: ['untagged'] })).toThrow()
  expect(() => rosterTagOrFolderChangeSchema.parse({ kind: 'rename', from: 'Casual', to: 'UNTAGGED' })).toThrow()
  expect(apply(tags, { kind: 'add', id: 'queued', name: 'untagged', parentId: null, rosterIds: ['necrons'] })?.tagged.necrons).toEqual([
    'Events',
    'untagged folder',
  ])
})
