import { forgetDeviceFilterPreferences } from '../../components/filterPreferences'
import { hasLocalChanges, stopLocalRuntime } from '../../offline/localRuntime'
import { clearLocalState } from '../../offline/localStorage'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useLocation, useNavigate } from '@tanstack/react-router'
import { GraduationCap, CircleUserRound, LogIn, LogOut, ShieldCheck, Sparkles, UserRoundPen } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { posthog } from 'posthog-js'
import { authClient } from '../../authClient'
import { clearSavedApp } from '../../offline/appStorage'
import { reconcileAppAccount } from '../../offline/appSnapshot'
import { setNativeAccountMenuOpen } from '../../nativeBridge'
import { forgetThisDevice } from '../../pushNotifications'
import { forgetThisBrowser } from '../../webPush'
import { clearWatchBattle } from '../battle/watchFollowing'
import { meQuery } from '../../queries'
import { PlayerAvatar } from '../../components/PlayerAvatar'
import { errorMessage } from '../../queryClient'
import { OPEN_SYNC_EVENT } from '../../offline/SyncStatus'
import { useUnseenStory } from './seenStories'
import { RAIL_BUTTON_CLASS, RailLabel, RailTooltip } from './RailRow'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  MenuSection,
} from '../../components/Menu'
import { nameColour } from '../../playerName'

function useAccountControls() {
  const { data: me } = useQuery(meQuery())
  const queryClient = useQueryClient()
  const navigate = useNavigate()

  const signOut = () => {
    void (async () => {
      // Storage that cannot be read must not keep a player signed in, so what it holds is left under this account rather than
      // cleared.
      const unsynced = await hasLocalChanges().catch((error: unknown) => {
        posthog.captureException(error, { operation: 'sign_out_read_local_work' })
        return null
      })
      if (unsynced) {
        window.dispatchEvent(new CustomEvent(OPEN_SYNC_EVENT, { detail: 'sign-out' }))
        return
      }
      const owner = me?.id
      // Forgotten while the session still exists, since the server only lets an account remove its own device.
      await Promise.all([forgetThisDevice(), forgetThisBrowser()])
      // Kept alive, so leaving or closing the page right after the press still signs the player out.
      const result = await authClient.signOut({ fetchOptions: { keepalive: true } })
      if (result.error) throw new Error('Sign-out failed. Your saved work is still on this device. Try again.')
      stopLocalRuntime()
      clearWatchBattle()
      if (owner && unsynced === false)
        await clearLocalState(owner).catch((error: unknown) => posthog.captureException(error, { operation: 'sign_out_local_work' }))
      forgetDeviceFilterPreferences()
      reconcileAppAccount(queryClient, null)
      queryClient.setQueryData(meQuery().queryKey, null)
      await clearSavedApp().catch((error: unknown) => posthog.captureException(error, { operation: 'sign_out_saved_data' }))
      await queryClient.invalidateQueries()
      await navigate({ to: '/' })
    })().catch((error: unknown) => {
      posthog.captureException(error, { operation: 'sign_out' })
      window.alert(errorMessage(error, 'Sign-out failed. Try again.'))
    })
  }

  return { me, signOut }
}

