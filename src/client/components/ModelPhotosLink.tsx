import { Camera } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { buttonClass } from './buttonClass'

/** Official model photos belong to Games Workshop, so we send the reader to an image search rather than host any. */
export function modelPhotosUrl(name: string) {
  return `https://www.google.com/search?${new URLSearchParams({ q: `Warhammer 40k ${name} miniature`, udm: '2' })}`
}

/** Opens an image search for the unit's models in a new tab, as an icon button named by its tooltip. */
export function ModelPhotosLink({ name }: { name: string }) {
  const label = `Model photos of ${name}, opens in a new tab`
  return (
    <Tooltip>
      <TooltipTrigger
        closeOnClick={false}
        render={
          <a
            data-slot="model-photos-link"
            href={modelPhotosUrl(name)}
            target="_blank"
            rel="noreferrer noopener"
            aria-label={label}
            className={buttonClass({ variant: 'ghost', size: 'icon-sm' })}
          />
        }
      >
        <Camera />
      </TooltipTrigger>
      <TooltipContent role="tooltip" side="bottom">
        Model photos
      </TooltipContent>
    </Tooltip>
  )
}
