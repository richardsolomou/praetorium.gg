import { Link } from '@tanstack/react-router'
import { posthog } from 'posthog-js'
import { cn } from '@/lib/utils'
import { SectionHeading } from '../../components/SectionHeading'
import { APP_STORE, CHATGPT_DIRECTORY, CLAUDE_DIRECTORY, GOOGLE_PLAY } from '../../projectLinks'
import appStoreBadge from './app-store-badge.svg?no-inline'
import chatgptLogo from './chatgpt-logo.svg?no-inline'
import claudeLogo from './claude-logo.svg?no-inline'
import googlePlayBadge from './google-play-badge.png?no-inline'

/*
 * The stores' own badges, unaltered: Apple asks for its badge first and at least 40px tall, Google for one at least as tall,
 * and both for a quarter of their height clear around them; an iPhone sees neither, as Safari's own App Store banner offers
 * the app.
 */
function StoreBadges({ className, tiled = false }: { className?: string; tiled?: boolean }) {
  // Tiled, the badges fall into the caller's grid, under its heading, rather than wrapping in a row of their own.
  return (
    <div data-store-link data-app-band className={tiled ? 'contents' : cn('grid gap-1.5', className)}>
      {tiled ? null : <p className="text-xs leading-none text-faint">Take it to the table</p>}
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

/** Shaped and coloured like the store badges, black with a grey rim: neither OpenAI nor Anthropic publishes a badge of its own. */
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
        'inline-flex h-10 items-center gap-2 rounded-[7px] border border-runner-hi bg-black pr-3 pl-2 text-white transition-colors hover:border-bone',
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

export function AppCard() {
  return (
    <section data-home-apps aria-label="Apps">
      <SectionHeading title="Apps" />
      {/* Two columns as wide as their widest item; each button lines up under the badge above it. */}
      <div className="grid grid-cols-[repeat(2,max-content)] items-center gap-2">
        <StoreBadges tiled />
        <AssistantButtons tiled />
      </div>
    </section>
  )
}

/** The stores are hidden inside the app by `[data-store-link]`; the assistants show everywhere. */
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

/** Each store's credit goes wherever its badge does. */
export function HomeAppCredits({ className }: { className?: string }) {
  return (
    <p className={cn('mx-auto max-w-6xl px-5 pt-4 pb-6 text-2xs leading-snug text-faint sm:px-6', className)}>
      <span data-store-link data-app-band>
        Apple and the Apple logo are trademarks of Apple Inc., registered in the U.S. and other countries. App Store is a service mark of
        Apple Inc. Google Play and the Google Play logo are trademarks of Google LLC.{' '}
      </span>
      ChatGPT and the OpenAI logo are trademarks of OpenAI. Claude and the Claude logo are trademarks of Anthropic, PBC.
    </p>
  )
}
