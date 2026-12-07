import { useQuery } from '@tanstack/react-query'
import { Camera } from 'lucide-react'
import { useState } from 'react'
import { collectionPhotoPath } from '../../../contracts/collection'
import { MAX_DATASHEET_PHOTOS, photosShowing } from '../../../core/collectionPhotos'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../../components/Dialog'
import { collectionCountsAsQuery, collectionPhotoShowsQuery, collectionPhotosQuery, meQuery } from '../../queries'
import { PhotoDropZone } from './PhotoDropZone'
import { PhotoViewer } from './PhotoViewer'
import { usePhotoSteps } from './PhotoLightbox'
import { countLabel } from '../../text'

const noSheets: readonly { id: string; name: string }[] = []

/**
 * A collection row's photo, opening the player's photos of that datasheet: its first thumbnail or a camera beside the name,
 * or, `large`, the whole first photo in a square beside the row, with a square to add one when there is none. A `large`
 * photo sizes itself by the row's `@container/card`.
 *
 * A row whose models count as other datasheets lists each of them apart, so a photo of a magnetised build is filed as that build.
 * A datasheet the row no longer counts as keeps its section while photos are filed under it, without space to add more.
 */
export function CollectionPhoto({
  entryId,
  name,
  army = noSheets,
  large = false,
}: {
  entryId: string
  name: string
  army?: readonly { id: string; name: string }[]
  large?: boolean
}) {
  const [open, setOpen] = useState(false)
  const { data: photos } = useQuery(collectionPhotosQuery())
  const { data: shows } = useQuery(collectionPhotoShowsQuery())
  const { data: countsAs } = useQuery(collectionCountsAsQuery())
  const own = photos?.[entryId] ?? []
  const links = new Set(countsAs?.[entryId] ?? [])
  const filed = new Set(own.flatMap((photoId) => shows?.[photoId] ?? []))
  const variants = army.filter((sheet) => sheet.id !== entryId && (links.has(sheet.id) || filed.has(sheet.id)))
  const label = own.length ? `Photos of your ${name}` : `Add photos of your ${name}`
  return (
    <>
      {!large ? (
        <button
          type="button"
          className="relative grid size-8 shrink-0 place-items-center overflow-hidden rounded-lg border border-edge bg-sunken text-faint hover:border-info hover:text-info"
          aria-label={label}
          onClick={() => setOpen(true)}
        >
          {own[0] ? (
            <img src={collectionPhotoPath(own[0], 'thumbnail')} alt="" className="size-full object-cover" />
          ) : (
            <Camera className="size-5" />
          )}
          {own.length > 1 ? (
            <span className="readout absolute right-0 bottom-0 bg-sunken/90 px-1 text-xs text-bone">{own.length}</span>
          ) : null}
        </button>
      ) : own[0] ? (
        <button
          type="button"
          className="relative block aspect-square w-20 shrink-0 overflow-hidden rounded-xl border border-edge bg-sunken hover:border-info @[22rem]/card:w-24"
          aria-label={label}
          onClick={() => setOpen(true)}
        >
          {/* The whole photo shows, so a tall model keeps its head and base; a blurred, dimmed copy fills the rest of the
              square instead of bars. */}
          <img
            src={collectionPhotoPath(own[0])}
            alt=""
            loading="lazy"
            className="absolute inset-0 size-full scale-110 object-cover blur-lg brightness-50"
          />
          <img src={collectionPhotoPath(own[0])} alt="" loading="lazy" className="relative size-full object-contain" />
          {own.length > 1 ? (
            <span className="readout absolute right-1 bottom-1 rounded-md bg-void/80 px-1 text-xs text-bone">
              {countLabel(own.length, 'photo')}
            </span>
          ) : null}
        </button>
      ) : (
        // Where the card's details wrap under the photo, a square would stand alone above them, so it is a one-line strip.
        <button
          type="button"
          className="flex aspect-square w-20 shrink-0 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-runner bg-sunken/60 text-xs text-dim hover:border-info hover:text-info @[22rem]/card:w-24 @max-[19.25rem]/card:aspect-auto @max-[19.25rem]/card:min-h-10 @max-[19.25rem]/card:w-full @max-[19.25rem]/card:flex-row @max-[19.25rem]/card:gap-2 @max-[19.25rem]/card:text-sm"
          onClick={() => setOpen(true)}
        >
          {/* The visible words start the button's name, so a player can say what they see to press it. */}
          <Camera className="size-5" aria-hidden />
          <span>
            Add photos<span className="sr-only"> of your {name}</span>
          </span>
        </button>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Your {name}</DialogTitle>
            <DialogDescription>
              Add up to {MAX_DATASHEET_PHOTOS} photos of your own models. Anyone who can see your collection sees them on your profile, on
              this datasheet’s page and in their rosters.
            </DialogDescription>
          </DialogHeader>
          <DialogBody>
            {variants.length ? (
              [{ id: entryId, name }, ...variants].map((sheet) => (
                <section key={sheet.id} aria-label={sheet.name} className="space-y-2">
                  <h3 className="eyebrow">{sheet.name}</h3>
                  <OwnPhotos entryId={sheet.id} name={sheet.name} addable={sheet.id === entryId || links.has(sheet.id)} />
                </section>
              ))
            ) : (
              <OwnPhotos entryId={entryId} name={name} />
            )}
          </DialogBody>
        </DialogContent>
      </Dialog>
    </>
  )
}

/** The player's photos of a datasheet, each opening the viewer that removes it, followed by space to add more. */
export function OwnPhotos({ entryId, name, addable = true }: { entryId: string; name: string; addable?: boolean }) {
  const { data: me } = useQuery(meQuery())
  const { data: photos } = useQuery({ ...collectionPhotosQuery(), enabled: Boolean(me) })
  const { data: shows } = useQuery({ ...collectionPhotoShowsQuery(), enabled: Boolean(me) })
  const own = photosShowing(photos ?? {}, shows ?? {}, entryId)
  const viewing = usePhotoSteps(me ? own.map((photoId) => ({ photoId, owner: { id: me.id, name: me.name } })) : [])
  if (!me) return null
  return (
    <div className="grid grid-cols-3 gap-2" data-own-photos>
      {own.map((photoId, index) => (
        <button
          key={photoId}
          type="button"
          className="block border border-edge hover:border-info"
          aria-label={`Your photo ${index + 1} of ${name}`}
          onClick={() => viewing.open(photoId)}
        >
          <img src={collectionPhotoPath(photoId, 'thumbnail')} alt="" className="aspect-square w-full bg-sunken object-cover" />
        </button>
      ))}
      {addable ? <PhotoDropZone entryId={entryId} name={name} /> : null}
      <PhotoViewer
        entryId={entryId}
        name={name}
        photo={viewing.current}
        onClose={viewing.close}
        onPrevious={viewing.previous}
        onNext={viewing.next}
      />
    </div>
  )
}