function AccountMenuItems() {
  const path = useLocation({ select: (location) => location.pathname })
  const href = useLocation({ select: (location) => location.href })
  const { me, signOut } = useAccountControls()
  const unseenStory = useUnseenStory()
  const help = (
    <MenuSection label="Praetorium">
      <DropdownMenuItem render={<Link to="/docs" />}>
        <GraduationCap /> Docs
      </DropdownMenuItem>
      <DropdownMenuItem render={<Link to="/whats-new" />}>
        <Sparkles />
        <span>What's new</span>
        {unseenStory ? <span className="chip ml-auto border-parchment/30 text-parchment">New</span> : null}
      </DropdownMenuItem>
    </MenuSection>
  )

  return (
    <>
      {me ? (
        <DropdownMenuItem
          render={<Link to="/users/$userId" params={{ userId: me.id }} search={{}} />}
          aria-label="My profile"
          className="gap-2.5 px-2 py-2"
        >
          <PlayerAvatar name={me.name} image={me.image} className="size-9 shrink-0 text-sm" />
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold" style={nameColour(me)}>
              {me.name}
            </span>
            <span className="block text-xs text-dim">View profile</span>
          </span>
        </DropdownMenuItem>
      ) : (
        <DropdownMenuGroup>
          <DropdownMenuLabel className="flex items-center gap-2.5 px-2 py-2 font-normal">
            <CircleUserRound className="size-9 shrink-0 stroke-1 text-dim" aria-hidden />
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-bone">Not signed in</span>
              <span className="block text-xs text-dim">Sign in to keep your lists</span>
            </span>
          </DropdownMenuLabel>
        </DropdownMenuGroup>
      )}
      <DropdownMenuSeparator />
      {me ? (
        <>
          <DropdownMenuGroup>
            <DropdownMenuItem render={<Link to="/profile" />}>
              <UserRoundPen /> Account settings
            </DropdownMenuItem>
            {me.role === 'admin' ? (
              <DropdownMenuItem render={<Link to="/admin" />}>
                <ShieldCheck /> Admin
              </DropdownMenuItem>
            ) : null}
          </DropdownMenuGroup>
          {help}
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={signOut}>
            <LogOut /> Sign out
          </DropdownMenuItem>
        </>
      ) : (
        <>
          <DropdownMenuItem render={<Link to="/sign-in" search={{ next: path === '/sign-in' ? undefined : href }} />}>
            <LogIn /> Sign in
          </DropdownMenuItem>
          {help}
        </>
      )}
    </>
  )
}

export function Account({
  native = false,
  rail,
  className = '',
}: {
  native?: boolean
  /** Draws it as a named row of the desktop rail. */
  rail?: { collapsed: boolean }
  className?: string
}) {
  const { me } = useAccountControls()
  const [nativeOpen, setNativeOpen] = useState(false)
  const label = me ? `Account menu for ${me.name}` : 'Account menu'

  useEffect(() => {
    if (!native) return
    const setOpen = (event: Event) => setNativeOpen(Boolean((event as CustomEvent<{ open?: unknown }>).detail?.open))
    document.addEventListener('praetorium:set-account-menu', setOpen)
    return () => document.removeEventListener('praetorium:set-account-menu', setOpen)
  }, [native])

  return (
    <DropdownMenu
      open={native ? nativeOpen : undefined}
      onOpenChange={
        native
          ? (open) => {
              setNativeOpen(open)
              setNativeAccountMenuOpen(open)
            }
          : undefined
      }
    >
      {rail ? (
        <RailTooltip label={me ? me.name : 'Sign in'} collapsed={rail.collapsed}>
          <DropdownMenuTrigger
            render={<button type="button" aria-label={me ? undefined : 'Sign in, account menu'} className={RAIL_BUTTON_CLASS} />}
          >
            {/* Wider than the other rows' icons, so it hangs over both sides to share their centre line. */}
            {me ? (
              <PlayerAvatar name={me.name} image={me.image} className="-mx-0.75 size-6 text-xs" />
            ) : (
              <CircleUserRound aria-hidden className="size-4.5 shrink-0 text-faint group-hover:text-dim" />
            )}
            <RailLabel title={me && !rail.collapsed ? me.name : undefined}>
              {/* Named by its own words: a label beside the avatar's initial wouldn't match the text on screen. */}
              {me ? (
                <>
                  <span className="sr-only">Account menu for </span>
                  <span style={nameColour(me)}>{me.name}</span>
                </>
              ) : (
                'Sign in'
              )}
            </RailLabel>
          </DropdownMenuTrigger>
        </RailTooltip>
      ) : (
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size={native ? 'icon' : 'icon-sm'}
              className={`${native ? 'size-12' : ''} shrink-0 text-dim hover:bg-raised hover:text-info ${className}`}
              aria-label={label}
            />
          }
        >
          {me ? <PlayerAvatar name={me.name} image={me.image} className="size-7 text-xs" /> : <CircleUserRound className="size-5" />}
        </DropdownMenuTrigger>
      )}
      <DropdownMenuContent side={rail ? 'top' : undefined} align={rail ? 'start' : 'end'} sideOffset={6} className="w-52">
        <AccountMenuItems />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
