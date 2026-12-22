import { modelCountChoices } from '../../../../core/unitShape'
import { Stepper } from '../../../components/Stepper'
import { countLabel } from '../../../text'
import { BaseSizes } from './BaseSizes'
import type { BaseNeed } from './baseNeeds'

/** How many models a unit fields, stepping through the sizes its datasheet allows. */
export function UnitSizeStepper({
  name,
  size,
  onResize,
  bases = null,
}: {
  name: string
  size: { models: number; min: number; max: number; options?: readonly number[] }
  /** The size to field given the current one. */
  onResize: (step: (models: number) => number) => void
  /** The bases these models need, which the count's word opens. */
  bases?: BaseNeed[] | null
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
      <BaseSizes needs={bases} models={size.models}>
        <span aria-hidden className="text-sm text-dim">
          {size.models === 1 ? 'model' : 'models'}
        </span>
      </BaseSizes>
    </span>
  )
}
