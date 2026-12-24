import { usePostHog } from '@posthog/react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useLocation, useNavigate } from '@tanstack/react-router'
import { Check, ChevronRight, X } from 'lucide-react'
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent } from '@/components/ui/popover'
import { EMPTY_ONBOARDING_PROGRESS, isTourTask, type OnboardingProgressOperation, type OnboardingTaskId } from '../../../core/onboarding'
import { updateOnboardingProgress } from '../../functions'
import { meQuery, onboardingQuery } from '../../queries'
import { writeSessionValue } from '../../storedValue'
import { compactChrome, useCompactChrome } from '../shell/useCompactChrome'
import {
  FIRST_ONBOARDING_STEP,
  ONBOARDING_ADVANCE_EVENT,
  ONBOARDING_EVENT,
  ONBOARDING_FOCUS_EVENT,
  ONBOARDING_UI,
  focusAfterOnboardingNavigation,
  nextOnboardingFocus,
  onboardingFocusStorageKey,
  onboardingHrefFor,
  onboardingPage,
  onboardingPromptAtTop,
  onboardingPromptRoom,
  onboardingStepEntry,
  onboardingStepPastAbsentTarget,
  storedOnboardingFocus,
  type OnboardingAdvanceEvent,
  type OnboardingFocus,
  type OnboardingPlacement,
  type OnboardingStepId,
} from './onboarding'
import { Problem } from '../../components/Problem'

/** How long a step waits for its control to appear before the guide offers the page instead. */
const TARGET_WAIT = 1_500
/** Where the phone card sits, in rem from the top or foot of the window, matching its classes below. */
const CARD_INSET = { top: 4, bottom: 5, setupTop: 7.5, setupBottom: 9 }
const POPOVER_GAP = 10

const PLACEMENTS = {
  top: { side: 'top', align: 'center' },
  bottom: { side: 'bottom', align: 'center' },
  'bottom-end': { side: 'bottom', align: 'end' },
  left: { side: 'left', align: 'center' },
  right: { side: 'right', align: 'center' },
} as const satisfies Record<OnboardingPlacement, { side: 'top' | 'bottom' | 'left' | 'right'; align: 'start' | 'center' | 'end' }>

export function OnboardingGuide() {
  const { data: me } = useQuery(meQuery())
  return <AccountOnboardingGuide key={me?.id ?? 'visitor'} userId={me?.id} />
}

