// PROTOTYPE, throwaway: three layouts for a signed-out /features page, switched with ?variant=A|B|C. Never merged.
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { PrototypeSwitcher } from '../client/components/PrototypeSwitcher'
import { VARIANTS, type VariantKey } from '../client/features/featuresPrototype/PROTOTYPE_variants'

export const Route = createFileRoute('/prototype/features')({
  validateSearch: (search: Record<string, unknown>): { variant: VariantKey } => ({
    variant: VARIANTS.find((variant) => variant.key === search.variant)?.key ?? 'A',
  }),
  component: FeaturesPrototype,
})

function FeaturesPrototype() {
  const { variant } = Route.useSearch()
  const navigate = useNavigate()
  const { Component } = VARIANTS.find((candidate) => candidate.key === variant) ?? VARIANTS[0]
  return (
    <>
      <Component key={variant} />
      <PrototypeSwitcher
        variants={VARIANTS}
        current={variant}
        onChange={(key) => void navigate({ to: '/prototype/features', search: { variant: key }, replace: true })}
      />
    </>
  )
}
