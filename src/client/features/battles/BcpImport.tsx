import type { ReactNode } from 'react'
import { parseBcpProfileUrl } from '../../../core/bcpBattle'
import { bcpAccount, bcpImportCode, importBcpBattles } from '../../functions'
import { bcpAccountKey } from '../../queries/queryKeys'
import { TrackerImport, type TrackerImportProps } from './TrackerImport'

type Linked = NonNullable<Awaited<ReturnType<typeof bcpAccount>>>
type Details = { accountName: string; truncated: boolean; incomplete: boolean }

/** What a Best Coast Pairings import says and asks for; the rest runs as every tracker's import does. */
const BCP: Omit<TrackerImportProps<Linked, Details>, 'picker' | 'onBusy' | 'onDone'> = {
  source: 'bcp',
  account: {
    key: bcpAccountKey(),
    read: () => bcpAccount(),
    notice: (linked) => (
      <p className="text-sm">
        Your Best Coast Pairings account is <strong>{linked.name}</strong>. Importing again brings in 40k tournament games you finished
        there since.
      </p>
    ),
  },
  field: {
    id: 'bcp-profile-url',
    label: 'Best Coast Pairings profile link',
    type: 'url',
    maxLength: 300,
    placeholder: 'https://www.bestcoastpairings.com/user/…',
    hint: 'Open your profile on Best Coast Pairings and copy the link from the address bar.',
    valid: (profileUrl) => parseBcpProfileUrl(profileUrl) !== null,
    invalidMessage: 'Enter the link to your Best Coast Pairings profile, like https://www.bestcoastpairings.com/user/…',
  },
  proof: {
    // Only the id leaves the browser, never the rest of a pasted link.
    code: (profileUrl) => bcpImportCode({ data: { bcpUserId: parseBcpProfileUrl(profileUrl)! } }),
    steps: (
      <>
        To show the Best Coast Pairings account is yours, add this code to your profile bio there: open your profile, edit it, paste the
        code into <strong>Bio</strong> and save. The code lasts 30 minutes.
      </>
    ),
    notice:
      'Imported games are public, like any battle: they show both factions, the final scores and the date. An opponent who hasn’t linked their account shows as “BCP opponent”.',
  },
  refusals: {
    unverified:
      'Your Best Coast Pairings bio doesn’t show this code yet. Save it there, then try again. If the code expired or was reset, change the link and choose Next, or reopen Import battles, to get a new one.',
    notFound: () => 'Best Coast Pairings has no profile at that link.',
  },
  progress: { label: 'Games read', noun: 'game', finding: 'Finding your games…' },
  start: async (profileUrl) => {
    const result = await importBcpBattles({ data: profileUrl === null ? {} : { bcpUserId: parseBcpProfileUrl(profileUrl)! } })
    if (result.outcome !== 'imported') return result
    const { outcomes, counts, accountName, truncated, incomplete } = result
    return { outcome: 'imported', outcomes, counts, details: { accountName, truncated, incomplete } }
  },
  telemetry: (details) => ({ truncated: details.truncated, incomplete: details.incomplete }),
  resultNotes: (details) => (
    <>
      {details.truncated ? (
        <p className="text-sm">
          This import reached its limit and brought in part of your Best Coast Pairings history; remaining events were left out.
        </p>
      ) : null}
      {details.incomplete ? (
        <p className="text-sm">
          Best Coast Pairings didn’t answer for some of your events, so their games aren’t here yet. Try importing again later.
        </p>
      ) : null}
      <p className="text-sm text-dim">
        Your Best Coast Pairings account {details.accountName} is linked, so games anyone brings in with you in them put you in your seat.
        You can remove the code from your bio.
      </p>
    </>
  ),
}

/**
 * Imports a player's finished 40k tournament games from Best Coast Pairings. The first import
 * links the BCP account once its bio shows a code; every later one is a single press.
 */
export function BcpImport({ picker, onBusy, onDone }: { picker: ReactNode; onBusy: (busy: boolean) => void; onDone: () => void }) {
  return <TrackerImport {...BCP} picker={picker} onBusy={onBusy} onDone={onDone} />
}