function AccountOnboardingGuide({ userId }: { userId?: string }) {
  // The address with its search, since the rosters page holds the discovery views under one path.
  const href = useLocation({ select: (location) => location.href })
  const navigate = useNavigate()
  const posthog = usePostHog()
  const queryClient = useQueryClient()
  const { data: progress } = useQuery({ ...onboardingQuery(), enabled: Boolean(userId) })
  const data = userId ? progress : EMPTY_ONBOARDING_PROGRESS
  const mutation = useMutation({
    mutationFn: (operation: OnboardingProgressOperation) => updateOnboardingProgress({ data: operation }),
    onSuccess: (saved) => queryClient.setQueryData(onboardingQuery().queryKey, saved),
  })
  const storageKey = onboardingFocusStorageKey(userId ?? 'visitor')
  const [focus, setFocus] = useState<OnboardingFocus | undefined>(() => storedOnboardingFocus(userId ?? 'visitor'))
  const currentFocus = useRef(focus)
  // Kept with its step, so a step that has just moved on never points at the last step's control.
  const [trackedTarget, setTrackedTarget] = useState<{ step: OnboardingStepId; element: HTMLElement | undefined }>()
  // Whether the prompt sits above its control: the phone card at the top of the screen, the popover on its control's top side.
  const [atTop, setAtTop] = useState(false)
  const promptBox = useRef<HTMLElement | null>(null)
  // The control whose prompt has been placed: only that first placement may scroll it, so a player scrolling on is never pulled back.
  const roomMade = useRef<HTMLElement>(undefined)
  const [covered, setCovered] = useState(false)
  // The focus whose control never arrived, rather than a flag, so a step that has moved on, or come back, starts unlost.
  const [lost, setLost] = useState<OnboardingFocus>()
  const compact = useCompactChrome()
  const page = onboardingPage(href)
  const focusedStep = focus ? ONBOARDING_UI[focus.step] : undefined

  // The ref answers event handlers that run before the next render; storage follows each committed step.
  const rememberFocus = useCallback((next: OnboardingFocus | undefined) => {
    currentFocus.current = next
    setFocus(next)
  }, [])
  useEffect(() => {
    currentFocus.current = focus
    writeSessionValue(storageKey, focus ? JSON.stringify(focus) : null)
  }, [focus, storageKey])
  const arrived = focusAfterOnboardingNavigation(focus, page)
  if (arrived !== focus) setFocus(arrived)
  const target = focusedStep && trackedTarget?.step === focus?.step ? trackedTarget?.element : undefined

  const showStep = async (next: OnboardingFocus) => {
    rememberFocus(next)
    const address = onboardingHrefFor(next.step, onboardingPage(href))
    const targetExists = document.querySelector(`[data-onboarding="${ONBOARDING_UI[next.step].target}"]`)
    if (address && !targetExists) await navigate({ href: address })
  }

  useEffect(() => {
    window.dispatchEvent(new CustomEvent<OnboardingFocus | undefined>(ONBOARDING_FOCUS_EVENT, { detail: focus }))
  }, [focus])

  useEffect(() => {
    target?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [target])

  useEffect(() => {
    const advance = (event: Event) => {
      const next = nextOnboardingFocus(currentFocus.current, (event as CustomEvent<OnboardingAdvanceEvent>).detail)
      if (next !== currentFocus.current) rememberFocus(next)
    }
    window.addEventListener(ONBOARDING_ADVANCE_EVENT, advance)
    return () => window.removeEventListener(ONBOARDING_ADVANCE_EVENT, advance)
  }, [rememberFocus])

  // A step its page shares is shown where the player is, so a guide in a dialog opened from another page stays in it.
  const moveOn = (from: OnboardingStepId, next: OnboardingFocus) => {
    if (ONBOARDING_UI[next.step].page === ONBOARDING_UI[from].page) rememberFocus(next)
    else void showStep(next)
  }

  const targetLost = useEffectEvent((waiting: OnboardingFocus) => {
    setLost(waiting)
    const next = focus === waiting && onboardingStepPastAbsentTarget(waiting.step)
    if (next) moveOn(waiting.step, { task: waiting.task, step: next })
  })

  const placePrompt = useEffectEvent((step: OnboardingStepId, element: HTMLElement | undefined) => {
    const card = compactChrome()
    const side = ONBOARDING_UI[step].placement
    const box = element?.getBoundingClientRect()
    const above = card ? onboardingPromptAtTop(box?.bottom, window.innerHeight) : side === 'top'
    const height = promptBox.current?.getBoundingClientRect().height
    // A popover beside its control has the width to clear it; one above or below is kept on screen and off the control.
    if (!element || !box || !height || (!card && side !== 'top' && side !== 'bottom' && side !== 'bottom-end')) {
      setAtTop(above)
      return
    }
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize)
    const setup = step.startsWith('battle-setup-')
    const inset = card
      ? { top: (setup ? CARD_INSET.setupTop : CARD_INSET.top) * rem, bottom: (setup ? CARD_INSET.setupBottom : CARD_INSET.bottom) * rem }
      : { top: CARD_INSET.top * rem, bottom: rem }
    const scroller = scrollingParent(element)
    const first = roomMade.current !== element
    roomMade.current = element
    const room = onboardingPromptRoom({
      target: box,
      height,
      screen: { top: inset.top, bottom: window.innerHeight - inset.bottom },
      gap: card ? rem / 2 : POPOVER_GAP,
      attached: !card,
      above,
      // Later updates, such as a list growing as the player scrolls it, move the prompt but never the page.
      slack:
        scroller && first
          ? { up: scroller.scrollTop, down: scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop }
          : { up: 0, down: 0 },
    })
    setAtTop(room.above)
    if (room.scroll && scroller) scroller.scrollBy({ top: room.scroll })
  })

  useEffect(() => {
    if (!focus || !focusedStep) return
    const waiting = focus
    const step = focus.step
    const selector = `[data-onboarding="${focusedStep.target}"]`
    let frame = 0
    let waited = 0
    const refresh = () => {
      frame = 0
      const element = [...document.querySelectorAll<HTMLElement>(selector)].find(
        (match) => match.getClientRects().length > 0 && !match.closest('[inert]'),
      )
      setTrackedTarget((current) => (current?.step === step && current.element === element ? current : { step, element }))
      setCovered([...document.querySelectorAll('[data-slot="dialog-content"]')].some((dialog) => !dialog.contains(element ?? null)))
      placePrompt(step, element)
      if (element) {
        // A control that goes away while the page settles is waited for again rather than given up on.
        clearTimeout(waited)
        waited = 0
        setLost(undefined)
      } else waited ||= window.setTimeout(() => targetLost(waiting), TARGET_WAIT)
    }
    // One answer a frame: the roster builder rewrites this subtree constantly while it saves.
    const schedule = () => {
      frame ||= requestAnimationFrame(refresh)
    }
    schedule()
    const observer = new MutationObserver(schedule)
    observer.observe(document.body, { childList: true, subtree: true })
    // A control can still be moving when it arrives, such as the import review's dialog settling from a full screen into a
    // fitted box, so the prompt is placed again where it comes to rest.
    document.addEventListener('animationend', schedule, true)
    document.addEventListener('transitionend', schedule, true)
    return () => {
      observer.disconnect()
      document.removeEventListener('animationend', schedule, true)
      document.removeEventListener('transitionend', schedule, true)
      cancelAnimationFrame(frame)
      clearTimeout(waited)
    }
  }, [focus, focusedStep])

  /*
   * A prompt either points at the control it describes or, where it cannot, sits
   * where the panel sits. Compact screens are the second case: a pane fills them,
   * so a popup beside it has nowhere to go, and `lost` is the control never arriving.
   * Either waits while a dialog hides its control, or it would point at nothing and cover the dialog.
   */
  const placed = target ? (covered ? undefined : compact ? 'card' : 'anchor') : lost && lost === focus ? 'lost' : undefined
  const prompted = focusedStep ? placed : undefined
  const anchored = prompted === 'anchor' ? target : undefined

  useEffect(() => {
    if (!target || !prompted || prompted === 'lost') return
    target.setAttribute('data-onboarding-active', 'true')
    return () => target.removeAttribute('data-onboarding-active')
  }, [prompted, target])

  useEffect(() => {
    if (!prompted || !focus) return
    posthog.capture('onboarding_task_viewed', { task: focus.task, step: focus.step })
  }, [focus, posthog, prompted])

  const dismiss = useCallback(() => {
    if (focus) posthog.capture('onboarding_task_paused', { task: focus.task, step: focus.step })
    rememberFocus(undefined)
  }, [focus, posthog, rememberFocus])

  useEffect(() => {
    if (!prompted) return
    const escape = (event: KeyboardEvent) => event.key === 'Escape' && dismiss()
    document.addEventListener('keydown', escape)
    return () => document.removeEventListener('keydown', escape)
  }, [dismiss, prompted])

  const launch = async (task: OnboardingTaskId, step?: OnboardingStepId) => {
    posthog.capture('onboarding_task_started', { task, signed_in: Boolean(userId) })
    // Imported here: reading a guest draft loads the retired rules table, which the shell leaves out of every page's first bundle.
    const guest =
      !userId && task === 'roster' && (!step || step === 'roster-start') ? (await import('../rosters/guestDraft')).peekGuestDraft() : null
    if (guest) {
      rememberFocus({ task, step: guest.draft.picks.length ? 'roster-list' : 'roster-picker' })
      await navigate({ to: '/rosters/$id', params: { id: guest.id } })
      return
    }
    // A tour the player left half-finished resumes where it stopped.
    const start = step ? { task, step } : focus?.task === task ? focus : { task, step: FIRST_ONBOARDING_STEP[task] }
    // A ? starts its tour where it sits, so an optional step it leaves out is skipped there rather than sent to its page,
    // such as Start a league, which only an organizer sees.
    if (ONBOARDING_UI[start.step].optional) rememberFocus(start)
    else await showStep(start)
  }

  const openGuide = useEffectEvent((event: Event) => {
    const requested = (event as CustomEvent<OnboardingFocus>).detail
    void launch(requested.task, requested.step)
  })
  useEffect(() => {
    const show = (event: Event) => openGuide(event)
    window.addEventListener(ONBOARDING_EVENT, show)
    return () => window.removeEventListener(ONBOARDING_EVENT, show)
  }, [])

  const finish = () => {
    if (!focus) return
    const completed = () => {
      posthog.capture('onboarding_walkthrough_finished', { task: focus.task, signed_in: Boolean(userId) })
      if (currentFocus.current === focus) rememberFocus(undefined)
    }
    if (!userId || !isTourTask(focus.task)) return completed()
    mutation.mutate(
      { operation: 'complete', task: focus.task },
      {
        onSuccess: completed,
      },
    )
  }

  if (!data) return null

  const next = focusedStep?.next
  const prompt =
    focus && focusedStep ? (
      <GuidePrompt
        step={focusedStep}
        stranded={prompted === 'lost'}
        onDismiss={dismiss}
        onFinish={focusedStep.final ? finish : undefined}
        saving={mutation.isPending}
        problem={mutation.isError ? 'Could not save your progress. Try again.' : undefined}
        onAdvance={
          next && focusedStep.nextLabel
            ? { label: focusedStep.nextLabel, run: () => moveOn(focus.step, { task: focusedStep.task, step: next }) }
            : undefined
        }
        onOpenPage={() => void showStep({ task: focusedStep.task, step: onboardingStepEntry(focus.step) })}
      />
    ) : null
  const placement = focusedStep ? PLACEMENTS[focusedStep.placement] : PLACEMENTS.bottom
  const side = placement.side === 'top' || placement.side === 'bottom' ? (atTop ? 'top' : 'bottom') : placement.side
  const setupPrompt = focus?.step.startsWith('battle-setup-')

  return (
    <>
      {anchored ? (
        <Popover open modal={false}>
          <PopoverContent
            ref={(element) => {
              promptBox.current = element
              // The portal is a child of `body`, where a compact roster pane makes every sibling inert.
              element?.closest('body > *')?.setAttribute('data-inert-exempt', '')
            }}
            anchor={anchored}
            side={side}
            align={placement.align}
            sideOffset={POPOVER_GAP}
            initialFocus={false}
            finalFocus={false}
            className="w-[min(20rem,calc(100vw-2rem))] gap-0 border-2 border-info/50 bg-panel p-3 text-bone shadow-xl"
          >
            {prompt}
          </PopoverContent>
        </Popover>
      ) : null}
      {/* On `body` and above a dialog: a phone reads setup inside one, and a compact pane makes every sibling inert. */}
      {prompted === 'card' || prompted === 'lost'
        ? createPortal(
            <div
              ref={(element) => {
                promptBox.current = element
              }}
              data-inert-exempt
              className={`fixed inset-x-4 z-[60] mx-auto w-[min(20rem,calc(100vw-2rem))] border-2 border-info/50 bg-panel p-3 text-bone shadow-xl min-[860px]:inset-x-auto min-[860px]:top-auto min-[860px]:right-4 ${
                // Battle setup pins its section index under the header and its Start bar at the foot.
                setupPrompt ? 'min-[860px]:bottom-[5.5rem]' : 'min-[860px]:bottom-4'
              } ${
                atTop
                  ? setupPrompt
                    ? 'top-[calc(7.5rem+var(--dialog-inset-top))]'
                    : 'top-[calc(4rem+var(--dialog-inset-top))]'
                  : setupPrompt
                    ? 'bottom-[calc(9rem+env(safe-area-inset-bottom))]'
                    : 'bottom-[calc(5rem+env(safe-area-inset-bottom))]'
              }`}
            >
              {prompt}
            </div>,
            document.body,
          )
        : null}
    </>
  )
}

