import type { ReactNode } from 'react'
import { battlebaseAccount, battlebaseImportCode, importBattlebaseBattles } from '../../functions'
import { battlebaseAccountKey } from '../../queries/queryKeys'
import { TrackerImport, type TrackerImportProps } from './TrackerImport'

type Linked = NonNullable<Awaited<ReturnType<typeof battlebaseAccount>>>
type Details = { username: string }

/** What a BattleBase import says and asks for; the rest runs as every tracker's import does. */
const BATTLEBASE: Omit<TrackerImportProps<Linked, Details>, 'picker' | 'onBusy' | 'onDone'> = {
  source: 'battlebase',
  account: {
    key: battlebaseAccountKey(),
    read: () => battlebaseAccount(),
    notice: (linked) => (
      <p className="text-sm">
        Your BattleBase account is <strong>{linked.username}</strong>. Importing again brings in games you finished there since.
      </p>
    ),
    switchLabel: 'Use a different BattleBase account',
  },
  field: {
    id: 'battlebase-username',
    label: 'BattleBase username',
    maxLength: 64,
    valid: (username) => username.trim() !== '',
  },
  proof: {
    code: (username) => battlebaseImportCode({ data: { username } }),
    steps: (
      <>
        To show the BattleBase account is yours, add this code to your BattleBase tagline: open your profile there, choose{' '}
        <strong>Add tagline</strong> or <strong>Edit</strong>, paste it and save.
      </>
    ),
  },
  refusals: {
    unverified: 'Your BattleBase tagline doesn’t show the code yet. Save it there, then try again.',
    notFound: (username) => `No BattleBase player is called ${username}.`,
  },
  progress: { label: 'Battles read', noun: 'battle', finding: 'Finding your battles…' },
  start: async (username) => {
    const result = await importBattlebaseBattles({ data: username === null ? {} : { username } })
    if (result.outcome !== 'imported') return result
    const { outcomes, counts } = result
    return { outcome: 'imported', outcomes, counts, details: { username: result.username } }
  },
  resultNotes: (details) => (
    <p className="text-sm text-dim">
      Your BattleBase account {details.username} is linked, so games anyone brings in with you in them put you in your seat. You can remove
      the code from your tagline.
    </p>
  ),
}

/**
 * Imports a player's finished BattleBase battles. The first import links the BattleBase account
 * once its tagline shows a code; every later one is a single press.
 */
export function BattlebaseImport({ picker, onBusy, onDone }: { picker: ReactNode; onBusy: (busy: boolean) => void; onDone: () => void }) {
  return <TrackerImport {...BATTLEBASE} picker={picker} onBusy={onBusy} onDone={onDone} />
}
