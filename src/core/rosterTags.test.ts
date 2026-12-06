import { expect, it } from 'vitest'
import { applyRosterTagChange, readRosterTags, rosterTagOrFolderChangeSchema, type RosterTags } from './rosterTags'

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

/** Applies a change as the server receives one: checked against the schema queued and sent changes pass. */
const apply = (current: RosterTags, change: unknown) => applyRosterTagChange(current, rosterTagOrFolderChangeSchema.parse(change))

it('reads saved folders as tags, each list carrying its folder and every folder above it', () => {
  expect(readRosterTags(savedFolders).tagged).toEqual({ necrons: ['RTT', 'GT', 'Events'], orks: ['GT'] })
})

it('reads saved tags as they are', () => {
  expect(readRosterTags(tags)).toEqual(tags)
})

it('applies a folder change an older app queued, finding the folder by the name it became', () => {
  const read = readRosterTags(savedFolders)
  expect(apply(read, { kind: 'file', rosterIds: ['necrons'], folderId: 'events' }).tagged.necrons).toEqual(['Events'])
  expect(apply(read, { kind: 'file', rosterIds: ['necrons'], folderId: null }).tagged.necrons).toBeUndefined()
  expect(apply(read, { kind: 'file', rosterIds: ['orks'], folderId: 'empty' }).tagged.orks).toEqual(['Someday'])
  expect(apply(read, { kind: 'file', rosterIds: ['orks'], folderId: 'deleted' })).toBe(read)
  expect(apply(read, { kind: 'rename', id: 'other-gt', name: 'Grand Tournament' }).tagged.necrons).toEqual([
    'RTT',
    'Grand Tournament',
    'Events',
  ])
  expect(apply(read, { kind: 'move', id: 'rtt', parentId: null })).toBe(read)
})

it('files lists in a folder an older app made and queued in the same session', () => {
  const added = apply(tags, { kind: 'add', id: 'kotc', name: 'KotC', parentId: 'events' })
  expect(apply(added, { kind: 'file', rosterIds: ['necrons'], folderId: 'kotc' }).tagged.necrons).toEqual(['KotC'])
})

it('keeps the spelling a tag has, whatever case a new use types', () => {
  expect(apply(tags, { kind: 'add', rosterIds: ['necrons'], names: ['casual', 'EVENTS'] }).tagged.necrons).toEqual(['Events', 'Casual'])
})

it('merges a tag renamed to another tag’s name, so a list carrying both keeps one', () => {
  expect(apply(tags, { kind: 'rename', from: 'Casual', to: 'events' }).tagged).toEqual({ necrons: ['Events'], orks: ['Events'] })
})

it('keeps the name of the lists with no tag for them alone', () => {
  expect(() => rosterTagOrFolderChangeSchema.parse({ kind: 'add', rosterIds: ['necrons'], names: ['untagged'] })).toThrow()
  expect(() => rosterTagOrFolderChangeSchema.parse({ kind: 'rename', from: 'Casual', to: 'UNTAGGED' })).toThrow()
  const folders = { folders: [{ id: 'old', name: 'Untagged', parentId: null }], filed: { necrons: 'old' } }
  expect(readRosterTags(folders).tagged.necrons).toEqual(['Untagged folder'])
  expect(apply(tags, { kind: 'add', id: 'queued', name: 'untagged', parentId: null, rosterIds: ['necrons'] }).tagged.necrons).toEqual([
    'Events',
    'untagged folder',
  ])
})
