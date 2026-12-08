import { X } from 'lucide-react'
import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { posthog } from 'posthog-js'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { SectionHeading } from '../../components/SectionHeading'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { APP_STORE, CHATGPT_DIRECTORY, CLAUDE_DIRECTORY, GOOGLE_PLAY } from '../../projectLinks'
import { useStoredValue, writeStoredValue } from '../../storedValue'
import { DISMISSED_KEY } from './appsBand'
import appStoreBadge from './app-store-badge.svg?no-inline'
import chatgptLogo from './chatgpt-logo.svg?no-inline'
import claudeLogo from './claude-logo.svg?no-inline'
import googlePlayBadge from './google-play-badge.png?no-inline'

const useDismissed = () => useStoredValue(DISMISSED_KEY) === 'true'

/*
 * The stores' own badges, unaltered: Apple's from its marketing tools, Google's with only its transparent margin
 * trimmed. Apple asks for its badge first, at least 40px tall, and Google for one at least as tall; both need a quarter
 * of their height clear around them. An Android phone sees only Google's; an iPhone never sees them at all, because
 * Safari's own App Store banner already offers the app there.
 */
function StoreBadges({ className, tiled = false }: { className?: string; tiled?: boolean }) {
  // Tiled, the badges fall into the caller's grid, under its heading, rather than wrapping in a row of their own.
  return (
    <div data-store-link data-app-band className={tiled ? 'contents' : cn('grid gap-1.5', className)}>
      {tiled ? null : (
        <p className="text-xs leading-none text-faint">Take it to the table</p>
      )}
      <div className={tiled ? 'contents' : 'flex flex-wrap items-center gap-3'}>
        <span data-store-apple className="contents">
          <AppStoreBadge />
        </span>
        <GooglePlayBadge />
      </div>
    </div>
  )
}

export function AppStoreBadge() {
  return (
    <a
      href={APP_STORE}
      rel="noreferrer noopener"
      target="_blank"
      className="block w-fit"
      onClick={() => posthog.capture('app_link_opened', { destination: 'app-store' })}
    >
      <img src={appStoreBadge} alt="Download on the App Store" width={120} height={40} className="h-10 w-auto" />
    </a>
  )
}

export function GooglePlayBadge() {
  return (
    <a
      href={GOOGLE_PLAY}
      rel="noreferrer noopener"
      target="_blank"
      className="block w-fit"
      onClick={() => posthog.capture('app_link_opened', { destination: 'google-play' })}
    >
      <img src={googlePlayBadge} alt="Get it on Google Play" width={134} height={40} className="h-10 w-auto" />
    </a>
  )
}

export const ASSISTANTS = {
  chatgpt: { href: CHATGPT_DIRECTORY, verb: 'Use in', name: 'ChatGPT', logo: chatgptLogo, destination: 'chatgpt' },
  claude: { href: CLAUDE_DIRECTORY, verb: 'Add to', name: 'Claude', logo: claudeLogo, destination: 'claude' },
}

/** Shaped like the store badges: neither OpenAI nor Anthropic publishes a badge of its own. */
export function AssistantButton({
  assistant: { href, verb, name, logo, destination },
  className,
}: {
  assistant: (typeof ASSISTANTS)[keyof typeof ASSISTANTS]
  className?: string
}) {
  return (
    <a
      href={href}
      aria-label={`${verb} ${name}`}
      rel="noreferrer noopener"
      target="_blank"
      onClick={() => posthog.capture('app_link_opened', { destination })}
      className={cn(
        'inline-flex h-10 items-center gap-2 rounded-[7px] border border-runner bg-panel pr-3 pl-2 transition-colors hover:border-runner-hi',
        className,
      )}
    >
      <img src={logo} alt="" width={24} height={24} className="size-6" />
      <span className="grid leading-none">
        <span className="text-2xs text-dim">{verb}</span> <span className="font-display text-base leading-tight font-semibold">{name}</span>
      </span>
    </a>
  )
}

