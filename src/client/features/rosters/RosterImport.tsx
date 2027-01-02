import { useLocation, useRouter } from '@tanstack/react-router'
import { FileUp } from 'lucide-react'
import { posthog } from 'posthog-js'
import { type Ref, useCallback, useEffect, useImperativeHandle, useState } from 'react'
import { Button } from '@/components/ui/button'
import { lazyDialog } from '../../components/lazyDialog'
import { advanceOnboarding } from '../onboarding/onboarding'
import type { MatchedImport } from './importedSetup'

export const CODE_HASH = 'code='
export const LIST_HASH = 'd='

/**
 * `onImport` keeps the list somewhere other than the account, and `blocked` replaces importing for a visitor who already
 * keeps their one list, a scanned code's import included.
 */
export type RosterImportTarget = { onImport?: (imported: MatchedImport) => void; blocked?: () => void }

type DialogProps = RosterImportTarget & { open: boolean; linked: boolean; asked: number; onOpen: () => void; onClose: () => void }

const { preload, LazyDialog } = lazyDialog<DialogProps>(() => import('./RosterImportDialog').then((module) => module.RosterImportDialog), {
  title: () => 'Import roster',
  loading: 'Loading the importer…',
  failed: 'The importer could not load. Check your connection.',
  shown: ({ open, linked }) => open || linked,
})

export function RosterImport({ onImport, blocked, ref }: RosterImportTarget & { ref?: Ref<{ show: () => void }> }) {
  const router = useRouter()
  useEffect(() => preload(router), [router])
  const [open, setOpen] = useState(false)
  const [asked, setAsked] = useState(0)
  // A scanned QR code or another site's import link opens the page with its list in the fragment, which the dialog reads.
  const hash = useLocation({ select: (location) => location.hash })
  const [closedHash, setClosedHash] = useState<string>()
  const linked = (hash.startsWith(CODE_HASH) || hash.startsWith(LIST_HASH)) && hash !== closedHash
  const onOpen = useCallback(() => setOpen(true), [])
  const onClose = useCallback(() => {
    setOpen(false)
    setClosedHash(hash)
  }, [hash])

  const show = () => {
    if (blocked) return blocked()
    advanceOnboarding('roster-tools', 'tools-import', 'tools-input')
    posthog.capture('roster_import_started', { input: 'text' })
    setAsked((count) => count + 1)
    setOpen(true)
  }
  useImperativeHandle(ref, () => ({ show }))

  return (
    <>
      <Button data-onboarding="roster-import" variant="outline" onClick={show}>
        <FileUp /> Import roster
      </Button>
      <LazyDialog open={open} linked={linked} asked={asked} onOpen={onOpen} onClose={onClose} onImport={onImport} blocked={blocked} />
    </>
  )
}
