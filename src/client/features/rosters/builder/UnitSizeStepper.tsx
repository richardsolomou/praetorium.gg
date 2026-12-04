import { modelCountChoices } from '../../../../core/unitSize'
import { Stepper } from '../../../components/Stepper'
import { countLabel } from '../../../text'
import { BaseSizeHint } from './PrototypeBaseSize'

/** How many models a unit fields, stepping through the sizes its datasheet allows. */
export function UnitSizeStepper({
  name,
  size,
  onResize,
}: {
  name: string
  size: { models: number; min: number; max: number; options?: readonly number[] }
  /** The size to field given the current one. */
  onResize: (step: (models: number) => number) => void
}) {
  return (
    <span className="inline-flex items-center gap-2">
      <Stepper
        label={`models in ${name}`}
        countLabel={`${name} models`}
        count={size.models}
        onRemove={
          size.models > size.min ? () => onResize((models) => size.options?.findLast((each) => each < models) ?? models - 1) : undefined
        }
        onAdd={size.models < size.max ? () => onResize((models) => size.options?.find((each) => each > models) ?? models + 1) : undefined}
        blocked={`Max ${countLabel(size.max, 'model')}`}
        choices={modelCountChoices(size)}
        onChoose={(models) => onResize(() => models)}
      />
      {/* The stepper's number says nothing on its own; the word says what it counts. */}
      <BaseSizeHint total={size.models}>
        <span aria-hidden className="text-sm text-dim">
          {size.models === 1 ? 'model' : 'models'}
        </span>
      </BaseSizeHint>
    </span>
  )
}
