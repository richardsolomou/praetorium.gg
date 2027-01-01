import { LogOut } from 'lucide-react'
import { useAuthAction } from '../../useAuthAction'
import { posthog } from 'posthog-js'
import { Button } from '@/components/ui/button'
import { authClient } from '../../authClient'
import { Problem } from '../../components/Problem'

export function ImpersonationBanner({ name, email }: { name: string; email: string }) {
  const { busy, error, run } = useAuthAction({ failureMessage: () => 'Could not exit impersonation.' })
  return (
    <aside
      data-viewing-as
      data-print-hide
      // An open unit in the roster builder makes the page around it inert, and Exit must still work there.
      data-inert-exempt
      // Part of the page rather than floating over it, since every corner holds something on some screen. It stays above a kept
      // copy of a screen (z-45) and under dialogs.
      className="ph-no-capture sticky top-0 z-[46] flex h-(--viewing-as-strip) shrink-0 border-b border-discarded bg-panel"
    >
      <div
        className="w-3 shrink-0 bg-[repeating-linear-gradient(45deg,var(--color-discarded)_0_10px,var(--color-void)_10px_20px)]"
        aria-hidden
      />
      <div className="flex min-w-0 flex-1 items-center gap-3 px-3">
        {error ? (
          <Problem className="min-w-0 flex-1 text-xs">{error}</Problem>
        ) : (
          <div className="flex min-w-0 flex-1 items-baseline gap-3">
            <p className="truncate text-sm font-semibold text-bone">Viewing as {name}</p>
            <p className="hidden min-w-0 truncate text-xs text-dim sm:block">{email}</p>
          </div>
        )}
        <Button
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={async () => {
            const result = await run(() => authClient.admin.stopImpersonating())
            if (result.error) return
            posthog.capture('admin_impersonation_stopped')
            window.location.assign('/admin')
          }}
        >
          <LogOut /> {busy ? 'Exiting…' : 'Exit'}
        </Button>
      </div>
    </aside>
  )
}