/** The nearest box that scrolls the element, else the window, or null on a layer fixed to the screen, such as a dialog. */
function scrollingParent(element: HTMLElement) {
  for (let node: HTMLElement | null = element; node; node = node.parentElement) {
    const { overflowY, position } = getComputedStyle(node)
    if (node !== element && /auto|scroll/.test(overflowY) && node.scrollHeight > node.clientHeight) return node
    if (position === 'fixed') return null
  }
  return document.scrollingElement
}

function GuidePrompt({
  step,
  stranded,
  onAdvance,
  onDismiss,
  onFinish,
  onOpenPage,
  saving,
  problem,
}: {
  step: (typeof ONBOARDING_UI)[OnboardingStepId]
  stranded: boolean
  onAdvance?: { label: string; run: () => void }
  onDismiss: () => void
  onFinish?: () => void
  onOpenPage: () => void
  saving: boolean
  problem?: string
}) {
  return (
    <section role="note" aria-live="polite" aria-label="Getting started">
      <div className="flex items-start justify-between gap-3">
        <p className="eyebrow text-info">Getting started</p>
        <Button variant="ghost" size="icon-sm" className="-mt-2 -mr-2" aria-label="Close onboarding prompt" onClick={onDismiss}>
          <X />
        </Button>
      </div>
      <h2 className="font-semibold">{step.title}</h2>
      <p className="mt-1 text-xs leading-snug text-dim">{step.description}</p>
      {stranded ? (
        <Button size="sm" className="mt-3 w-full" onClick={onOpenPage}>
          Take me there <ChevronRight />
        </Button>
      ) : onAdvance ? (
        <Button size="sm" className="mt-3 w-full" onClick={onAdvance.run}>
          {onAdvance.label} <ChevronRight />
        </Button>
      ) : onFinish ? (
        <Button size="sm" className="mt-3 w-full" onClick={onFinish} disabled={saving}>
          <Check /> Finish tour
        </Button>
      ) : null}
      {problem && <Problem className="mt-2 text-xs">{problem}</Problem>}
    </section>
  )
}
