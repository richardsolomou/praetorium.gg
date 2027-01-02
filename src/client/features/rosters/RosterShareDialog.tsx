import { posthog } from 'posthog-js'
import { Check, Copy, Dices, FileText, HandHelping, LoaderCircle, Printer, QrCode, Share2, type LucideIcon } from 'lucide-react'
import { type ReactNode, useEffect } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../../components/Dialog'
import { Problem } from '../../components/Problem'
import { ROSTER_VISIBILITIES, type RosterVisibility } from '../../../core/savedRoster'
import { useNativeShare } from '../../nativeBridge'
import { shareButtonLabel } from '../../useShareLink'
import type { RosterExportFormat } from './RosterExportDialog'
import { VISIBILITY_ICON, VISIBILITY_NAME, visibilityReach } from './visibility'

export type RosterShareChoices = {
  title: string
  visibility: RosterVisibility
  patrol?: boolean
  /** Absent when this reader cannot change who opens the list, such as on someone else's roster. */
  onVisibility?: (visibility: RosterVisibility) => void
  /** The level being saved, which shows as pending until it lands. */
  choosing?: RosterVisibility | null
  visibilityNote?: string
  visibilityError?: unknown
  /** Null where the list has no link to hand out, such as a draft or an army fielded in a battle. */
  link: string | null
  onCopy: () => void
  copied: 'copied' | 'shared' | null
  copying: boolean
  copyProblem?: ReactNode
  onExport: (format: RosterExportFormat) => void
  exporting?: boolean
  onExchange: () => void
  exchanging?: boolean
  onPrint: () => void
  printDisabled?: boolean
  /** Absent where the list is not this reader's to lend, or its own menu offers it. */
  onLend?: () => void
}