function AssistantButtons({ tiled = false }: { tiled?: boolean }) {
  return (
    <div className={tiled ? 'contents' : 'grid gap-1.5'}>
      {tiled ? null : <p className="text-xs leading-none text-faint">Ask your AI assistant</p>}
      <div className={tiled ? 'contents' : 'flex flex-wrap items-center gap-3'}>
        {Object.values(ASSISTANTS).map((assistant) => (
          <AssistantButton key={assistant.name} assistant={assistant} className={tiled ? 'w-full' : undefined} />
        ))}
      </div>
    </div>
  )
}

/**
 * The app and the assistants as a panel at the head of a player's side column, where it is in view beside their games
 * on a wide screen and straight after them on a phone. It hides the way the band does, store half included.
 */
export function AppCard({ stores }: { stores: boolean }) {
  const dismissed = useDismissed()
  const [confirming, setConfirming] = useState(false)
  if (dismissed) return null
  return (
    <section data-home-apps aria-label="Apps">
      <SectionHeading
        title="Apps"
        action={
          <span className="flex items-center gap-1">
            <Link to="/apps" className="text-sm text-info hover:text-parchment">
              All apps
            </Link>
            <Button size="icon-sm" variant="ghost" aria-label="Hide apps" onClick={() => setConfirming(true)}>
              <X aria-hidden />
            </Button>
          </span>
        }
      />
      {/* Nothing on the page brings the panel back, so hiding it is asked once more. */}
      <ConfirmDialog
        open={confirming}
        title="Hide apps?"
        description="The app and assistant links won't show on Home on this device again."
        cancel="Keep them"
        confirm="Hide apps"
        onClose={() => setConfirming(false)}
        onConfirm={() => writeStoredValue(DISMISSED_KEY, 'true')}
      />
      {/* Two columns as wide as their widest item, centred so the margins match; each button lines up under the badge above it. */}
      <div className="part grid grid-cols-[repeat(2,max-content)] items-center justify-center gap-2.5 p-4">
        {stores ? <StoreBadges tiled /> : null}
        <AssistantButtons tiled />
      </div>
    </section>
  )
}

/**
 * A strip along the bottom edge of a visitor's hero, which stays: a player has `AppCard` instead. The stores are hidden
 * inside the app by `[data-store-link]`; the assistants show everywhere.
 */
export function AppBand() {
  return (
    <div className="relative border-t border-edge">
      <div className="mx-auto flex max-w-6xl min-w-0 flex-wrap gap-x-5 gap-y-3 px-5 py-3 sm:px-6">
        <StoreBadges className="md:border-r md:border-edge md:pr-5" />
        <AssistantButtons />
        <Link to="/apps" className="self-end text-sm leading-10 text-info hover:text-parchment">
          Gemini and more
        </Link>
      </div>
    </div>
  )
}

/** The credit lines for the marks in the band, kept at the page's foot; each store's goes wherever its badge does. */
export function HomeAppCredits({ dismissable, stores = true, className }: { dismissable: boolean; stores?: boolean; className?: string }) {
  const dismissed = useDismissed()
  if (dismissable && dismissed) return null
  return (
    <p
      data-home-apps={dismissable || undefined}
      className={cn('mx-auto max-w-6xl px-5 pt-4 pb-6 text-2xs leading-snug text-faint sm:px-6', className)}
    >
      {stores ? (
        <span data-store-link data-app-band>
          Apple and the Apple logo are trademarks of Apple Inc., registered in the U.S. and other countries. App Store is a service mark of
          Apple Inc. Google Play and the Google Play logo are trademarks of Google LLC.{' '}
        </span>
      ) : null}
      ChatGPT and the OpenAI logo are trademarks of OpenAI. Claude and the Claude logo are trademarks of Anthropic, PBC.
    </p>
  )
}
