// Throwaway experiments enabled only by the phone lab harness.
export function datasheetReturnVariant() {
  return typeof document === 'undefined' ? undefined : document.documentElement.dataset.datasheetReturnVariant
}

export function lightParentPreview() {
  return typeof document !== 'undefined' && document.documentElement.hasAttribute('data-light-parent-preview')
}
