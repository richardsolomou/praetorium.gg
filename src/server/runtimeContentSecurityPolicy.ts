export function runtimeContentSecurityPolicy(policy: string, imageOrigin: string): string {
  let updated = policy
  if (/\bworker-src\b/.test(updated)) {
    updated = updated.replace(/(worker-src[^;]*)/, (directive) => (directive.includes('blob:') ? directive : `${directive} blob:`))
  } else updated += "; worker-src 'self' blob:"
  if (!updated.includes(imageOrigin)) updated = updated.replace(/(img-src[^;]*)/, `$1 ${imageOrigin}`)
  return updated
}
