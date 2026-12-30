import { rm } from 'node:fs/promises'
import path from 'node:path'
import { expect, it } from 'vitest'
import { migrateDatabase } from '../db/database'
import { freshDatabase, migrationsBefore } from '../db/testDatabase'

it('checks the medals of everyone in a battle that was kept off the leaderboard again as the review goes', async () => {
  const before = await migrationsBefore('0024_drop_leaderboard_review')
  const local = await freshDatabase(before).finally(() => rm(before, { recursive: true, force: true }))
  try {
    const client = local.database.$client
    const players = ['excluded-player', 'their-opponent', 'in-excluded-battle', 'checked-before', 'untouched-one', 'untouched-two']
    await client`insert into "user" ${client(
      players.map((id) => ({
        id,
        name: id,
        email: `${id}@example.com`,
        emailVerified: true,
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:00:00Z',
      })),
    )}`
    const seats = {
      theirs: ['excluded-player', 'their-opponent'],
      excluded: ['in-excluded-battle', 'checked-before', 'deleted-account'],
      counted: ['untouched-one', 'untouched-two'],
    }
    await client`insert into battle_users ${client(
      Object.entries(seats).flatMap(([battle, seated]) =>
        seated.map((user, side) => ({ key: `${battle}:${user}`, battle_id: battle, user_id: user, side, joined_at: 1 })),
      ),
    )}`
    await client`insert into leaderboard_exclusions ${client([
      { key: 'player', kind: 'player', subject_id: 'excluded-player', excluded_at: 1 },
      { key: 'battle', kind: 'battle', subject_id: 'excluded', excluded_at: 1 },
    ])}`
    await client`insert into achievement_checks ${client([
      { user_id: 'checked-before', revision: 4, checked: 4, quiet: false },
      { user_id: 'untouched-one', revision: 2, checked: 2, quiet: false },
    ])}`
    await migrateDatabase(local.database, path.resolve('drizzle'))
    const waiting = await client<{ user_id: string }[]>`select user_id from achievement_checks where revision > checked order by user_id`
    expect(waiting.map((row) => row.user_id)).toEqual(['checked-before', 'excluded-player', 'in-excluded-battle', 'their-opponent'])
  } finally {
    await local.close()
  }
})