/** Visibility applies the moment it is picked, so the link below always says what it will do. */
export function RosterShareDialog({ open, onClose, ...share }: RosterShareChoices & { open: boolean; onClose: () => void }) {
  const nativeShare = useNativeShare()
  useEffect(() => {
    if (open) posthog.capture('roster_share_opened')
  }, [open])
  const isPrivate = share.visibility === 'private'
  const pending = Boolean(share.choosing)
  const CurrentIcon = VISIBILITY_ICON[share.visibility]
  // The export and exchange dialogs take over from here rather than stacking on top of this one.
  const handOff = (action: () => void) => () => {
    onClose()
    action()
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? null : onClose())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Share2 aria-hidden className="size-4 shrink-0 text-parchment" /> Share {share.title}
          </DialogTitle>
          <DialogDescription>
            {share.onVisibility
              ? 'Choose who can open it, then send the link or take a copy with you.'
              : 'Send the link or take a copy with you.'}
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="gap-5">
          <fieldset className="grid gap-2">
            <legend className="eyebrow mb-2">Who can open it</legend>
            {share.onVisibility ? (
              <div className="grid gap-2 sm:grid-cols-3">
                {ROSTER_VISIBILITIES.map((visibility) => {
                  const Icon = VISIBILITY_ICON[visibility]
                  return (
                    <label
                      key={visibility}
                      className="group grid cursor-pointer content-start gap-1.5 rounded-lg border border-edge p-3 transition-colors duration-150 hover:bg-raised has-checked:border-parchment/70 has-checked:bg-parchment/5 has-disabled:cursor-wait has-focus-visible:outline-2 has-focus-visible:outline-info"
                    >
                      <input
                        type="radio"
                        name="roster-visibility"
                        value={visibility}
                        className="sr-only"
                        checked={share.visibility === visibility}
                        disabled={pending}
                        onChange={() => share.onVisibility!(visibility)}
                      />
                      <span className="flex items-center gap-2 text-sm font-semibold text-bone">
                        {share.choosing === visibility ? (
                          <LoaderCircle aria-hidden className="size-4 animate-spin text-parchment" />
                        ) : (
                          <Icon aria-hidden className="size-4 text-faint group-has-checked:text-parchment" />
                        )}
                        {VISIBILITY_NAME[visibility]}
                        <Check aria-hidden className="ml-auto size-4 text-parchment opacity-0 group-has-checked:opacity-100" />
                      </span>
                      <span className="text-xs leading-snug text-dim">{visibilityReach(visibility, share.patrol === true)}</span>
                    </label>
                  )
                })}
              </div>
            ) : (
              <p className="flex items-center gap-2 text-sm text-bone">
                <CurrentIcon aria-hidden className="size-4 shrink-0 text-parchment" />
                <span>
                  <span className="font-semibold">{VISIBILITY_NAME[share.visibility]}</span>
                  <span className="text-dim"> · {visibilityReach(share.visibility, share.patrol === true)}</span>
                </span>
              </p>
            )}
            {share.visibilityNote ? <p className="text-xs text-dim">{share.visibilityNote}</p> : null}
            {share.visibilityError ? <Problem error={share.visibilityError} /> : null}
          </fieldset>

          {share.link !== null && (share.onVisibility || !isPrivate) ? (
            <section aria-labelledby="share-link" className="grid gap-2">
              <h3 id="share-link" className="eyebrow">
                Link
              </h3>
              {/* The link gets the full width; the button labels run long enough to squeeze it to nothing beside them. */}
              <div className="grid gap-2">
                <input
                  readOnly
                  aria-label="Roster link"
                  value={share.link}
                  onFocus={(event) => event.currentTarget.select()}
                  className="h-9 min-w-0 truncate rounded-lg border border-input bg-input/30 px-3 font-mono text-xs text-dim data-[private]:text-faint"
                  data-private={isPrivate || undefined}
                />
                <Button className="h-9 sm:justify-self-start" disabled={!share.link || share.copying || pending} onClick={share.onCopy}>
                  {share.copied ? <Check /> : <Copy />}
                  {isPrivate
                    ? nativeShare
                      ? 'Make unlisted and share'
                      : 'Make unlisted and copy'
                    : shareButtonLabel(share.copied, nativeShare, 'link')}
                </Button>
              </div>
              <p className="text-xs text-dim">
                {isPrivate
                  ? 'Nobody else can open this link while the roster is private. Copying it makes the roster unlisted.'
                  : 'Anyone with this link can read the roster, but only its owner can change it.'}
              </p>
              {share.copyProblem ? <Problem>{share.copyProblem}</Problem> : null}
            </section>
          ) : null}

          <section aria-labelledby="share-copy" className="grid gap-2">
            <h3 id="share-copy" className="eyebrow">
              Take a copy
            </h3>
            <div className="phone-bleed divide-y divide-edge border-y border-edge">
              <CopyTile
                icon={FileText}
                label="Export as text"
                detail="To paste anywhere"
                disabled={share.exporting}
                onClick={handOff(() => share.onExport('readable'))}
              />
              {/* A Combat Patrol has no Tabletop Simulator file. */}
              {share.patrol ? null : (
                <CopyTile
                  icon={Dices}
                  label="Export to Tabletop Simulator"
                  detail="A code for the Yellowscribe mod"
                  disabled={share.exporting}
                  onClick={handOff(() => share.onExport('ros'))}
                />
              )}
              <CopyTile
                icon={QrCode}
                label="Exchange code"
                detail="A code or QR another player imports"
                disabled={share.exchanging}
                onClick={handOff(share.onExchange)}
              />
              <CopyTile
                icon={Printer}
                label="Print"
                detail="A battle reference pack"
                disabled={share.printDisabled}
                onClick={handOff(() => {
                  posthog.capture('roster_print_started')
                  share.onPrint()
                })}
              />
            </div>
          </section>

          {share.onLend ? (
            <section aria-labelledby="share-lend" className="grid gap-2">
              <h3 id="share-lend" className="eyebrow">
                Lend
              </h3>
              <div className="phone-bleed border-y border-edge">
                <CopyTile
                  icon={HandHelping}
                  label="Lend to a friend"
                  detail="They can field it in their battles, but not change it"
                  onClick={handOff(share.onLend)}
                />
              </div>
            </section>
          ) : null}
        </DialogBody>
      </DialogContent>
    </Dialog>
  )
}

function CopyTile({
  icon: Icon,
  label,
  detail,
  disabled,
  onClick,
}: {
  icon: LucideIcon
  label: string
  detail: string
  disabled?: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="group flex w-full items-center gap-3 bleed-px-1 py-2.5 text-left transition-colors duration-150 hover:bg-raised disabled:opacity-60"
    >
      <Icon aria-hidden className="size-4 shrink-0 text-faint transition-colors group-hover:text-info" />
      <span className="grid min-w-0 gap-0.5">
        <span className="text-sm font-semibold text-bone">{label}</span>
        <span className="text-xs leading-snug text-dim">{detail}</span>
      </span>
    </button>
  )
}
